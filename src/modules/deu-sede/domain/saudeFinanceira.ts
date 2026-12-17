// SAÚDE FINANCEIRA (0093): os números que vêm do banco, já como número,
// e o RELATÓRIO em texto (gerado aqui, a partir dos mesmos números).
import { moeda } from "@/modules/deu-sede/domain/formatos";

export interface DadosSaude {
  hoje: string;
  dias: number;
  mes_atual: { vendas: number; faturamento: number; custo: number; fretes: number };
  mes_anterior_ate_hoje: { vendas: number; faturamento: number; custo: number };
  por_dia: { dia: string; faturamento: number; lucro: number; vendas: number }[];
  por_mes: { mes: string; faturamento: number; custo: number; lucro: number; vendas: number }[];
  pagamentos: { forma: string; valor: number; vendas: number }[];
  por_hora: { hora: number; faturamento: number; vendas: number }[];
  por_dia_semana: { dia: number; faturamento: number; dias: number }[];
  produtos: { nome: string; faturamento: number; lucro: number; unidades: number; sem_custo: boolean }[];
  faturamento_sem_custo: number;
  caixa_mes: { mes: string; entradas: number; saidas: number }[];
  saidas_mes: { tipo: string; valor: number }[];
  contas_mes: { mes: string; valor: number; parcelas: number }[];
  contas_vencidas: number;
  estoque: { valor: number; parado_valor: number; parados: { nome: string; valor: number }[] };
}

const n = (v: unknown) => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? 0 : Number(v));

/** O banco manda número como texto às vezes: aqui vira número. */
export function lerSaude(r: DadosSaude): DadosSaude {
  return {
    ...r,
    mes_atual: { vendas: n(r.mes_atual?.vendas), faturamento: n(r.mes_atual?.faturamento), custo: n(r.mes_atual?.custo), fretes: n(r.mes_atual?.fretes) },
    mes_anterior_ate_hoje: { vendas: n(r.mes_anterior_ate_hoje?.vendas), faturamento: n(r.mes_anterior_ate_hoje?.faturamento), custo: n(r.mes_anterior_ate_hoje?.custo) },
    por_dia: (r.por_dia ?? []).map((x) => ({ dia: x.dia, faturamento: n(x.faturamento), lucro: n(x.lucro), vendas: n(x.vendas) })),
    por_mes: (r.por_mes ?? []).map((x) => ({ mes: x.mes, faturamento: n(x.faturamento), custo: n(x.custo), lucro: n(x.lucro), vendas: n(x.vendas) })),
    pagamentos: (r.pagamentos ?? []).map((x) => ({ forma: x.forma, valor: n(x.valor), vendas: n(x.vendas) })),
    por_hora: (r.por_hora ?? []).map((x) => ({ hora: n(x.hora), faturamento: n(x.faturamento), vendas: n(x.vendas) })),
    por_dia_semana: (r.por_dia_semana ?? []).map((x) => ({ dia: n(x.dia), faturamento: n(x.faturamento), dias: n(x.dias) })),
    produtos: (r.produtos ?? []).map((x) => ({ nome: x.nome, faturamento: n(x.faturamento), lucro: n(x.lucro), unidades: n(x.unidades), sem_custo: !!x.sem_custo })),
    faturamento_sem_custo: n(r.faturamento_sem_custo),
    caixa_mes: (r.caixa_mes ?? []).map((x) => ({ mes: x.mes, entradas: n(x.entradas), saidas: n(x.saidas) })),
    saidas_mes: (r.saidas_mes ?? []).map((x) => ({ tipo: x.tipo, valor: n(x.valor) })),
    contas_mes: (r.contas_mes ?? []).map((x) => ({ mes: x.mes, valor: n(x.valor), parcelas: n(x.parcelas) })),
    contas_vencidas: n(r.contas_vencidas),
    estoque: { valor: n(r.estoque?.valor), parado_valor: n(r.estoque?.parado_valor), parados: (r.estoque?.parados ?? []).map((x) => ({ nome: x.nome, valor: n(x.valor) })) },
  };
}

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** "2026-12" → "dez/26" */
export const rotuloMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1] ?? m}/${m.slice(2, 4)}`;
/** "2026-12-05" → "05/12" */
export const rotuloDia = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
export const DIAS_SEMANA = ["", "segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];
export const ROTULO_FORMA: Record<string, string> = { dinheiro: "Dinheiro", pix: "Pix", debito: "Débito", credito: "Crédito", misto: "Dividido", outro: "Outro" };

const pct = (v: number) => `${v.toFixed(1).replace(".", ",")}%`;
/** variação em %, ou null se não dá para comparar */
export function variacao(atual: number, antes: number): number | null {
  return antes > 0 ? ((atual - antes) / antes) * 100 : null;
}

export function resumo(d: DadosSaude) {
  const m = d.mes_atual;
  const lucro = m.faturamento - m.custo;
  const margem = m.faturamento > 0 ? (lucro / m.faturamento) * 100 : 0;
  const ticket = m.vendas > 0 ? m.faturamento / m.vendas : 0;
  const ant = d.mes_anterior_ate_hoje;
  return {
    faturamento: m.faturamento,
    lucro,
    margem,
    ticket,
    vendas: m.vendas,
    varFaturamento: variacao(m.faturamento, ant.faturamento),
    varLucro: variacao(lucro, ant.faturamento - ant.custo),
  };
}

/** Relatório em texto (para ler, copiar ou mandar no WhatsApp). */
export function gerarRelatorio(d: DadosSaude): string {
  const r = resumo(d);
  const l: string[] = [];
  const comp = (v: number | null) => (v === null ? "" : ` (${v >= 0 ? "+" : ""}${pct(v)} que o mês passado no mesmo período)`);
  l.push(`*RELATÓRIO FINANCEIRO — DEU SEDE!*`, `Até ${d.hoje.split("-").reverse().join("/")}`, "");
  l.push("*Este mês*");
  l.push(`• Vendas: ${moeda(r.faturamento)}${comp(r.varFaturamento)}`);
  l.push(`• Lucro bruto: ${moeda(r.lucro)}${comp(r.varLucro)}`);
  l.push(`• Margem: ${pct(r.margem)} · ${r.vendas} vendas · ticket médio ${moeda(r.ticket)}`);

  const atencao: string[] = [];
  if (d.faturamento_sem_custo > 0)
    atencao.push(`${moeda(d.faturamento_sem_custo)} em vendas SEM CUSTO cadastrado nos últimos ${d.dias} dias: o lucro real é menor que o mostrado.`);
  if (d.contas_vencidas > 0) atencao.push(`Contas vencidas: ${moeda(d.contas_vencidas)}.`);
  const caixa = d.caixa_mes.at(-1);
  if (caixa && caixa.saidas > caixa.entradas) atencao.push(`Saiu mais do que entrou no caixa este mês (${moeda(caixa.entradas)} entrou, ${moeda(caixa.saidas)} saiu).`);
  if (d.estoque.parado_valor > 0) atencao.push(`${moeda(d.estoque.parado_valor)} em mercadoria parada há mais de 20 dias (de ${moeda(d.estoque.valor)} em estoque).`);
  const prox = d.contas_mes.reduce((a, c) => (c.valor > (a?.valor ?? 0) ? c : a), null as DadosSaude["contas_mes"][number] | null);
  if (prox && prox.valor > 0) atencao.push(`Mês com mais contas a pagar: ${rotuloMes(prox.mes)}, ${moeda(prox.valor)}.`);
  if (atencao.length) l.push("", "*Atenção*", ...atencao.map((x) => `• ${x}`));

  const destaque: string[] = [];
  const melhorProd = d.produtos[0];
  if (melhorProd) destaque.push(`Produto que mais deu lucro: ${melhorProd.nome} (${moeda(melhorProd.lucro)}).`);
  const melhorDia = [...d.por_dia_semana].sort((a, b) => b.faturamento / Math.max(1, b.dias) - a.faturamento / Math.max(1, a.dias))[0];
  if (melhorDia) destaque.push(`Melhor dia da semana: ${DIAS_SEMANA[melhorDia.dia]} (média ${moeda(melhorDia.faturamento / Math.max(1, melhorDia.dias))} por dia).`);
  const melhorHora = [...d.por_hora].sort((a, b) => b.faturamento - a.faturamento)[0];
  if (melhorHora) destaque.push(`Horário que mais vende: ${melhorHora.hora}h.`);
  const forma = d.pagamentos[0];
  if (forma) destaque.push(`Pagamento mais usado: ${ROTULO_FORMA[forma.forma] ?? forma.forma}.`);
  if (destaque.length) l.push("", `*Destaques (últimos ${d.dias} dias)*`, ...destaque.map((x) => `• ${x}`));
  return l.join("\n");
}
