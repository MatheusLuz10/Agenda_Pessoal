import { chaveItem, type ItemPedidoSite } from "@/modules/deu-sede/domain/entrega";
import type { ComboSite, ProdutoSite, PromocaoSite } from "@/modules/deu-sede/domain/site";

// O CLIENTE SÓ PEDE O QUE TEM NO ESTOQUE (0117). Unidade, caixa, promoção e
// combo do mesmo produto gastam o mesmo estoque, então a conta é por produto,
// somando o carrinho inteiro. O banco confere de novo ao receber o pedido.

export interface EstoqueSite {
  /** unidades de cada produto (sem a 0117 no banco vem vazio: sem limite) */
  saldo: Map<string, number>;
  /** quantas unidades de cada produto um item do carrinho gasta */
  gasta: Map<string, { produto_id: string; unidades: number }[]>;
}

type Chave = Pick<ItemPedidoSite, "produto_id" | "embalagem" | "tipo">;

export function montarEstoque(produtos: ProdutoSite[], promocoes: PromocaoSite[], combos: ComboSite[]): EstoqueSite {
  const saldo: EstoqueSite["saldo"] = new Map();
  const gasta: EstoqueSite["gasta"] = new Map();
  const guardar = (id: string, s: number | null | undefined) => s !== null && s !== undefined && saldo.set(id, Number(s));
  for (const p of produtos) {
    guardar(p.id, p.saldo);
    gasta.set(chaveItem({ produto_id: p.id, embalagem: false }), [{ produto_id: p.id, unidades: 1 }]);
    gasta.set(chaveItem({ produto_id: p.id, embalagem: true }), [{ produto_id: p.id, unidades: Number(p.unidades_por_embalagem) || 1 }]);
  }
  for (const p of promocoes) {
    guardar(p.produto_id, p.saldo);
    gasta.set(chaveItem({ produto_id: p.id, embalagem: false, tipo: "promocao" }), [{ produto_id: p.produto_id, unidades: Number(p.quantidade) }]);
  }
  for (const c of combos) {
    const itens = (c.itens ?? []).filter((i) => i.produto_id);
    for (const i of itens) guardar(i.produto_id!, i.saldo);
    gasta.set(chaveItem({ produto_id: c.id, embalagem: false, tipo: "combo" }), itens.map((i) => ({ produto_id: i.produto_id!, unidades: Number(i.quantidade) })));
  }
  return { saldo, gasta };
}

/** Quantos deste item ainda cabem no carrinho (Infinity = sem limite conhecido). */
export function aindaCabem(e: EstoqueSite, carrinho: ItemPedidoSite[], item: Chave): number {
  const usado = new Map<string, number>();
  for (const i of carrinho)
    for (const g of e.gasta.get(chaveItem(i)) ?? []) usado.set(g.produto_id, (usado.get(g.produto_id) ?? 0) + g.unidades * i.quantidade);
  let cabem = Infinity;
  for (const g of e.gasta.get(chaveItem(item)) ?? []) {
    const s = e.saldo.get(g.produto_id);
    if (s === undefined || g.unidades <= 0) continue;
    cabem = Math.min(cabem, Math.max(0, Math.floor((s - (usado.get(g.produto_id) ?? 0)) / g.unidades)));
  }
  return cabem;
}
