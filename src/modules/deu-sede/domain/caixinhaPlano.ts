// CAIXINHAS, segunda parte (0110): subida do lucro, prêmio e quanto tem guardado.

export interface UsoCaixinha {
  id: number;
  criado_em: string;
  nome: string;
  tipo: "uso" | "premio";
  valor: number;
  descricao: string;
  quem: string;
  desfeito: boolean;
}

export interface PlanoCaixinha {
  guardado: Record<string, number>;
  plano: { ativa: boolean; passo: number; teto: number; comeca_em: string; degraus: { dia: string; percentual: number }[] };
  premio: { trimestre: string; liberado: boolean; proximo: string; base: number; valor: number; tirado: number | null };
  giro: { vendas: number; compras: number; percentual: number };
  usos: UsoCaixinha[];
}

const n = (v: unknown) => Number(v) || 0;

export function lerPlano(d: PlanoCaixinha): PlanoCaixinha {
  return {
    guardado: Object.fromEntries(Object.entries(d.guardado ?? {}).map(([k, v]) => [k, n(v)])),
    plano: { ...d.plano, passo: n(d.plano.passo), teto: n(d.plano.teto), degraus: d.plano.degraus.map((x) => ({ dia: x.dia, percentual: n(x.percentual) })) },
    premio: { ...d.premio, base: n(d.premio.base), valor: n(d.premio.valor), tirado: d.premio.tirado === null ? null : n(d.premio.tirado) },
    giro: { vendas: n(d.giro.vendas), compras: n(d.giro.compras), percentual: n(d.giro.percentual) },
    usos: (d.usos ?? []).map((u) => ({ ...u, valor: n(u.valor) })),
  };
}

/**
 * A mercadoria cabe no que sobra depois das caixinhas? Negativo = comprou mais
 * do que sobrou, e aí não é hora de subir o percentual.
 */
export function folgaDoGiro(g: PlanoCaixinha["giro"]): number {
  return Math.round((g.vendas * (1 - g.percentual / 100) - g.compras) * 100) / 100;
}
