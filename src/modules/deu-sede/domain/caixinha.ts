// CAIXINHAS (0108): quanto separar das vendas de cada dia, por caixinha.

export interface Caixinha {
  id: string;
  nome: string;
  detalhe: string;
  percentual: number;
  pendente: number;
  /** Só das semanas que já fecharam (até domingo). */
  a_retirar: number;
  retirado: number;
}

export interface ItemDia {
  id: string;
  nome: string;
  percentual: number;
  falta: number;
  retirado: number;
}

export interface DiaCaixinha {
  dia: string;
  vendas: number;
  falta: number;
  retirado: number;
  itens: ItemDia[];
}

export interface RetiradaCaixinha {
  id: number;
  created_at: string;
  valor: number;
  descricao: string;
  nome: string;
  dias: number;
  desfeita: boolean;
}

export interface DadosCaixinha {
  hoje: string;
  saldo_caixa: number;
  pendente: number;
  /** Segunda-feira da semana atual. */
  segunda: string;
  a_retirar: number;
  caixinhas: Caixinha[];
  dias: DiaCaixinha[];
  retiradas: RetiradaCaixinha[];
}

const n = (v: unknown) => Number(v) || 0;

/** O banco pode devolver números como texto: converte tudo. */
export function lerCaixinha(d: DadosCaixinha): DadosCaixinha {
  return {
    hoje: d.hoje,
    saldo_caixa: n(d.saldo_caixa),
    pendente: n(d.pendente),
    segunda: d.segunda,
    a_retirar: n(d.a_retirar),
    caixinhas: (d.caixinhas ?? []).map((c) => ({ ...c, percentual: n(c.percentual), pendente: n(c.pendente), a_retirar: n(c.a_retirar), retirado: n(c.retirado) })),
    dias: (d.dias ?? []).map((x) => ({
      dia: x.dia,
      vendas: n(x.vendas),
      falta: n(x.falta),
      retirado: n(x.retirado),
      itens: (x.itens ?? []).map((i) => ({ ...i, percentual: n(i.percentual), falta: n(i.falta), retirado: n(i.retirado) })),
    })),
    retiradas: (d.retiradas ?? []).map((r) => ({ ...r, valor: n(r.valor), dias: n(r.dias) })),
  };
}

/** Soma dias a uma data AAAA-MM-DD, sem depender do fuso do aparelho. */
export function somarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * O que retirar agora: se há semana fechada sem retirar, é o total dela (até domingo);
 * senão, a semana atual ainda está juntando e a retirada é na próxima segunda.
 */
export function semanaDaRetirada(d: Pick<DadosCaixinha, "segunda" | "a_retirar" | "pendente">) {
  const fechada = d.a_retirar > 0;
  return {
    fechada,
    valor: fechada ? d.a_retirar : d.pendente,
    juntando: fechada ? Math.round((d.pendente - d.a_retirar) * 100) / 100 : d.pendente,
    ate: fechada ? somarDias(d.segunda, -1) : null,
    proximaSegunda: somarDias(d.segunda, 7),
  };
}

/** Soma dos percentuais digitados (vírgula ou ponto); null se algum for inválido. */
export function somarPercentuais(valores: (number | null)[]): number | null {
  let t = 0;
  for (const v of valores) {
    if (v === null || Number.isNaN(v) || v < 0 || v > 50) return null;
    t += v;
  }
  return Math.round(t * 100) / 100;
}
