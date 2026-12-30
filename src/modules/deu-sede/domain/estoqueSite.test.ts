import { describe, expect, it } from "vitest";
import { aindaCabem, montarEstoque } from "./estoqueSite";
import type { ItemPedidoSite } from "./entrega";
import type { ComboSite, ProdutoSite, PromocaoSite } from "./site";

const lata = { id: "lata", nome: "Lata", unidades_por_embalagem: 6, saldo: 10, disponivel: true } as ProdutoSite;
const promo = { id: "promo", produto_id: "lata", quantidade: 3, saldo: 10 } as PromocaoSite;
const combo = { id: "combo", itens: [{ produto_id: "lata", nome: "Lata", quantidade: 2, saldo: 10 }] } as ComboSite;
const e = montarEstoque([lata], [promo], [combo]);
const item = (x: Partial<ItemPedidoSite>): ItemPedidoSite => ({ produto_id: "lata", nome: "", embalagem: false, preco: 1, quantidade: 1, ...x });

describe("estoque no carrinho do site", () => {
  it("unidade, caixa, promoção e combo respeitam o saldo", () => {
    expect(aindaCabem(e, [], item({}))).toBe(10);
    expect(aindaCabem(e, [], item({ embalagem: true }))).toBe(1);
    expect(aindaCabem(e, [], item({ produto_id: "promo", tipo: "promocao" }))).toBe(3);
    expect(aindaCabem(e, [], item({ produto_id: "combo", tipo: "combo" }))).toBe(5);
  });
  it("tudo do mesmo produto gasta o mesmo estoque", () => {
    const c = [item({ embalagem: true }), item({ produto_id: "combo", tipo: "combo" })]; // 6 + 2
    expect(aindaCabem(e, c, item({}))).toBe(2);
    expect(aindaCabem(e, c, item({ embalagem: true }))).toBe(0);
    expect(aindaCabem(e, c, item({ produto_id: "promo", tipo: "promocao" }))).toBe(0);
  });
  it("sem o saldo do banco não limita", () => {
    expect(aindaCabem(montarEstoque([{ ...lata, saldo: undefined }], [], []), [], item({}))).toBe(Infinity);
  });
});
