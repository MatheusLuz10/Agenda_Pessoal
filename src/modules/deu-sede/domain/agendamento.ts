// AGENDAR PEDIDO PELO SITE (0114): o cliente escolhe o dia e o horário
// (dentro do horário de entrega, de 30 em 30 minutos) e paga antes no Pix.
// Tudo no horário de Uruará/Belém (UTC-3, sem horário de verão). O banco
// confere de novo.

// agendamento em espera (29/12): segue com o horário antigo, igual ao banco (0114)
const HORARIO_PEDIDOS = { inicio: 18, fim: 23 } as const;

export interface ConfigAgendamento {
  ativo: boolean;
  chave: string;
  nome: string;
  cidade: string;
  /** até quantos dias à frente (0 = só hoje) */
  dias: number;
  antecedencia_min: number;
  inicio: number;
  fim: number;
}

export const AGENDAMENTO_DESLIGADO: ConfigAgendamento = { ativo: false, chave: "", nome: "", cidade: "", dias: 0, antecedencia_min: 60, inicio: HORARIO_PEDIDOS.inicio, fim: HORARIO_PEDIDOS.fim };

export function lerConfigAgendamento(v: unknown): ConfigAgendamento {
  const c = (v ?? {}) as Partial<ConfigAgendamento>;
  if (!c.ativo || !c.chave) return AGENDAMENTO_DESLIGADO;
  const n = (x: unknown, padrao: number) => (Number.isFinite(Number(x)) ? Number(x) : padrao);
  return {
    ativo: true,
    chave: String(c.chave),
    nome: String(c.nome ?? ""),
    cidade: String(c.cidade ?? ""),
    dias: n(c.dias, 7),
    antecedencia_min: n(c.antecedencia_min, 60),
    inicio: n(c.inicio, HORARIO_PEDIDOS.inicio),
    fim: n(c.fim, HORARIO_PEDIDOS.fim),
  };
}

const FUSO_MIN = -3 * 60;
const DIA_MS = 24 * 60 * 60 * 1000;
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** "2026-12-24" no horário da loja. */
function dataNaLoja(d: Date): string {
  return new Date(d.getTime() + FUSO_MIN * 60000).toISOString().slice(0, 10);
}

/** Instante (UTC) de um dia e horário da loja. */
export function instanteNaLoja(data: string, hora: string): Date {
  return new Date(`${data}T${hora}:00-03:00`);
}

/** Texto para o banco: "2026-12-24T19:30:00-03:00". */
export const paraIso = (data: string, hora: string) => `${data}T${hora}:00-03:00`;

/** Horários de um dia: 18:00, 18:30 … 22:30, só os que respeitam a antecedência. */
export function horariosDoDia(cfg: ConfigAgendamento, data: string, agora: Date = new Date()): string[] {
  const limite = agora.getTime() + cfg.antecedencia_min * 60000;
  const lista: string[] = [];
  for (let m = cfg.inicio * 60; m < cfg.fim * 60; m += 30) {
    const hora = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    if (instanteNaLoja(data, hora).getTime() >= limite) lista.push(hora);
  }
  return lista;
}

/** Dias que ainda têm algum horário livre (hoje até "dias" à frente). */
export function diasParaAgendar(cfg: ConfigAgendamento, agora: Date = new Date()): { data: string; rotulo: string }[] {
  const hoje = dataNaLoja(agora);
  const base = new Date(`${hoje}T12:00:00Z`).getTime();
  const lista: { data: string; rotulo: string }[] = [];
  for (let i = 0; i <= cfg.dias; i++) {
    const d = new Date(base + i * DIA_MS);
    const data = d.toISOString().slice(0, 10);
    if (horariosDoDia(cfg, data, agora).length === 0) continue;
    const curto = `${SEMANA[d.getUTCDay()]}, ${data.slice(8, 10)}/${data.slice(5, 7)}`;
    lista.push({ data, rotulo: i === 0 ? `Hoje (${curto.slice(5)})` : i === 1 ? `Amanhã (${curto})` : curto });
  }
  return lista;
}

/** "qua, 24/12 às 19:30" (horário da loja). */
export function textoAgendado(iso: string | Date): string {
  const d = new Date(new Date(iso).getTime() + FUSO_MIN * 60000);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mi = String(d.getUTCMinutes()).padStart(2, "0");
  return `${SEMANA[d.getUTCDay()]}, ${dd}/${mm} às ${hh}:${mi}`;
}

/** Falta pouco para o horário (motoboy já pode ver: 1 hora antes). */
export const liberadoParaMotoboy = (iso: string | null | undefined, agora: Date = new Date()) =>
  !iso || new Date(iso).getTime() <= agora.getTime() + 60 * 60000;
