// Calendário sem internet: guarda no aparelho os calendários e tarefas
// (para abrir offline) e uma fila das alterações feitas sem internet, que
// é enviada na ordem quando a conexão volta. Tarefa ou calendário criado
// offline ganha um id provisório; ao enviar, o id real substitui o
// provisório nas alterações seguintes da fila e na tela.
import type { CalendarGroup, Task } from "@/types";
import { ehErroDeRede, sessaoGuardada } from "@/modules/deu-sede/data/offline";

export type OperacaoAgenda =
  | { tipo: "criarCalendario"; tempId: string; dados: Omit<CalendarGroup, "id" | "createdAt"> }
  | { tipo: "criarTarefa"; tempId: string; dados: Omit<Task, "id" | "status"> & { status?: Task["status"] } }
  | { tipo: "atualizarTarefa"; id: string; campos: Partial<Task> }
  | { tipo: "statusTarefa"; id: string; status: Task["status"] }
  | { tipo: "excluirTarefa"; id: string }
  | { tipo: "excluirCalendario"; id: string };

export interface ApiAgenda {
  createCalendar: (c: Omit<CalendarGroup, "id" | "createdAt">) => Promise<CalendarGroup>;
  createTask: (t: Omit<Task, "id" | "status"> & { status?: Task["status"] }) => Promise<Task>;
  updateTask: (id: string, campos: Partial<Task>) => Promise<unknown>;
  updateTaskStatus: (id: string, status: Task["status"]) => Promise<unknown>;
  removeTask: (id: string) => Promise<unknown>;
  removeCalendar: (id: string) => Promise<unknown>;
}

const usuario = () => sessaoGuardada()?.user.id ?? "-";
const K_DADOS = () => `agenda-offline:dados:${usuario()}`;
const K_FILA = () => `agenda-offline:fila:${usuario()}`;

function ler<T>(k: string, padrao: T): T {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : padrao;
  } catch {
    return padrao;
  }
}
function gravar(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* aparelho sem espaço: segue sem guardar */
  }
}

export function guardarAgenda(calendars: CalendarGroup[], tasks: Task[]) {
  gravar(K_DADOS(), { calendars, tasks, em: Date.now() });
}
export function agendaGuardada(): { calendars: CalendarGroup[]; tasks: Task[]; em: number } | null {
  return ler(K_DADOS(), null);
}

export function filaAgenda(): OperacaoAgenda[] {
  return ler<OperacaoAgenda[]>(K_FILA(), []);
}
export function enfileirarAgenda(op: OperacaoAgenda) {
  gravar(K_FILA(), [...filaAgenda(), op]);
}

/** Deve ir para a fila? (sem internet, ou ainda há alterações esperando) */
export function agendaOffline(): boolean {
  return (typeof navigator !== "undefined" && navigator.onLine === false) || filaAgenda().length > 0;
}

let enviando: Promise<void> | null = null;

/** Envia a fila na ordem. Para no primeiro erro de internet. */
export function sincronizarAgenda(api: ApiAgenda, aoTrocarId: (tempId: string, real: CalendarGroup | Task, tipo: "calendario" | "tarefa") => void): Promise<void> {
  if (enviando) return enviando;
  enviando = (async () => {
    const ids = new Map<string, string>();
    const real = (id: string) => ids.get(id) ?? id;
    for (;;) {
      const fila = filaAgenda();
      if (!fila.length) break;
      const op = fila[0];
      try {
        if (op.tipo === "criarCalendario") {
          const salvo = await api.createCalendar(op.dados);
          ids.set(op.tempId, salvo.id);
          aoTrocarId(op.tempId, salvo, "calendario");
        } else if (op.tipo === "criarTarefa") {
          const salvo = await api.createTask({ ...op.dados, calendarId: real(op.dados.calendarId) });
          ids.set(op.tempId, salvo.id);
          aoTrocarId(op.tempId, salvo, "tarefa");
        } else if (op.tipo === "atualizarTarefa") {
          await api.updateTask(real(op.id), op.campos.calendarId ? { ...op.campos, calendarId: real(op.campos.calendarId) } : op.campos);
        } else if (op.tipo === "statusTarefa") await api.updateTaskStatus(real(op.id), op.status);
        else if (op.tipo === "excluirTarefa") await api.removeTask(real(op.id));
        else if (op.tipo === "excluirCalendario") await api.removeCalendar(real(op.id));
      } catch (e) {
        if (ehErroDeRede(e)) break; // sem internet de novo: tenta depois
        console.error("Alteração do calendário recusada, descartada:", op, e);
      }
      // tira da fila e troca ids provisórios das alterações seguintes
      const resto = filaAgenda().slice(1).map((o) => trocarIds(o, real));
      gravar(K_FILA(), resto);
    }
  })().finally(() => {
    enviando = null;
  });
  return enviando;
}

function trocarIds(o: OperacaoAgenda, real: (id: string) => string): OperacaoAgenda {
  switch (o.tipo) {
    case "criarTarefa":
      return { ...o, dados: { ...o.dados, calendarId: real(o.dados.calendarId) } };
    case "atualizarTarefa":
      return { ...o, id: real(o.id), campos: o.campos.calendarId ? { ...o.campos, calendarId: real(o.campos.calendarId) } : o.campos };
    case "statusTarefa":
    case "excluirTarefa":
    case "excluirCalendario":
      return { ...o, id: real(o.id) };
    default:
      return o;
  }
}
