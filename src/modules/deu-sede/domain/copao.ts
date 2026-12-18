// COPÃO (teste, sem mexer no banco da DEU SEDE!): no PDV entra como item
// "Outro" com o nome "Copão · Tipo · 100 ml". Cada tipo tem a sua bebida
// fixa, o preço, quantos ml de bebida leva e o tamanho da garrafa. O
// relatório lê as vendas e mostra quantos ml e quantas garrafas saíram —
// o estoque das garrafas NÃO muda.
// Os tipos ficam guardados no "rascunho" do login (função que já existe).

export interface TipoCopao {
  id: string;
  /** o que aparece no PDV: Gin, Dreher, Busca Brisa... */
  nome: string;
  preco: number;
  /** a bebida que sai da garrafa (ex.: Gin, Conhaque Dreher) */
  bebida: string;
  /** ml de bebida em cada copão */
  ml: number;
  /** tamanho da garrafa em ml (para contar as garrafas) */
  garrafa_ml: number;
  /** custo de UM copão (bebida + energético + gelo + copo + canudo); null = sem custo.
   *  Com bebida_produto_id, o banco recalcula na venda pelo custo do estoque (0100). */
  custo?: number | null;
  /** produto do estoque que é a bebida do copão (custo automático) */
  bebida_produto_id?: string | null;
}

export const CHAVE_COPAO = "config:copao";

/** Para começar (preços desde 13/12/2026: Gin R$ 12, Dreher R$ 10, Busca Brisa R$ 15). */
export const COPAO_PADRAO: TipoCopao[] = [
  { id: "gin", nome: "Gin", preco: 12, bebida: "Gin", ml: 100, garrafa_ml: 1000 },
  { id: "dreher", nome: "Dreher", preco: 10, bebida: "Conhaque Dreher", ml: 100, garrafa_ml: 900 },
  { id: "busca_brisa", nome: "Busca Brisa", preco: 15, bebida: "Busca Brisa", ml: 100, garrafa_ml: 1000 },
];

const num = (v: unknown, padrao = 0) => (Number.isFinite(Number(v)) ? Number(v) : padrao);

/** Lê os tipos guardados (ou os iniciais). */
export function lerTiposCopao(dados: unknown): TipoCopao[] {
  const lista = (dados as { tipos?: unknown } | null)?.tipos;
  if (!Array.isArray(lista) || !lista.length) return COPAO_PADRAO;
  return lista
    .map((t, i) => ({
      id: String((t as TipoCopao).id || `tipo_${i}`),
      nome: String((t as TipoCopao).nome ?? "").trim(),
      preco: num((t as TipoCopao).preco),
      bebida: String((t as TipoCopao).bebida ?? "").trim(),
      ml: num((t as TipoCopao).ml),
      garrafa_ml: num((t as TipoCopao).garrafa_ml, 1000),
      bebida_produto_id: (t as TipoCopao).bebida_produto_id ? String((t as TipoCopao).bebida_produto_id) : null,
      custo: (t as TipoCopao).custo === null || (t as TipoCopao).custo === undefined || (t as TipoCopao).custo === ("" as unknown) ? null : num((t as TipoCopao).custo),
    }))
    .filter((t) => t.nome.length >= 2);
}

/** Nome do item na venda. */
export const nomeCopao = (t: Pick<TipoCopao, "nome" | "ml">) => `Copão · ${t.nome.trim()} · ${Math.round(t.ml)} ml`;

/** Lê o nome do item de volta. Copões antigos (lançados à mão como "copão dreher") voltam sem ml. */
export function lerCopao(nome: string): { tipo: string; ml: number | null } | null {
  const p = nome.split(" · ");
  if (p.length === 3 && /^cop[aã]o$/i.test(p[0])) {
    const ml = Number(p[2].replace(/\D/g, ""));
    return { tipo: p[1], ml: ml > 0 ? ml : null };
  }
  if (!/cop[aã]o/i.test(nome)) return null;
  // antigo: tenta achar o tipo pelo nome
  const tipo = /gin/i.test(nome) ? "Gin" : /dreher/i.test(nome) ? "Dreher" : /busca/i.test(nome) ? "Busca Brisa" : "Sem tipo";
  return { tipo, ml: null };
}

export interface LinhaRelatorioCopao {
  tipo: string;
  bebida: string;
  copoes: number;
  /** só dos copões com ml (os lançados pelo botão Copão) */
  ml: number;
  garrafas: number | null;
  /** copões antigos, sem ml */
  semMl: number;
  valor: number;
}

/** Relatório: por tipo, quantos copões, ml e garrafas. */
export function relatorioCopao(itens: { produto_nome: string; quantidade_unidades: number; subtotal: number }[], tipos: TipoCopao[]): LinhaRelatorioCopao[] {
  const m = new Map<string, LinhaRelatorioCopao>();
  for (const i of itens) {
    const c = lerCopao(i.produto_nome);
    if (!c) continue;
    const t = tipos.find((x) => x.nome.toLowerCase() === c.tipo.toLowerCase());
    const l = m.get(c.tipo) ?? { tipo: c.tipo, bebida: t?.bebida ?? "—", copoes: 0, ml: 0, garrafas: null, semMl: 0, valor: 0 };
    const q = num(i.quantidade_unidades);
    l.copoes += q;
    l.valor += num(i.subtotal);
    if (c.ml) l.ml += c.ml * q;
    else l.semMl += q;
    m.set(c.tipo, l);
  }
  return [...m.values()]
    .map((l) => {
      const t = tipos.find((x) => x.nome.toLowerCase() === l.tipo.toLowerCase());
      return { ...l, garrafas: t && t.garrafa_ml > 0 ? Math.round((l.ml / t.garrafa_ml) * 100) / 100 : null };
    })
    .sort((a, b) => b.copoes - a.copoes);
}
