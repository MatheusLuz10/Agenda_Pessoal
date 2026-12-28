// Relatório do dia nas Caixinhas (0116): o que vendeu, o lucro e para onde vai o dinheiro.

export interface ProdutoDia {
  nome: string;
  quantidade: number;
  valor: number;
  lucro: number;
}

export interface CaixinhaDoDia {
  id: string;
  nome: string;
  percentual: number;
  separar: number;
  retirado: number;
  falta: number;
}

export interface RelatorioDia {
  dia: string;
  vendas: number;
  total: number;
  custo: number;
  descontos: number;
  entregas: number;
  canceladas: number;
  /** Itens vendidos sem custo cadastrado: o lucro desses conta como se custassem zero. */
  sem_custo: number;
  formas: { forma: string; vendas: number; valor: number }[];
  produtos: ProdutoDia[];
  caixinhas: CaixinhaDoDia[];
}

const n = (v: unknown) => Number(v) || 0;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** O banco pode devolver números como texto: converte tudo. */
export function lerRelatorio(d: RelatorioDia): RelatorioDia {
  return {
    dia: d.dia,
    vendas: n(d.vendas),
    total: n(d.total),
    custo: n(d.custo),
    descontos: n(d.descontos),
    entregas: n(d.entregas),
    canceladas: n(d.canceladas),
    sem_custo: n(d.sem_custo),
    formas: (d.formas ?? []).map((f) => ({ forma: f.forma, vendas: n(f.vendas), valor: n(f.valor) })),
    produtos: (d.produtos ?? []).map((p) => ({ nome: p.nome, quantidade: n(p.quantidade), valor: n(p.valor), lucro: n(p.lucro) })),
    caixinhas: (d.caixinhas ?? []).map((c) => ({ ...c, percentual: n(c.percentual), separar: n(c.separar), retirado: n(c.retirado), falta: n(c.falta) })),
  };
}

/**
 * A conta do dia, do jeito mais simples:
 * vendeu = custo da mercadoria (volta para repor) + caixinhas + o que sobra no caixa.
 * As caixinhas são tiradas do TOTAL vendido, não do lucro.
 */
export function contaDoDia(r: Pick<RelatorioDia, "total" | "custo" | "caixinhas">) {
  const lucro = r2(r.total - r.custo);
  const caixinhas = r2(r.caixinhas.reduce((s, c) => s + c.separar, 0));
  const sobra = r2(lucro - caixinhas);
  return {
    lucro,
    margem: r.total > 0 ? r2((lucro / r.total) * 100) : 0,
    caixinhas,
    /** Positivo: sobra do lucro no caixa. Negativo: as caixinhas pediram mais que o lucro. */
    sobra,
    /** Quanto de cada R$ 10 vendidos foi lucro (para explicar a quem não é do ramo). */
    deCada10: r.total > 0 ? r2((lucro / r.total) * 10) : 0,
  };
}

/** Produtos mais vendidos primeiro; os de valor zero (ex.: taxa do cartão) vão para o fim. */
export function produtosDoDia(produtos: ProdutoDia[]): ProdutoDia[] {
  return [...produtos].sort((a, b) => b.valor - a.valor || b.lucro - a.lucro);
}
