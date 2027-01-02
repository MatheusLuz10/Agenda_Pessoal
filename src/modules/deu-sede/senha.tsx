import { FUSO_LOJA } from "@/modules/deu-sede/domain/formatos";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Delete, Lock, LogOut, ShieldCheck, UserRound } from "lucide-react";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { Campo, Input } from "@/modules/deu-sede/components/ui/input";
import { antesDeGravar, aoGravar, chamar, executar, useConsulta, type FuncaoRPC } from "@/modules/deu-sede/data/cliente";
import { definirPessoa, registrarAtividade } from "@/modules/deu-sede/data/atividades";
import { descreverEnvio } from "@/modules/deu-sede/data/offline";
import type { Acesso } from "@/modules/deu-sede/data/tipos";
import { useSoPedidos } from "@/modules/deu-sede/soPedidos";
import { cn } from "@/lib/utils";

// SENHAS POR PESSOA (migração 0035)
//   * Ao abrir o app, "Quem está usando?": cada pessoa digita a SUA senha de
//     4 números (ADMIN 1 Matheus Luz, ADMIN 2 J. Heron, Atendente).
//   * A atendente vende nos PDVs; as áreas protegidas e qualquer mudança
//     pedem a senha de um ADMINISTRADOR, que fica valendo por 20 minutos
//     sem uso (ou até "Encerrar autorização").
//   * Cada gravação vai para os Registros com QUEM usava e QUEM autorizou.
//   * Cada pessoa troca a própria senha (crachá no cabeçalho).
//   * DEZ/2026: TODAS as telas ficam abertas para CONSULTA (atendente também).
//     A senha de administrador é pedida só na hora de ALTERAR alguma coisa
//     (antes de gravar), e só se não houver administrador logado. Venda e
//     comandas do PDV continuam livres para a atendente.
// Sem a 0035 rodada no banco, continua a senha única de antes.
// É uma trava de tela para uso compartilhado; quem pode o quê no banco
// continua definido pelo nível de acesso de cada login.

export type AreaSensivel =
  | "deu-sede"
  | "painel"
  | "fornecedores"
  | "pedidos"
  | "relatorios"
  | "configuracoes"
  | "produtos_editar"
  | "estoque_ajuste"
  | "cancelar_venda"
  | "pdv_desconto"
  | "estoque"
  | "recebimentos"
  | "produtos"
  | "pdv"
  | "braseiro";

const AREAS: { area: AreaSensivel; rotulo: string }[] = [
  { area: "deu-sede", rotulo: "ADM - DEU SEDE!" },
  { area: "painel", rotulo: "Painel inicial (valores)" },
  { area: "pdv", rotulo: "PDV (vender)" },
  { area: "pdv_desconto", rotulo: "Desconto e preço manual no PDV" },
  { area: "cancelar_venda", rotulo: "Cancelar venda" },
  { area: "produtos", rotulo: "Produtos (consulta)" },
  { area: "produtos_editar", rotulo: "Cadastrar/editar produtos e preços" },
  { area: "estoque", rotulo: "Estoque (consulta e entrada por nota)" },
  { area: "estoque_ajuste", rotulo: "Saídas e ajustes de estoque" },
  { area: "recebimentos", rotulo: "Recebimentos" },
  { area: "fornecedores", rotulo: "Fornecedores" },
  { area: "pedidos", rotulo: "Pedidos de compra" },
  { area: "relatorios", rotulo: "Relatórios" },
  { area: "configuracoes", rotulo: "Configurações" },
  { area: "braseiro", rotulo: "Braseiro: Gerenciar" },
];

export interface Operador {
  id: string;
  nome: string;
  papel: "admin" | "atendente";
  pin_trocado?: boolean;
}

interface ConfigSenha {
  definida: boolean;
  areas: AreaSensivel[];
  /** 0035: há senhas por pessoa */
  operadores?: boolean;
}

const DURACAO_MS = 20 * 60 * 1000;
const CHAVE_LEGADO = "deusede:desbloqueado-ate";
const CHAVE_OPERADOR = "deusede:operador";
const CHAVE_ADMIN = "deusede:autorizacao";

function ler<T>(armazem: () => Storage, chave: string): T | null {
  try {
    return JSON.parse(armazem().getItem(chave) ?? "null") as T | null;
  } catch {
    return null;
  }
}
function gravar(armazem: () => Storage, chave: string, v: unknown) {
  try {
    if (v === null || v === undefined || v === 0) armazem().removeItem(chave);
    else armazem().setItem(chave, JSON.stringify(v));
  } catch {
    /* sem armazenamento: vale enquanto a página estiver aberta */
  }
}
const local = () => localStorage;
const sessao = () => sessionStorage;

interface Autorizacao {
  operador: Operador;
  ate: number;
}

interface ContextoSenha {
  config: ConfigSenha | undefined;
  erroConfig: string | undefined;
  /** senhas por pessoa ligadas (0035) */
  porPessoa: boolean;
  /** quem está usando o app */
  operador: Operador | null;
  /** administrador com autorização valendo (pode ser o próprio operador) */
  autorizador: Operador | null;
  autorizadoAte: number;
  desbloqueado: boolean;
  protegida: (area: AreaSensivel) => boolean;
  liberada: (area: AreaSensivel) => boolean;
  desbloquear: (pin: string) => Promise<boolean>;
  bloquear: () => void;
  renovar: () => void;
  entrar: (o: Operador) => void;
  /** um administrador autoriza por 20 minutos, sem trocar quem está usando */
  autorizar: (o: Operador) => void;
  trocarUsuario: () => void;
  /** Para ações: resolve true se liberado (pede a senha de um administrador se precisar). */
  pedirSenha: (area: AreaSensivel) => Promise<boolean>;
  /**
   * Pede a senha de um administrador SEMPRE (ex.: cancelar item no PDV),
   * mesmo com a tela já liberada, e não libera as outras áreas.
   */
  confirmarComSenha: (motivo: string) => Promise<boolean>;
}

interface PedidoSenha {
  area: AreaSensivel;
  motivo?: string;
  resolver: (ok: boolean) => void;
}

const Contexto = createContext<ContextoSenha | null>(null);

// gravações que não entram nos Registros como "mudança"
const NAO_REGISTRAR = new Set<string>(["registrar_atividade", "salvar_rascunho", "apagar_rascunho", "trocar_senha_operador", "salvar_seguranca"]);

// gravações do dia a dia da atendente (venda e comandas do PDV) e internas: não pedem senha.
// As que ela faz e precisam de autorização já pedem na tela (confirmarComSenha / pedirSenha).
const GRAVA_SEM_SENHA = new Set<string>([
  "registrar_venda",
  "comanda_abrir",
  "comanda_adicionar_itens",
  "comanda_renomear",
  // observação da comanda (0118)
  "comanda_observacao",
  // juntar contas (0122): mesa com mesa não pede senha; com fiado, a tela pede (confirmarComSenha)
  "comanda_juntar",
  // pagar parte da comanda por valor (0103): é receber, como a venda (desfazer pede senha na tela)
  "comanda_pagar_valor",
  "comanda_fechar",
  "comanda_baixar_itens",
  // pedidos do site (0091): aceitar, saiu para entrega, concluir
  "site_pedido_status",
  // cliente fiel (0102): trocar pontos pelo prêmio e o WhatsApp na venda
  "fidelidade_trocar",
  "fidelidade_venda_balcao",
  // marcar a rotina do dia (0111); mudar a lista pede senha
  "rotina_marcar",
  // iniciar e finalizar o dia no PDV (0130)
  "expediente_marcar",
  "expediente_fechar",
  "registrar_atividade",
  "salvar_rascunho",
  "apagar_rascunho",
  "trocar_senha_operador",
]);

function areaDaGravacao(fn: string) {
  if (fn === "registrar_venda" || fn === "cancelar_venda" || fn === "alterar_pagamento_venda") return "pdv";
  if (fn.startsWith("braseiro_")) return "braseiro";
  return "alteracoes";
}

/** Os dados da gravação, sem senhas e sem passar do tamanho. */
function resumo(payload: object): Record<string, unknown> {
  const limpo = JSON.parse(JSON.stringify(payload, (k, v) => (/pin|senha/i.test(k) ? undefined : v))) as Record<string, unknown>;
  const texto = JSON.stringify(limpo);
  return texto.length <= 6000 ? { dados: limpo } : { dados_resumo: texto.slice(0, 6000) };
}

export function SenhaProvider({ children }: { children: ReactNode }) {
  const { dados: config, erro: erroConfig } = useConsulta<ConfigSenha | null>("config_senha");
  const cfg = config ?? undefined;
  const porPessoa = !!cfg?.operadores;
  const { dados: operadores } = useConsulta<Operador[]>("listar_operadores", porPessoa ? {} : null);
  const [operador, setOperador] = useState<Operador | null>(() => ler<Operador>(local, CHAVE_OPERADOR));
  const [auto, setAuto] = useState<Autorizacao | null>(() => ler<Autorizacao>(sessao, CHAVE_ADMIN));
  const [ateLegado, setAteLegado] = useState(() => Number(ler<number>(sessao, CHAVE_LEGADO)) || 0);
  const [agora, setAgora] = useState(() => Date.now());
  const [pedido, setPedido] = useState<PedidoSenha | null>(null);
  // autorização de uma ação só (confirmarComSenha): vale para a gravação logo em seguida
  const avulsa = useRef<{ nome: string; ate: number } | null>(null);

  // relógio de 15 s para expirar a autorização
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  const autorizador = porPessoa && auto && auto.ate > agora ? auto.operador : null;
  const desbloqueado = porPessoa ? !!autorizador : ateLegado > agora && !!cfg?.definida;

  // administrador sem uso por 20 minutos: o app volta para a atendente
  const atendente = (operadores ?? []).find((o) => o.papel === "atendente") ?? null;
  const operadorEfetivo: Operador | null =
    operador && operador.papel === "admin" && autorizador?.id !== operador.id ? (operadores ? atendente : operador) : operador;

  // quem usa / quem autorizou vai em cada registro
  useEffect(() => {
    definirPessoa(porPessoa ? { operador: operadorEfetivo?.nome, autorizado_por: autorizador?.nome } : {});
  }, [porPessoa, operadorEfetivo, autorizador]);

  // cada gravação vira um registro ("qualquer mudança fica guardada")
  useEffect(() => {
    aoGravar((fn: FuncaoRPC, payload, situacao) => {
      // contas pessoais do Matheus: particulares, não vão para os Registros
      if (NAO_REGISTRAR.has(fn) || fn.startsWith("cpe_")) return;
      const av = avulsa.current && avulsa.current.ate > Date.now() ? avulsa.current.nome : undefined;
      avulsa.current = null;
      registrarAtividade(
        areaDaGravacao(fn),
        fn,
        `${descreverEnvio(fn, payload)}${situacao === "na_fila" ? " (sem internet: enviado depois)" : ""}`,
        resumo(payload),
        av ? { autorizado_por: av } : undefined,
      );
    });
    return () => aoGravar(null);
  }, []);

  // ANTES de gravar: sem administrador logado, pede a senha de um administrador
  // (as telas ficam abertas para consulta; só alterar precisa de senha)
  const soPedidosGrava = useSoPedidos();
  const estadoGrava = useRef({ porPessoa, auto, ateLegado, definida: !!cfg?.definida, soPedidos: soPedidosGrava, temConfig: !!cfg });
  useEffect(() => {
    estadoGrava.current = { porPessoa, auto, ateLegado, definida: !!cfg?.definida, soPedidos: soPedidosGrava, temConfig: !!cfg };
  });
  useEffect(() => {
    antesDeGravar(async (fn) => {
      const e = estadoGrava.current;
      if (GRAVA_SEM_SENHA.has(fn) || fn.startsWith("cpe_") || e.soPedidos || !e.temConfig) return true;
      const agoraMs = Date.now();
      // já autorizado na tela (confirmarComSenha) logo antes desta gravação
      if (avulsa.current && avulsa.current.ate > agoraMs) return true;
      const adminLogado = e.porPessoa ? !!e.auto && e.auto.ate > agoraMs : !e.definida || e.ateLegado > agoraMs;
      if (adminLogado) return true;
      return new Promise<boolean>((resolver) => {
        setPedido((anterior) => {
          anterior?.resolver(false);
          return { area: "deu-sede", resolver };
        });
      });
    });
    return () => antesDeGravar(null);
  }, []);

  const protegida = useCallback(
    (area: AreaSensivel) => area === "deu-sede" || area === "braseiro" || (!!cfg && (cfg.areas.includes(area) || area === "configuracoes")),
    [cfg],
  );
  const liberada = useCallback((area: AreaSensivel) => !protegida(area) || desbloqueado, [protegida, desbloqueado]);

  const renovar = useCallback(() => {
    const ate = Date.now() + DURACAO_MS;
    setAgora(Date.now());
    if (porPessoa) {
      setAuto((a) => {
        if (!a) return a;
        const novo = { ...a, ate };
        gravar(sessao, CHAVE_ADMIN, novo);
        return novo;
      });
    } else {
      gravar(sessao, CHAVE_LEGADO, ate);
      setAteLegado(ate);
    }
  }, [porPessoa]);

  const autorizar = useCallback((o: Operador) => {
    if (o.papel !== "admin") return;
    const novo = { operador: o, ate: Date.now() + DURACAO_MS };
    gravar(sessao, CHAVE_ADMIN, novo);
    setAuto(novo);
    setAgora(Date.now());
    registrarAtividade("autorizacao", "autorizou", `${o.nome} autorizou o acesso às áreas de administrador`, {}, { autorizado_por: o.nome });
  }, []);

  const entrar = useCallback(
    (o: Operador) => {
      setOperador(o);
      gravar(local, CHAVE_OPERADOR, o);
      if (o.papel === "admin") autorizar(o);
      else {
        gravar(sessao, CHAVE_ADMIN, null);
        setAuto(null);
      }
      registrarAtividade("acesso", "entrou", `${o.nome} entrou no app`, {}, { operador: o.nome, autorizado_por: o.papel === "admin" ? o.nome : undefined });
    },
    [autorizar],
  );

  const bloquear = useCallback(() => {
    gravar(sessao, CHAVE_ADMIN, null);
    setAuto(null);
    gravar(sessao, CHAVE_LEGADO, 0);
    setAteLegado(0);
  }, []);

  const trocarUsuario = useCallback(() => {
    if (operadorEfetivo) registrarAtividade("acesso", "saiu", `${operadorEfetivo.nome} saiu`, {}, { operador: operadorEfetivo.nome });
    bloquear();
    setOperador(null);
    gravar(local, CHAVE_OPERADOR, null);
  }, [bloquear, operadorEfetivo]);

  // senha única de antes (sem a 0035)
  const desbloquear = useCallback(
    async (pin: string) => {
      const r = await chamar<{ ok: boolean }>("verificar_senha", { pin });
      if (r.ok) renovar();
      return r.ok;
    },
    [renovar],
  );

  const pedirSenha = useCallback(
    (area: AreaSensivel) => {
      if (liberada(area)) {
        if (protegida(area)) renovar();
        return Promise.resolve(true);
      }
      return new Promise<boolean>((resolver) => setPedido({ area, resolver }));
    },
    [liberada, protegida, renovar],
  );

  const confirmarComSenha = useCallback(
    (motivo: string) =>
      new Promise<boolean>((resolver) => {
        setPedido((anterior) => {
          anterior?.resolver(false);
          return { area: "pdv", motivo, resolver };
        });
      }),
    [],
  );

  const valor = useMemo<ContextoSenha>(
    () => ({
      config: cfg, erroConfig, porPessoa, operador: porPessoa ? operadorEfetivo : null, autorizador,
      autorizadoAte: auto?.ate ?? 0, desbloqueado, protegida, liberada, desbloquear, bloquear, renovar,
      entrar, autorizar, trocarUsuario, pedirSenha, confirmarComSenha,
    }),
    [cfg, erroConfig, porPessoa, operadorEfetivo, autorizador, auto, desbloqueado, protegida, liberada, desbloquear, bloquear, renovar, entrar, autorizar, trocarUsuario, pedirSenha, confirmarComSenha],
  );

  return (
    <Contexto.Provider value={valor}>
      {children}
      {pedido && (
        <Dialogo
          aberto
          titulo={porPessoa ? "Autorização do administrador" : pedido.motivo ? "Senha do administrador" : "Área protegida"}
          aoFechar={() => {
            pedido.resolver(false);
            setPedido(null);
          }}
        >
          {pedido.motivo && <p className="mb-2 text-center text-base font-semibold text-verde">{pedido.motivo}</p>}
          {porPessoa && <p className="mb-4 text-center text-sm text-texto-suave">Digite a senha de Matheus Luz ou de J. Heron.</p>}
          <EntradaSenha
            area={pedido.area}
            modo={porPessoa ? "admin" : "legado"}
            soConferir={!!pedido.motivo}
            aoLiberar={(o) => {
              if (porPessoa && o) {
                if (pedido.motivo) {
                  avulsa.current = { nome: o.nome, ate: Date.now() + 60000 };
                  registrarAtividade("autorizacao", "autorizou", `${o.nome} autorizou: ${pedido.motivo}`, {}, { autorizado_por: o.nome });
                } else autorizar(o);
              }
              pedido.resolver(true);
              setPedido(null);
            }}
          />
        </Dialogo>
      )}
    </Contexto.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSenha() {
  const c = useContext(Contexto);
  if (!c) throw new Error("useSenha precisa estar dentro de <SenhaProvider>");
  return c;
}

/** "Quem está usando?": antes de qualquer tela, cada pessoa digita a sua senha. */
export function PortaPessoa({ children }: { children: ReactNode }) {
  const { config, porPessoa, operador, entrar } = useSenha();
  const soPedidos = useSoPedidos();
  if (soPedidos || !config || !porPessoa || operador) return <>{children}</>;
  return (
    <div className="flex min-h-dvh items-center justify-center bg-fundo p-4">
      <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-2xl border border-linha bg-superficie p-6 text-center shadow-sm">
        <span className="-mx-6 -mt-6 flex w-[calc(100%+3rem)] justify-center rounded-t-2xl bg-verde px-6 py-4">
          <img src="/logo-deu-sede-horizontal.webp" alt="Distribuidora DEU SEDE!" className="h-12 w-auto" />
        </span>
        <div>
          <h1 className="text-xl font-bold text-verde">Quem está usando?</h1>
          <p className="text-sm text-texto-suave">Digite a sua senha de 4 números.</p>
        </div>
        <EntradaSenha area="pdv" modo="entrar" aoLiberar={(o) => o && entrar(o)} />
      </div>
    </div>
  );
}

/** Tela inteira protegida: mostra a senha antes do conteúdo. */
export function AreaProtegida({ area, children }: { area: AreaSensivel; children: ReactNode }) {
  const { config, erroConfig, liberada, protegida, renovar, porPessoa } = useSenha();
  const soPedidos = useSoPedidos();
  const ok = !!config && liberada(area);
  useEffect(() => {
    if (ok && protegida(area)) renovar();
  }, [ok, area, protegida, renovar]);
  if (soPedidos) return <>{children}</>;
  // DEZ/2026: telas abertas para CONSULTA (atendente também); alterar pede senha antes de gravar
  if (area !== "braseiro") return <>{children}</>;
  if (erroConfig) return <Aviso tom="erro">{erroConfig}</Aviso>;
  if (config === undefined) return <Carregando texto="Verificando senha…" />;
  if (!config) return <Aviso tom="erro">Não foi possível carregar as configurações de senha.</Aviso>;
  if (ok) return <>{children}</>;
  const rotulo = AREAS.find((a) => a.area === area)?.rotulo ?? "Área protegida";
  return (
    <div className="mx-auto mt-6 flex max-w-sm flex-col items-center gap-4 rounded-2xl border border-linha bg-superficie p-6 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-verde text-amarelo">
        <Lock className="size-6" />
      </span>
      <div>
        <h1 className="text-xl font-bold text-verde">{rotulo}</h1>
        <p className="text-sm text-texto-suave">{porPessoa ? "Precisa da senha de um administrador." : "Área protegida por senha."}</p>
      </div>
      <AutorizarAqui area={area} />
    </div>
  );
}

function AutorizarAqui({ area }: { area: AreaSensivel }) {
  const { porPessoa, autorizar } = useSenha();
  // a pessoa que está usando continua a mesma; o administrador autoriza por 20 minutos
  return <EntradaSenha area={area} modo={porPessoa ? "admin" : "legado"} aoLiberar={(o) => porPessoa && o && autorizar(o)} />;
}

/** Teclado de 4 dígitos (também aceita o teclado do computador). */
function EntradaSenha({
  area, aoLiberar, soConferir, modo,
}: {
  area: AreaSensivel;
  aoLiberar?: (o: Operador | null) => void;
  soConferir?: boolean;
  /** entrar: qualquer pessoa; admin: só administrador; legado: senha única antiga */
  modo: "entrar" | "admin" | "legado";
}) {
  const { config, desbloquear } = useSenha();
  const { dados: acesso } = useConsulta<Acesso | null>("meu_acesso");
  const [pin, setPin] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [tentativas, setTentativas] = useState(0);
  const [bloqueadoAte, setBloqueadoAte] = useState(0);
  const [verificando, setVerificando] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const caixa = useRef<HTMLDivElement>(null);
  // a última versão de digitar/apagar (para o teclado do computador, abaixo)
  const teclas = useRef<{ digitar: (d: string) => void; apagar: () => void }>({ digitar: () => undefined, apagar: () => undefined });

  // FOCO SEMPRE NA SENHA: ao abrir já dá para digitar, e volta para a senha
  // depois de qualquer clique (nas teclas da tela, nas bolinhas, no fundo da
  // janela) ou ao voltar para o aplicativo. Só não puxa de volta se a pessoa
  // foi para outro campo de digitar.
  const focar = useCallback(() => {
    const el = campo.current;
    if (!el || document.activeElement === el) return;
    const ativo = document.activeElement as HTMLElement | null;
    if (ativo && ativo !== document.body && !caixa.current?.contains(ativo) && ativo.matches("input, textarea, select, [contenteditable='true']")) return;
    el.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    focar();
    // a janela pode pegar o foco logo depois de abrir: confere de novo
    const t1 = window.setTimeout(focar, 0);
    const t2 = window.setTimeout(focar, 150);
    const aoVoltar = () => window.setTimeout(focar, 0);
    window.addEventListener("focus", aoVoltar);
    document.addEventListener("click", aoVoltar, true);
    // se mesmo assim o foco estiver fora, os números do teclado ainda contam
    const aoTeclar = (e: KeyboardEvent) => {
      if (document.activeElement === campo.current || e.ctrlKey || e.metaKey || e.altKey) return;
      const alvo = e.target as HTMLElement | null;
      if (alvo?.matches?.("input, textarea, select, [contenteditable='true']")) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        teclas.current.digitar(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        teclas.current.apagar();
      } else return;
      focar();
    };
    document.addEventListener("keydown", aoTeclar);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener("focus", aoVoltar);
      document.removeEventListener("click", aoVoltar, true);
      document.removeEventListener("keydown", aoTeclar);
    };
  }, [focar]);
  useEffect(() => {
    teclas.current = { digitar, apagar: () => !verificando && setPin((p) => p.slice(0, -1)) };
  });

  if (modo === "legado" && config && !config.definida) return <CriarSenha aoCriar={() => aoLiberar?.(null)} admin={acesso?.papel === "admin"} />;

  async function conferir(valor: string) {
    if (Date.now() < bloqueadoAte) return;
    setVerificando(true);
    try {
      if (modo === "legado") {
        const ok = soConferir ? (await chamar<{ ok: boolean }>("verificar_senha", { pin: valor })).ok : await desbloquear(valor);
        if (ok) {
          setErro(null);
          aoLiberar?.(null);
          return;
        }
      } else {
        const r = await chamar<{ ok: boolean; operador?: Operador }>("entrar_operador", { pin: valor });
        if (r.ok && r.operador) {
          if (modo === "admin" && r.operador.papel !== "admin") {
            setErro("Essa senha não é de administrador.");
            return;
          }
          setErro(null);
          aoLiberar?.(r.operador);
          return;
        }
      }
      const n = tentativas + 1;
      setTentativas(n);
      if (n % 5 === 0) {
        setBloqueadoAte(Date.now() + 30000);
        setErro("Muitas tentativas. Aguarde 30 segundos.");
      } else setErro("Senha incorreta.");
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setVerificando(false);
      setPin("");
      campo.current?.focus();
    }
  }

  function digitar(d: string) {
    if (verificando) return;
    const novo = (pin + d).slice(0, 4);
    setPin(novo);
    if (novo.length === 4) void conferir(novo);
  }

  return (
    <div ref={caixa} className="flex w-full flex-col items-center gap-4" data-area={area} onClick={focar}>
      <input
        ref={campo}
        aria-label="Senha de 4 dígitos"
        inputMode="numeric"
        autoComplete="off"
        type="password"
        maxLength={4}
        value={pin}
        onChange={(e) => {
          const v = e.target.value.replace(/\D/g, "").slice(0, 4);
          setPin(v);
          if (v.length === 4) void conferir(v);
        }}
        onBlur={() => window.setTimeout(focar, 0)}
        className="sr-only"
      />
      <div className="flex gap-3" aria-hidden onClick={() => campo.current?.focus()}>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={cn("size-4 rounded-full border-2 border-verde", i < pin.length && "bg-verde")} />
        ))}
      </div>
      {erro && <p className="text-sm font-medium text-perigo">{erro}</p>}
      <div className="grid w-full max-w-64 grid-cols-3 gap-2">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <TeclaSenha key={d} onClick={() => digitar(d)}>
            {d}
          </TeclaSenha>
        ))}
        <span />
        <TeclaSenha onClick={() => digitar("0")}>0</TeclaSenha>
        <TeclaSenha aria-label="Apagar" onClick={() => setPin((p) => p.slice(0, -1))}>
          <Delete className="size-5" />
        </TeclaSenha>
      </div>
    </div>
  );
}

function TeclaSenha({ children, onClick, ...rest }: { children: ReactNode; onClick: () => void; "aria-label"?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      // não tira o foco da senha ao tocar na tecla (o teclado do computador continua valendo)
      onMouseDown={(e) => e.preventDefault()}
      className="flex h-14 items-center justify-center rounded-xl bg-offwhite text-xl font-bold text-verde hover:bg-amarelo/30 active:bg-amarelo"
      {...rest}
    >
      {children}
    </button>
  );
}

function CriarSenha({ aoCriar, admin }: { aoCriar?: () => void; admin: boolean }) {
  const { renovar } = useSenha();
  const [nova, setNova] = useState("");
  const [repetir, setRepetir] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  if (!admin) return <Aviso tom="atencao">A senha das áreas sensíveis ainda não foi criada. Peça ao administrador.</Aviso>;

  async function criar() {
    if (!/^\d{4}$/.test(nova)) return setErro("A senha deve ter exatamente 4 números.");
    if (nova !== repetir) return setErro("As duas senhas não são iguais.");
    setSalvando(true);
    try {
      await executar("salvar_seguranca", { pin_novo: nova });
      renovar();
      aoCriar?.();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="flex w-full flex-col gap-3 text-left">
      <p className="text-sm text-texto">Crie a senha de 4 números que vai proteger as áreas sensíveis.</p>
      <Campo rotulo="Nova senha (4 números)">
        {(id) => <Input id={id} type="password" inputMode="numeric" maxLength={4} value={nova} onChange={(e) => setNova(e.target.value.replace(/\D/g, ""))} />}
      </Campo>
      <Campo rotulo="Repita a senha">
        {(id) => <Input id={id} type="password" inputMode="numeric" maxLength={4} value={repetir} onChange={(e) => setRepetir(e.target.value.replace(/\D/g, ""))} />}
      </Campo>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <Button onClick={criar} disabled={salvando}>
        Criar senha
      </Button>
    </div>
  );
}

/** "Matheus Luz" -> ML, "J. Heron" -> JH, "Atendente" -> AT */
function iniciais(nome: string) {
  const partes = nome.replace(/\./g, " ").split(/\s+/).filter(Boolean);
  if (partes.length >= 2) return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
  return (partes[0] ?? "?").slice(0, 2).toUpperCase();
}

/** Crachá de quem está usando (cabeçalhos): trocar usuário, trocar a própria senha, encerrar a autorização. */
export function PessoaAtual({ tom = "claro" }: { tom?: "claro" | "escuro" | "verde" }) {
  const { porPessoa, operador, autorizador, autorizadoAte, trocarUsuario, bloquear } = useSenha();
  const [aberto, setAberto] = useState(false);
  const [trocando, setTrocando] = useState(false);
  if (!porPessoa || !operador) return null;
  const autorizado = autorizador && autorizador.id !== operador.id;
  const cores =
    tom === "escuro"
      ? "border-[var(--brs-linha)] text-[var(--brs-suave)] hover:text-white"
      : tom === "verde"
        ? "border-verde-600 text-creme/90 hover:bg-verde-600"
        : "border-linha text-verde hover:bg-offwhite";
  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        className={cn("relative flex h-9 max-w-44 shrink-0 items-center gap-1 rounded-xl border px-2 text-sm font-semibold sm:gap-1.5 sm:px-2.5", cores)}
        title="Quem está usando"
        aria-label={`Quem está usando: ${operador.nome}`}
      >
        {autorizador ? <ShieldCheck className="size-4 shrink-0 text-amber-500" /> : <UserRound className="size-4 shrink-0" />}
        {/* celular: só as iniciais (ML, JH); computador: o nome */}
        <span className="sm:hidden">{iniciais(operador.nome)}</span>
        <span className="hidden truncate sm:inline">{operador.nome}</span>
        {!operador.pin_trocado && <span className="absolute -top-1 -right-1 size-2.5 rounded-full bg-red-500" aria-label="Troque a senha inicial" />}
      </button>
      {aberto && (
        <Dialogo aberto titulo="Quem está usando" aoFechar={() => (setAberto(false), setTrocando(false))}>
          <div className="flex flex-col gap-3 text-sm">
            <p className="text-base">
              <strong className="text-verde">{operador.nome}</strong> <span className="text-texto-suave">· {operador.papel === "admin" ? "administrador" : "atendente"}</span>
            </p>
            {autorizador && (
              <Aviso tom="atencao">
                {autorizado ? `Autorizado por ${autorizador.nome}` : "Acesso de administrador"} até {new Date(autorizadoAte).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: FUSO_LOJA })} (renova a cada uso).
              </Aviso>
            )}
            {!operador.pin_trocado && !trocando && <Aviso tom="atencao">Ainda é a senha inicial. Troque por uma só sua.</Aviso>}
            {trocando ? (
              <TrocarMinhaSenha aoTerminar={() => setTrocando(false)} />
            ) : (
              <div className="flex flex-col gap-2">
                <Button variant="contorno" onClick={() => setTrocando(true)}>
                  Trocar minha senha
                </Button>
                {autorizador && (
                  <Button variant="contorno" onClick={() => (bloquear(), setAberto(false))}>
                    <Lock className="size-4" /> {autorizado ? "Encerrar autorização" : "Bloquear áreas de administrador"}
                  </Button>
                )}
                <Button onClick={() => (trocarUsuario(), setAberto(false))}>
                  <LogOut className="size-4" /> Trocar usuário
                </Button>
              </div>
            )}
          </div>
        </Dialogo>
      )}
    </>
  );
}

function TrocarMinhaSenha({ aoTerminar }: { aoTerminar: () => void }) {
  const { entrar, operador } = useSenha();
  const [atual, setAtual] = useState("");
  const [nova, setNova] = useState("");
  const [repetir, setRepetir] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const so4 = (v: string) => v.replace(/\D/g, "").slice(0, 4);
  async function salvar() {
    if (!/^\d{4}$/.test(nova)) return setErro("A senha nova deve ter exatamente 4 números.");
    if (nova !== repetir) return setErro("As duas senhas novas não são iguais.");
    setSalvando(true);
    setErro(null);
    try {
      const r = await executar<{ ok?: boolean; erro?: string; operador: Operador }>("trocar_senha_operador", { pin_atual: atual, pin_novo: nova });
      // 0038: senha errada volta como resposta (para o servidor contar a tentativa)
      if (r.ok === false) throw new Error(r.erro ?? "Senha atual incorreta.");
      if (r.operador.id !== operador?.id) throw new Error("A senha atual é de outra pessoa.");
      entrar({ ...operador, ...r.operador });
      setOk(true);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }
  if (ok)
    return (
      <div className="flex flex-col gap-2">
        <Aviso tom="sucesso">Senha trocada. Use a nova a partir de agora.</Aviso>
        <Button onClick={aoTerminar}>Pronto</Button>
      </div>
    );
  return (
    <div className="flex flex-col gap-3">
      <Campo rotulo="Senha atual">
        {(id) => <Input id={id} type="password" inputMode="numeric" maxLength={4} value={atual} onChange={(e) => setAtual(so4(e.target.value))} />}
      </Campo>
      <Campo rotulo="Senha nova (4 números)">
        {(id) => <Input id={id} type="password" inputMode="numeric" maxLength={4} value={nova} onChange={(e) => setNova(so4(e.target.value))} />}
      </Campo>
      <Campo rotulo="Repita a senha nova">
        {(id) => <Input id={id} type="password" inputMode="numeric" maxLength={4} value={repetir} onChange={(e) => setRepetir(so4(e.target.value))} />}
      </Campo>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <div className="flex gap-2">
        <Button variant="contorno" onClick={aoTerminar}>
          Voltar
        </Button>
        <Button onClick={salvar} disabled={salvando || atual.length < 4}>
          Salvar senha nova
        </Button>
      </div>
    </div>
  );
}
