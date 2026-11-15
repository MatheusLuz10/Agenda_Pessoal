import * as React from "react";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { CalendarGroup, Task } from "@/types";
import { mockCalendars, mockTasks } from "@/data/mockData";
import { isSupabaseConfigured } from "@/lib/supabaseClient";
import { todayISO } from "@/lib/date";
import {
  fetchCalendars,
  fetchTasks,
  createCalendar,
  createTask,
  updateTaskStatus,
  updateTask as updateTaskApi,
  removeTask,
  removeCalendar,
} from "@/data/supabaseApi";
import { agendaGuardada, agendaOffline, enfileirarAgenda, guardarAgenda, sincronizarAgenda, type OperacaoAgenda } from "@/data/agendaOffline";
import { ehErroDeRede } from "@/modules/deu-sede/data/offline";

const API_AGENDA = {
  createCalendar,
  createTask,
  updateTask: updateTaskApi,
  updateTaskStatus,
  removeTask,
  removeCalendar,
};

/** Grava no banco; sem internet, guarda a alteração para enviar depois. */
function gravarAgenda(op: OperacaoAgenda, enviar: () => Promise<unknown>, aoSalvar?: (r: unknown) => void) {
  if (agendaOffline()) return enfileirarAgenda(op);
  enviar()
    .then((r) => aoSalvar?.(r))
    .catch((error) => {
      if (ehErroDeRede(error)) enfileirarAgenda(op);
      else console.error("Falha ao gravar no calendário:", error);
    });
}

// Formato de tudo que este contexto expõe: os dados (calendars, tasks) e
// as funções para lê-los/alterá-los. Qualquer componente pode acessar
// isso chamando o hook useAgenda() — é assim que, por exemplo, a Home e a
// página de Tarefas mostram os mesmos dados sem precisar passar props
// manualmente por toda a árvore de componentes ("prop drilling").
interface AgendaContextValue {
  calendars: CalendarGroup[];
  tasks: Task[];
  loading: boolean;
  addCalendar: (calendar: Omit<CalendarGroup, "id" | "createdAt">) => void;
  addTask: (task: Omit<Task, "id" | "status"> & { status?: Task["status"] }) => void;
  updateTask: (
    taskId: string,
    fields: Partial<Pick<Task, "title" | "description" | "date" | "time" | "priority" | "observation">>
  ) => void;
  toggleTaskStatus: (taskId: string) => void;
  deleteTask: (taskId: string) => void;
  deleteCalendar: (calendarId: string) => void;
  getCalendarById: (calendarId: string) => CalendarGroup | undefined;
  getTasksByCalendar: (calendarId: string) => Task[];
}

const AgendaContext = createContext<AgendaContextValue | null>(null);

// Nome do calendário fixo de aniversários, criado sozinho (ver o efeito
// logo abaixo) e nunca removível pela UI (ver CalendarsPage) — usado
// como identificador em vez de um id fixo porque o id real só existe
// depois de criado (gerado pelo Postgres/gen_random_uuid, ou por
// Date.now() no modo mock). Componentes que precisam de tratamento
// especial pra este calendário (AddTaskDialog, TaskListItem,
// CalendarsPage) comparam `calendar.name === BIRTHDAY_CALENDAR_NAME`.
export const BIRTHDAY_CALENDAR_NAME = "Aniversário";

// Provedor de estado global da agenda. Estratégia de dados:
//
//   - Se VITE_SUPABASE_URL/ANON_KEY não estão configuradas
//     (isSupabaseConfigured === false), o app usa os arrays mockados de
//     src/data/mockData.ts, guardados em useState — tudo vive só na
//     memória do navegador e se perde ao recarregar a página.
//
//   - Se o Supabase está configurado, ao montar o provider buscamos os
//     dados reais do banco (useEffect abaixo) e cada função de escrita
//     (addCalendar, addTask, etc.) também grava no Supabase, além de
//     atualizar o estado local para a tela responder instantaneamente
//     ("atualização otimista": a UI muda antes da confirmação do
//     servidor, assumindo que a escrita vai funcionar).
//
// Isso permite estudar/desenvolver o app sem precisar de credenciais, e
// trocar para dados reais só preenchendo o .env.local — sem mudar nenhum
// componente de tela.
export function AgendaProvider({ children }: { children: React.ReactNode }) {
  const [calendars, setCalendars] = useState<CalendarGroup[]>(
    isSupabaseConfigured ? [] : mockCalendars
  );
  const [tasks, setTasks] = useState<Task[]>(isSupabaseConfigured ? [] : mockTasks);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  // dados vieram do aparelho (sem internet), não do banco
  const [doAparelho, setDoAparelho] = useState(false);

  // Busca os dados reais uma única vez, quando o app inicia (array de
  // dependências vazio = roda só na montagem do componente).
  useEffect(() => {
    if (!isSupabaseConfigured) return;

    let isMounted = true;
    // envia primeiro o que foi feito sem internet, depois carrega do banco
    sincronizarAgenda(API_AGENDA, () => undefined)
      .then(() => {
        if (agendaOffline()) throw new Error("Failed to fetch: ainda sem internet");
        return Promise.all([fetchCalendars(), fetchTasks()]);
      })
      .then(([calendarsData, tasksData]) => {
        if (!isMounted) return;
        setCalendars(calendarsData);
        setTasks(tasksData);
        guardarAgenda(calendarsData, tasksData);
      })
      .catch((error) => {
        // sem internet: abre com o que ficou guardado neste aparelho
        const guardada = agendaGuardada();
        if (guardada && isMounted) {
          setCalendars(guardada.calendars);
          setTasks(guardada.tasks);
          setDoAparelho(true);
          return;
        }
        console.error("Falha ao carregar dados do Supabase:", error);
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    // Função de limpeza: evita atualizar o estado se o componente foi
    // desmontado antes da resposta do Supabase chegar.
    return () => {
      isMounted = false;
    };
  }, []);

  // O que está na tela fica guardado no aparelho (inclusive o que foi feito
  // sem internet), para abrir offline da próxima vez.
  useEffect(() => {
    if (!isSupabaseConfigured || loading) return;
    guardarAgenda(calendars, tasks);
  }, [calendars, tasks, loading]);

  // Internet voltou: envia o que ficou guardado e troca ids provisórios.
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const trocar = (tempId: string, real: CalendarGroup | Task, tipo: "calendario" | "tarefa") => {
      if (tipo === "calendario") {
        setCalendars((prev) => prev.map((c) => (c.id === tempId ? (real as CalendarGroup) : c)));
        setTasks((prev) => prev.map((t) => (t.calendarId === tempId ? { ...t, calendarId: real.id } : t)));
      } else setTasks((prev) => prev.map((t) => (t.id === tempId ? (real as Task) : t)));
    };
    const aoVoltar = () => {
      void sincronizarAgenda(API_AGENDA, trocar).then(() => setDoAparelho(false));
    };
    window.addEventListener("online", aoVoltar);
    return () => window.removeEventListener("online", aoVoltar);
  }, []);

  // Cria um calendário. Gera um id temporário para exibir na tela
  // imediatamente; se o Supabase estiver configurado, grava no banco em
  // segundo plano e troca pelo id real quando a resposta chega.
  const addCalendar: AgendaContextValue["addCalendar"] = (calendar) => {
    const optimisticCalendar: CalendarGroup = {
      ...calendar,
      id: `cal-${Date.now()}`,
      createdAt: todayISO(),
    };
    setCalendars((prev) => [...prev, optimisticCalendar]);

    if (isSupabaseConfigured) {
      gravarAgenda({ tipo: "criarCalendario", tempId: optimisticCalendar.id, dados: calendar }, () => createCalendar(calendar), (saved) =>
        setCalendars((prev) => prev.map((c) => (c.id === optimisticCalendar.id ? (saved as CalendarGroup) : c))),
      );
    }
  };

  // Garante que o calendário fixo "Aniversário" sempre exista, sem o
  // usuário precisar criá-lo manualmente. Espera `loading` terminar
  // antes de checar — senão, com Supabase configurado, `calendars`
  // ainda estaria vazio durante o carregamento inicial e este efeito
  // criaria um "Aniversário" duplicado antes dos dados reais chegarem.
  // A ref impede a criação em dobro quando o efeito roda duas vezes antes
  // do estado atualizar (React StrictMode em desenvolvimento).
  const criandoAniversario = React.useRef(false);
  useEffect(() => {
    if (loading) return;
    // sem internet ou com dados guardados não cria nada (evita "Aniversário" repetido)
    if (doAparelho || (isSupabaseConfigured && !navigator.onLine)) return;
    if (calendars.some((c) => c.name === BIRTHDAY_CALENDAR_NAME)) return;
    if (criandoAniversario.current) return;
    criandoAniversario.current = true;
    addCalendar({ name: BIRTHDAY_CALENDAR_NAME, icon: "🎂", color: "rose" });
  }, [loading, calendars, doAparelho]);

  // Mesma lógica de atualização otimista usada em addCalendar, aplicada
  // à criação de tarefas.
  const addTask: AgendaContextValue["addTask"] = (task) => {
    const optimisticTask: Task = {
      ...task,
      id: `task-${Date.now()}`,
      status: task.status ?? "pendente",
    };
    setTasks((prev) => [...prev, optimisticTask]);

    if (isSupabaseConfigured) {
      gravarAgenda({ tipo: "criarTarefa", tempId: optimisticTask.id, dados: task }, () => createTask(task), (saved) =>
        setTasks((prev) => prev.map((t) => (t.id === optimisticTask.id ? (saved as Task) : t))),
      );
    }
  };

  // Atualiza os campos editáveis de uma tarefa já existente. Mesma
  // estratégia otimista das demais funções de escrita.
  const updateTask: AgendaContextValue["updateTask"] = (taskId, fields) => {
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...fields } : t)));

    if (isSupabaseConfigured) {
      gravarAgenda({ tipo: "atualizarTarefa", id: taskId, campos: fields }, () => updateTaskApi(taskId, fields));
    }
  };

  // Alterna pendente <-> concluída. Atualiza o estado local primeiro
  // (resposta instantânea ao clique na checkbox) e só então sincroniza
  // com o Supabase, se configurado.
  const toggleTaskStatus = (taskId: string) => {
    const current = tasks.find((t) => t.id === taskId);
    if (!current) return;
    const nextStatus: Task["status"] = current.status === "concluida" ? "pendente" : "concluida";

    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, status: nextStatus } : t)));

    if (isSupabaseConfigured) {
      gravarAgenda({ tipo: "statusTarefa", id: taskId, status: nextStatus }, () => updateTaskStatus(taskId, nextStatus));
    }
  };

  const deleteTask = (taskId: string) => {
    setTasks((prev) => prev.filter((task) => task.id !== taskId));

    if (isSupabaseConfigured) {
      gravarAgenda({ tipo: "excluirTarefa", id: taskId }, () => removeTask(taskId));
    }
  };

  // Remove o calendário e, localmente, todas as tarefas vinculadas a ele.
  // No Supabase, a exclusão em cascata das tarefas é feita pelo próprio
  // banco (ON DELETE CASCADE definido em supabase/schema.sql).
  const deleteCalendar = (calendarId: string) => {
    setCalendars((prev) => prev.filter((calendar) => calendar.id !== calendarId));
    setTasks((prev) => prev.filter((task) => task.calendarId !== calendarId));

    if (isSupabaseConfigured) {
      gravarAgenda({ tipo: "excluirCalendario", id: calendarId }, () => removeCalendar(calendarId));
    }
  };

  const getCalendarById = (calendarId: string) =>
    calendars.find((c) => c.id === calendarId);

  const getTasksByCalendar = (calendarId: string) =>
    tasks.filter((t) => t.calendarId === calendarId);

  // useMemo evita recriar este objeto (e disparar re-renders em cascata
  // nos componentes que usam o contexto) a cada render do Provider,
  // recalculando só quando calendars/tasks/loading realmente mudam.
  const value = useMemo(
    () => ({
      calendars,
      tasks,
      loading,
      addCalendar,
      addTask,
      updateTask,
      toggleTaskStatus,
      deleteTask,
      deleteCalendar,
      getCalendarById,
      getTasksByCalendar,
    }),
    [calendars, tasks, loading]
  );

  return <AgendaContext.Provider value={value}>{children}</AgendaContext.Provider>;
}

// Hook de acesso ao contexto. Lança um erro claro se for usado fora do
// AgendaProvider, em vez de falhar silenciosamente com `ctx` undefined.
export function useAgenda() {
  const ctx = useContext(AgendaContext);
  if (!ctx) throw new Error("useAgenda deve ser usado dentro de AgendaProvider");
  return ctx;
}
