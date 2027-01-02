// INICIAR E FINALIZAR O DIA (0130): quando o expediente começou, quando terminou,
// e quantas horas durou. É só um registro: as vendas
// continuam no dia (data) em que aconteceram.

export interface EntradaExpediente {
  quem: string;
  entrada_em: string;
}

export interface DiaExpediente {
  dia: string;
  entradas: EntradaExpediente[];
  /** hora do "Finalizar dia" (null: ainda não finalizado) */
  fechado_em?: string | null;
}

export interface DadosExpediente {
  dia: string;
  /** hora do "Finalizar dia" do expediente atual */
  fechado_em?: string | null;
  /** do mais novo para o mais antigo; só dias iniciados */
  dias: DiaExpediente[];
}

export const entradasDeHoje = (d: DadosExpediente): EntradaExpediente[] => d.dias.find((x) => x.dia === d.dia)?.entradas ?? [];

/** "14:05" no horário da loja (Uruará/Belém, sem horário de verão). */
export function horaDaEntrada(iso: string): string {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Belem" });
}

/** "8h40" entre o início e o fim (ou agora). */
export function duracao(inicioIso: string, fimIso: string | null | undefined, agora: Date = new Date()): string {
  const fim = fimIso ? Date.parse(fimIso) : agora.getTime();
  const min = Math.max(0, Math.round((fim - Date.parse(inicioIso)) / 60000));
  return `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;
}

/** Data (AAAA-MM-DD) no horário da loja. */
export function dataDaLoja(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Belem" });
}

/** Mesmo limite do banco: sem "Finalizar dia", o expediente vale até 20 horas depois do início. */
const LIMITE_MS = 20 * 60 * 60000;

/**
 * Os expedientes que tocam o período de..ate (AAAA-MM-DD), do mais antigo para
 * o mais novo. O que começou ontem e foi até a madrugada de hoje aparece em "hoje".
 */
export function diasNoPeriodo(dias: DiaExpediente[] | undefined, de: string, ate: string, agora: Date = new Date()): DiaExpediente[] {
  return (dias ?? [])
    .filter((d) => {
      if (!d.entradas[0] || d.dia > ate) return false;
      const limite = Date.parse(d.entradas[0].entrada_em) + LIMITE_MS;
      const fim = d.fechado_em ? Date.parse(d.fechado_em) : Math.min(agora.getTime(), limite);
      return d.dia >= de || dataDaLoja(new Date(fim).toISOString()) >= de;
    })
    .sort((a, b) => a.dia.localeCompare(b.dia));
}

/** Minutos trabalhados dos dias finalizados. */
export function minutosTrabalhados(dias: DiaExpediente[]): number {
  return dias.reduce((t, d) => (d.fechado_em && d.entradas[0] ? t + Math.max(0, Math.round((Date.parse(d.fechado_em) - Date.parse(d.entradas[0].entrada_em)) / 60000)) : t), 0);
}

export const horasEMinutos = (min: number): string => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;

// relógio do topo: horário de Brasília (Uruará usa o mesmo, UTC-3)
const BRASILIA = "America/Sao_Paulo";

/** "20:49:10" */
export const horaComSegundos = (d: Date): string =>
  d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: BRASILIA });

/** "sexta-feira, 1 de janeiro de 2027" */
export const dataCompleta = (d: Date): string =>
  d.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: BRASILIA });

/** "sex., 01/01/2027" */
export const dataCurta = (d: Date): string =>
  d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", timeZone: BRASILIA });

/** Relatório "Fechamento do dia" (expediente_relatorio, 0130). */
export interface RelatorioFechamento {
  dia: string;
  inicio: string;
  fim: string;
  finalizado: boolean;
  quem_iniciou: string | null;
  quem_finalizou: string | null;
  total: number;
  qtd_vendas: number;
  ticket_medio: number;
  descontos: number;
  custo_total: number;
  margem: number;
  canceladas: number;
  por_forma: Record<string, number>;
  mais_vendidos: { produto_id: string; produto_nome: string; unidades: number; total: number }[];
  por_hora: { hora: number; qtd: number; total: number }[];
  madrugada: { qtd: number; total: number };
  primeira_venda_em: string | null;
  ultima_venda_em: string | null;
}

/** A hora que mais vendeu (em valor). */
export function horaDePico(r: Pick<RelatorioFechamento, "por_hora">): { hora: number; qtd: number; total: number } | null {
  return r.por_hora.reduce<RelatorioFechamento["por_hora"][number] | null>((m, h) => (!m || Number(h.total) > Number(m.total) ? h : m), null);
}
