// SISTEMA DE RISCO: produtos que podem acabar logo.
//
// Lê só o que já existe (saldo do estoque + vendas do PDV registradas
// como saída do estoque) e calcula, por produto:
//   * quanto vendeu no período escolhido e nos últimos dias;
//   * o ritmo de venda por dia (o maior entre o do período e o dos últimos
//     dias — se acelerou, vale o ritmo novo);
//   * para quantos dias o estoque ainda dá (cobertura) e em que data acaba;
//   * quanto comprar para cobrir os próximos dias.
// Só entra quem vendeu no período. Nada é gravado.
import type { ItemEstoque, MovimentoEstoque } from "@/modules/deu-sede/data/tipos";

export type NivelRisco = "critico" | "alto" | "atencao";

export const NIVEL_ROTULO: Record<NivelRisco, string> = {
  critico: "Crítico",
  alto: "Alto",
  atencao: "Atenção",
};

/** Limites de cobertura (em dias) de cada nível. */
export const LIMITES = { critico: 3, alto: 7, atencao: 15 } as const;

/** Dias "recentes" usados para notar aceleração das vendas. */
export const DIAS_RECENTES = 3;

export interface OpcoesRisco {
  /** tamanho do período analisado, em dias (inclui hoje) */
  dias: number;
  /** hoje no formato AAAA-MM-DD (horário de Brasília) */
  hoje: string;
  /** para quantos dias a compra sugerida deve dar */
  diasCompra?: number;
}

export interface LinhaRisco {
  item: ItemEstoque;
  nivel: NivelRisco;
  /** unidades vendidas no período (vendas − cancelamentos) */
  vendidoPeriodo: number;
  /** unidades vendidas nos últimos DIAS_RECENTES dias */
  vendidoRecente: number;
  /** ritmo usado no cálculo, em unidades por dia */
  porDia: number;
  /** vendeu bem mais rápido nos últimos dias do que no período */
  acelerou: boolean;
  /** saldo atual em unidades (negativo vira 0) */
  saldo: number;
  /** para quantos dias o estoque ainda dá */
  coberturaDias: number;
  /** data (AAAA-MM-DD) em que deve acabar; null se já acabou */
  acabaEm: string | null;
  /** motivo em palavras simples */
  motivo: string;
  /** compra sugerida, em embalagens do produto (0 = não precisa) */
  comprarEmbalagens: number;
  /** compra sugerida, em unidades */
  comprarUnidades: number;
}

/** Hoje em Brasília, AAAA-MM-DD. */
export function hojeBrasilia(base = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(base);
}

/** Soma (ou subtrai) dias de uma data AAAA-MM-DD. */
export function somarDias(iso: string, dias: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + dias));
  return t.toISOString().slice(0, 10);
}

const ehVenda = (m: MovimentoEstoque) => m.origem === "venda" || m.origem === "estorno_venda";

function nivelPor(cobertura: number, saldo: number, abaixoMinimo: boolean): NivelRisco | null {
  if (saldo <= 0 || cobertura < LIMITES.critico) return "critico";
  if (cobertura < LIMITES.alto) return "alto";
  if (cobertura < LIMITES.atencao || abaixoMinimo) return "atencao";
  return null;
}

const ORDEM: Record<NivelRisco, number> = { critico: 0, alto: 1, atencao: 2 };

export function calcularRisco(estoque: ItemEstoque[], movimentos: MovimentoEstoque[], opcoes: OpcoesRisco): LinhaRisco[] {
  const { dias, hoje } = opcoes;
  const diasCompra = opcoes.diasCompra ?? LIMITES.atencao;
  const inicioPeriodo = somarDias(hoje, -(dias - 1));
  const inicioRecente = somarDias(hoje, -(DIAS_RECENTES - 1));

  const periodo = new Map<string, number>();
  const recente = new Map<string, number>();
  for (const m of movimentos) {
    if (!ehVenda(m)) continue;
    const data = m.data_movimento.slice(0, 10);
    if (data < inicioPeriodo || data > hoje) continue;
    // venda sai do estoque (negativo); cancelamento devolve (positivo)
    const vendido = -Number(m.quantidade_unidades);
    periodo.set(m.produto_id, (periodo.get(m.produto_id) ?? 0) + vendido);
    if (data >= inicioRecente) recente.set(m.produto_id, (recente.get(m.produto_id) ?? 0) + vendido);
  }

  const linhas: LinhaRisco[] = [];
  for (const item of estoque) {
    if (!item.ativo) continue;
    const vendidoPeriodo = Math.max(0, periodo.get(item.produto_id) ?? 0);
    if (vendidoPeriodo <= 0) continue;
    const vendidoRecente = Math.max(0, recente.get(item.produto_id) ?? 0);
    const ritmoPeriodo = vendidoPeriodo / dias;
    const ritmoRecente = dias > DIAS_RECENTES ? vendidoRecente / DIAS_RECENTES : 0;
    const porDia = Math.max(ritmoPeriodo, ritmoRecente);
    const acelerou = ritmoRecente > 0 && ritmoRecente >= ritmoPeriodo * 1.5;
    const saldo = Math.max(0, Number(item.saldo_unidades));
    const coberturaDias = saldo / porDia;
    const nivel = nivelPor(coberturaDias, saldo, item.abaixo_minimo);
    if (!nivel) continue;

    const diasInteiros = Math.floor(coberturaDias);
    const acabaEm = saldo <= 0 ? null : somarDias(hoje, diasInteiros);
    let motivo: string;
    if (saldo <= 0) motivo = "Acabou, e o produto continua vendendo.";
    else if (diasInteiros === 0) motivo = "Deve acabar ainda hoje no ritmo atual.";
    else if (diasInteiros === 1) motivo = "O estoque dá para cerca de 1 dia de vendas.";
    else motivo = `O estoque dá para cerca de ${diasInteiros} dias de vendas.`;
    if (acelerou) motivo += " As vendas aceleraram nos últimos dias.";
    if (nivel === "atencao" && coberturaDias >= LIMITES.atencao && item.abaixo_minimo) motivo = "Está abaixo do estoque mínimo e vendeu no período.";

    const porEmbalagem = Math.max(1, Number(item.unidades_por_embalagem) || 1);
    const faltam = Math.max(0, Math.ceil(porDia * diasCompra - saldo));
    const comprarEmbalagens = Math.ceil(faltam / porEmbalagem);

    linhas.push({
      item,
      nivel,
      vendidoPeriodo,
      vendidoRecente,
      porDia,
      acelerou,
      saldo,
      coberturaDias,
      acabaEm,
      motivo,
      comprarEmbalagens,
      comprarUnidades: comprarEmbalagens * porEmbalagem,
    });
  }

  return linhas.sort(
    (a, b) => ORDEM[a.nivel] - ORDEM[b.nivel] || a.coberturaDias - b.coberturaDias || b.porDia - a.porDia,
  );
}
