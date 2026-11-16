import type { Desenho } from "@/modules/braseiro/ilustracoes";

// Cardápio do BRASEIRO: fica no banco (migração 0027) e é gerenciado na
// própria aba, com a senha do ADM.

export type Categoria = "espetinhos" | "acompanhamentos" | "bebidas" | "combos";

export interface ItemCardapio {
  id: string;
  nome: string;
  descricao: string;
  preco: number;
  categoria: Categoria;
  desenho: Desenho;
  /** acabou por hoje: aparece no cardápio, mas não dá para pedir */
  esgotado: boolean;
  ordem: number;
  produto_estoque_id?: string | null;
  unidades_estoque?: number;
  produto_estoque_nome?: string | null;
  saldo_estoque?: number | null;
  /** sabor vendido em formatos (simples, jantinha, coberto, só o espeto) — migração 0033 */
  formatos?: boolean;
  preco_simples?: number | null;
  preco_jantinha?: number | null;
  preco_coberto?: number | null;
  /** combo: o que vem nele */
  composicao?: ParteCombo[];
}

export type Formato = "adicional" | "simples" | "jantinha" | "coberto_alho" | "coberto_verde" | "coberto_crocante";
export type GrupoFormato = "adicional" | "simples" | "jantinha" | "coberto";

export type ParteCombo =
  | { tipo: "espeto"; formato: GrupoFormato; quantidade: number }
  | { tipo: "item"; item_id: string; quantidade: number }
  | { tipo: "bebida"; quantidade: number };

export const FORMATOS: { valor: Formato; rotulo: string; curto: string; descricao: string }[] = [
  { valor: "simples", rotulo: "Espetinho simples", curto: "Simples", descricao: "Farofa, vinagrete e molho" },
  { valor: "jantinha", rotulo: "Jantinha completa", curto: "Jantinha", descricao: "Arroz, mandioca, farofa, vinagrete e molho" },
  { valor: "coberto_alho", rotulo: "Coberto Alho", curto: "Coberto Alho", descricao: "Maionese de alho e batata palha" },
  { valor: "coberto_verde", rotulo: "Coberto Verde", curto: "Coberto Verde", descricao: "Maionese verde e batata palha" },
  { valor: "coberto_crocante", rotulo: "Coberto Crocante", curto: "Coberto Crocante", descricao: "Maionese temperada e farofa fina" },
  { valor: "adicional", rotulo: "Só o espeto", curto: "Só o espeto", descricao: "Espeto adicional, sem acompanhamento" },
];
export const ROTULO_GRUPO: Record<GrupoFormato, string> = { adicional: "só o espeto", simples: "espetinho simples", jantinha: "jantinha", coberto: "coberto" };
export const grupoDoFormato = (f: Formato): GrupoFormato => (f.startsWith("coberto") ? "coberto" : (f as GrupoFormato));
export const rotuloFormato = (f: Formato | null | undefined) => FORMATOS.find((x) => x.valor === f)?.rotulo ?? "";

/** Preço do item num formato (null = não vende assim). Sem formato: o preço do item. */
export function precoNoFormato(item: ItemCardapio, f?: Formato | null): number | null {
  const n = (v: number | null | undefined) => (v === null || v === undefined ? null : Number(v));
  if (!item.formatos || !f || f === "adicional") return Number(item.preco);
  if (f === "simples") return n(item.preco_simples);
  if (f === "jantinha") return n(item.preco_jantinha);
  return n(item.preco_coberto);
}

/** Menor preço do item (para mostrar "a partir de"). */
export function menorPreco(item: ItemCardapio): number {
  if (!item.formatos) return Number(item.preco);
  const ps = FORMATOS.map((f) => precoNoFormato(item, f.valor)).filter((v): v is number => v !== null);
  return ps.length ? Math.min(...ps) : Number(item.preco);
}

const PLURAL: Record<GrupoFormato, [string, string]> = {
  adicional: ["espeto", "espetos"],
  simples: ["espetinho simples", "espetinhos simples"],
  jantinha: ["jantinha", "jantinhas"],
  coberto: ["coberto", "cobertos"],
};

/** Texto da composição de um combo. */
export function descreverComposicao(c: ParteCombo[] | undefined, itens: ItemCardapio[]): string {
  return (c ?? [])
    .map((p) =>
      p.tipo === "espeto"
        ? `${p.quantidade} ${PLURAL[p.formato][p.quantidade > 1 ? 1 : 0]}`
        : p.tipo === "bebida"
          ? `${p.quantidade} ${p.quantidade > 1 ? "bebidas" : "bebida"}`
          : `${p.quantidade > 1 ? `${p.quantidade}× ` : ""}${itens.find((i) => i.id === p.item_id)?.nome.toLowerCase() ?? "item"}`,
    )
    .join(" + ");
}

export const CATEGORIAS: { valor: Categoria; rotulo: string }[] = [
  { valor: "espetinhos", rotulo: "Espetinhos" },
  { valor: "acompanhamentos", rotulo: "Acompanhamentos" },
  { valor: "bebidas", rotulo: "Bebidas" },
  { valor: "combos", rotulo: "Combos" },
];

/** Desenhos que o item pode usar (os mesmos que o banco aceita). */
export const DESENHOS: { valor: Desenho; rotulo: string }[] = [
  { valor: "carne", rotulo: "Espetinho de carne" },
  { valor: "frango", rotulo: "Espetinho de frango" },
  { valor: "linguica", rotulo: "Linguiça" },
  { valor: "coracao", rotulo: "Coraçãozinho" },
  { valor: "queijo", rotulo: "Queijo coalho" },
  { valor: "kafta", rotulo: "Kafta" },
  { valor: "misto", rotulo: "Espetinho misto" },
  { valor: "pao", rotulo: "Pão de alho" },
  { valor: "farofa", rotulo: "Farofa" },
  { valor: "vinagrete", rotulo: "Vinagrete" },
  { valor: "mandioca", rotulo: "Mandioca" },
  { valor: "arroz", rotulo: "Arroz" },
  { valor: "tropeiro", rotulo: "Feijão tropeiro" },
  { valor: "lata-refri", rotulo: "Lata de refrigerante" },
  { valor: "lata-guarana", rotulo: "Lata de guaraná" },
  { valor: "lata-cerveja", rotulo: "Lata de cerveja" },
  { valor: "garrafa-cerveja", rotulo: "Garrafa de cerveja" },
  { valor: "agua", rotulo: "Água" },
  { valor: "combo", rotulo: "Combo" },
];

/** Desenho sugerido para um item novo de cada categoria. */
export const DESENHO_PADRAO: Record<Categoria, Desenho> = {
  espetinhos: "carne",
  acompanhamentos: "farofa",
  bebidas: "lata-refri",
  combos: "combo",
};

export const real = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
