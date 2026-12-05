import { describe, expect, it } from "vitest";
import { aplicarPromocoes, descreverPromocao, linhasPromocaoCarrinho, type ItemCarrinho, type PromocaoProduto } from "@/modules/deu-sede/domain/pdv";
import { linhasPromocaoComanda, type Comanda } from "@/modules/deu-sede/domain/comandas";
import type { ProdutoPdv } from "@/modules/deu-sede/data/tipos";

const brahma: ProdutoPdv = {
  produto_id: "brahma",
  nome: "Cerveja Brahma Chopp Lata 269ml",
  codigo: null,
  marca: null,
  categoria_id: "c",
  categoria_nome: "Cervejas",
  tipo_embalagem: "fardo",
  unidades_por_embalagem: 15,
  preco_venda: 4,
  preco_venda_embalagem: 45,
  saldo_unidades: 400,
};
const promo: PromocaoProduto = { id: "p1", produto_id: "brahma", produto_nome: "Brahma", quantidade: 3, preco: 10, ativo: true };
const item = (c: Partial<ItemCarrinho>): ItemCarrinho => ({ chave: crypto.randomUUID(), produto: brahma, unidade_venda: "unidade", quantidade: 1, preco_manual: null, desconto: 0, desconto_tipo: "valor", ...c });

describe("promoção por produto (3 Brahma por R$ 10)", () => {
  it("dá R$ 2 a cada 3 unidades; o que sobra fica no preço normal", () => {
    const r = (q: number) => aplicarPromocoes(linhasPromocaoCarrinho([item({ quantidade: q })]), [promo]);
    expect(r(2)).toEqual([]);
    expect(r(3)).toEqual([{ promocao: promo, vezes: 1, valor: 2 }]);
    expect(r(5)[0].valor).toBe(2);
    expect(r(7)[0]).toMatchObject({ vezes: 2, valor: 4 });
  });

  it("soma as linhas do mesmo produto", () => {
    expect(aplicarPromocoes(linhasPromocaoCarrinho([item({ quantidade: 2 }), item({ quantidade: 1 })]), [promo])[0].valor).toBe(2);
  });

  it("não entra: fardo, preço digitado, desconto no item ou promoção desligada", () => {
    const linhas = linhasPromocaoCarrinho([
      item({ unidade_venda: "embalagem", quantidade: 3 }),
      item({ quantidade: 3, preco_manual: 3.5 }),
      item({ quantidade: 3, desconto: 1 }),
    ]);
    expect(aplicarPromocoes(linhas, [promo])).toEqual([]);
    expect(aplicarPromocoes(linhasPromocaoCarrinho([item({ quantidade: 3 })]), [{ ...promo, ativo: false }])).toEqual([]);
  });

  it("comanda: conta só o que foi lançado no preço normal de agora", () => {
    const c = {
      itens: [
        { id: "1", produto_id: "brahma", combo_id: null, descricao: "Brahma", unidade_venda: "unidade", quantidade: 1, preco_unitario: 4, lancado_por: null, lancado_em: "" },
        { id: "2", produto_id: "brahma", combo_id: null, descricao: "Brahma", unidade_venda: "unidade", quantidade: 1, preco_unitario: 4, lancado_por: null, lancado_em: "" },
        { id: "3", produto_id: "brahma", combo_id: null, descricao: "Brahma", unidade_venda: "unidade", quantidade: 1, preco_unitario: 4, lancado_por: null, lancado_em: "" },
        { id: "4", produto_id: "brahma", combo_id: null, descricao: "Brahma", unidade_venda: "unidade", quantidade: 3, preco_unitario: 3, lancado_por: null, lancado_em: "" },
      ],
    } as Pick<Comanda, "itens">;
    expect(aplicarPromocoes(linhasPromocaoComanda(c, [brahma]), [promo])).toEqual([{ promocao: promo, vezes: 1, valor: 2 }]);
  });

  it("descreve", () => expect(descreverPromocao(promo)).toBe("3 por R$ 10,00"));
});
