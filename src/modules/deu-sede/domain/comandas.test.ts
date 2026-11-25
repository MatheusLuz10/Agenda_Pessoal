import { describe, expect, it } from "vitest";
import type { ProdutoPdv } from "@/modules/deu-sede/data/tipos";
import { comandaParaCarrinho, rotuloComanda, type Comanda } from "@/modules/deu-sede/domain/comandas";

const prod = (id: string, preco: number): ProdutoPdv => ({ produto_id: id, nome: id, codigo: null, marca: null, categoria_id: "c", categoria_nome: "C", tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: preco, preco_venda_embalagem: null, saldo_unidades: 50 });
const item = (o: Partial<Comanda["itens"][number]>) => ({ id: Math.random().toString(), produto_id: null, combo_id: null, descricao: "x", unidade_venda: "unidade" as const, quantidade: 1, preco_unitario: 8, lancado_por: null, lancado_em: "", ...o });

describe("comandas", () => {
  it("rótulo da mesa e do nome", () => {
    expect(rotuloComanda({ mesa: 3, nome: null })).toBe("Mesa 3");
    expect(rotuloComanda({ mesa: null, nome: "Balcão" })).toBe("Balcão");
    expect(rotuloComanda({ mesa: 2, nome: "João" })).toBe("Mesa 2 · João");
  });
  it("vira carrinho: junta iguais, mantém preço lançado, avulso vira Outro", () => {
    const c: Comanda = { id: "c", numero: 1, mesa: 1, nome: null, status: "aberta", aberta_por: null, aberta_em: "", total: 0, itens: [
      item({ produto_id: "skol", quantidade: 2, preco_unitario: 5 }),
      item({ produto_id: "skol", quantidade: 1, preco_unitario: 5 }),
      item({ produto_id: "skol", quantidade: 1, preco_unitario: 4.5 }),
      item({ descricao: "Porção", quantidade: 1, preco_unitario: 10 }),
    ] };
    const carr = comandaParaCarrinho(c, [prod("skol", 5)]);
    expect(carr.map((i) => [i.produto.nome, i.quantidade, i.preco_manual])).toEqual([["skol", 3, null], ["skol", 1, 4.5], ["Porção", 1, null]]);
    expect(carr[2].avulso).toBeTruthy();
  });
});
