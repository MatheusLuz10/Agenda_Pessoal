import { describe, expect, it } from "vitest";
import { totaisProdutos } from "./totaisProdutos";

const base = { precoVendaEmbalagem: null, unidadesPorEmbalagem: 12 };

describe("totais da tela Produtos", () => {
  it("soma custo, venda e lucro do que está em estoque", () => {
    const t = totaisProdutos([
      { ...base, saldo: 10, custoUnitario: 3, precoVenda: 5 },
      { ...base, saldo: 24, custoUnitario: 2, precoVenda: null, precoVendaEmbalagem: 60 }, // 5,00 por unidade
    ]);
    expect(t.custo).toBe(78);
    expect(t.venda).toBe(170);
    expect(t.lucro).toBe(92);
    expect(t.margem).toBeCloseTo(54.12, 1);
    expect(t.comEstoque).toBe(2);
  });
  it("sem estoque ou estoque negativo não conta", () => {
    const t = totaisProdutos([
      { ...base, saldo: 0, custoUnitario: 3, precoVenda: 5 },
      { ...base, saldo: -4, custoUnitario: 3, precoVenda: 5 },
    ]);
    expect(t).toMatchObject({ custo: 0, venda: 0, lucro: 0, comEstoque: 0, margem: null });
  });
  it("sem preço de venda: custo entra no total, mas fica fora do lucro (e vice-versa)", () => {
    const t = totaisProdutos([
      { ...base, saldo: 10, custoUnitario: 3, precoVenda: 5 },
      { ...base, saldo: 5, custoUnitario: 4, precoVenda: null },
      { ...base, saldo: 2, custoUnitario: null, precoVenda: 10 },
    ]);
    expect(t.custo).toBe(50);
    expect(t.venda).toBe(70);
    expect(t.lucro).toBe(20);
    expect(t).toMatchObject({ semVenda: 1, custoSemVenda: 20, semCusto: 1, vendaSemCusto: 20 });
  });
  it("consumo interno: custo no total, fora da venda e do lucro, sem contar como 'sem preço'", () => {
    const t = totaisProdutos([
      { ...base, saldo: 10, custoUnitario: 3, precoVenda: 5 },
      { ...base, saldo: 100, custoUnitario: 0.1, precoVenda: null, consumoInterno: true },
    ]);
    expect(t).toMatchObject({ custo: 40, venda: 50, lucro: 20, semVenda: 0, interno: 1, custoInterno: 10 });
  });
});
