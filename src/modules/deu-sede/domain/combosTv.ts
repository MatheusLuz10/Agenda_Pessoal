import type { ComboSite, ProdutoSite } from "@/modules/deu-sede/domain/site";

// COMBOS NA TV (pedido do dono em 01/01/2027): "aparece três produtos e aí
// depois mostra os combos. Aí mostra mais três produtos novos e mostra o
// combo. Assim você vai indo." Os combos vêm do app (preço e itens do banco),
// só os que têm tudo no estoque, com a foto de cada produto do combo.

export interface ItemComboTv {
  nome: string;
  qtd: string;
  foto: string | null;
}
export interface ComboTv {
  id: string;
  nome: string;
  grupo: string;
  linha: string;
  preco: number;
  itens: ItemComboTv[];
}

/** Combos que passam na TV: disponíveis (tudo no estoque) e com preço. */
export function combosDaTv(combos: ComboSite[], produtos: ProdutoSite[]): ComboTv[] {
  const fotos = new Map(produtos.map((p) => [p.id, p.foto ?? null]));
  return (combos ?? [])
    .filter((c) => c.disponivel && c.preco !== null && !Number.isNaN(Number(c.preco)))
    .map((c) => ({
      id: c.id,
      nome: c.nome.trim(),
      grupo: c.grupo?.trim() ?? "",
      linha: c.linha?.trim() ?? "",
      preco: Number(c.preco),
      itens: (c.itens ?? []).map((i) => ({
        nome: i.nome,
        qtd: String(Number(i.quantidade) || 1).replace(".", ","),
        foto: (i.produto_id && fotos.get(i.produto_id)) || null,
      })),
    }));
}

/**
 * Três produtos, um combo, mais três produtos, outro combo... A volta só
 * termina quando todos os produtos e todos os combos já passaram: a lista
 * que acabar antes recomeça do início.
 */
export function comCombos<T>(produtos: T[], combos: T[], aCada = 3): T[] {
  if (!combos.length) return [...produtos];
  if (!produtos.length) return [...combos];
  const blocos = Math.max(Math.ceil(produtos.length / aCada), combos.length);
  const r: T[] = [];
  for (let b = 0; b < blocos; b++) {
    for (let k = 0; k < aCada; k++) r.push(produtos[(b * aCada + k) % produtos.length]);
    r.push(combos[b % combos.length]);
  }
  return r;
}
