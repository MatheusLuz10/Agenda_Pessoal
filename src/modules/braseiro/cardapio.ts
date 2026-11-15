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
