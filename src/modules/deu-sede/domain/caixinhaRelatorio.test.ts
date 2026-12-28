import { describe, expect, it } from "vitest";
import { contaDoDia, lerRelatorio, produtosDoDia } from "./caixinhaRelatorio";

const caixinhas = [
  { id: "lucro", nome: "Lucro", percentual: 5, separar: 72.83, retirado: 0, falta: 72.83 },
  { id: "matheus", nome: "Matheus", percentual: 3, separar: 43.7, retirado: 0, falta: 43.7 },
  { id: "eron", nome: "Eron", percentual: 3, separar: 43.7, retirado: 0, falta: 43.7 },
  { id: "impostos", nome: "Impostos", percentual: 1, separar: 14.57, retirado: 0, falta: 14.57 },
  { id: "contas", nome: "Contas da loja", percentual: 12, separar: 174.78, retirado: 0, falta: 174.78 },
];

describe("relatório do dia das caixinhas", () => {
  it("divide o que vendeu em mercadoria, caixinhas e sobra", () => {
    const c = contaDoDia({ total: 1456.5, custo: 832.69, caixinhas });
    expect(c.lucro).toBe(623.81);
    expect(c.caixinhas).toBe(349.58);
    expect(c.sobra).toBe(274.23);
    expect(c.margem).toBe(42.83);
  });

  it("mostra quando as caixinhas pedem mais que o lucro", () => {
    const c = contaDoDia({ total: 100, custo: 90, caixinhas: [{ ...caixinhas[0], separar: 24 }] });
    expect(c.lucro).toBe(10);
    expect(c.sobra).toBe(-14);
  });

  it("dia sem venda não divide por zero", () => {
    const c = contaDoDia({ total: 0, custo: 0, caixinhas: [] });
    expect(c).toMatchObject({ lucro: 0, margem: 0, caixinhas: 0, sobra: 0, deCada10: 0 });
  });

  it("lê números que vêm como texto", () => {
    const r = lerRelatorio({ dia: "2026-12-27", vendas: "38", total: "33.5", custo: "20", descontos: null, produtos: [{ nome: "X", quantidade: "2", valor: "10", lucro: "4" }] } as never);
    expect(r.total).toBe(33.5);
    expect(r.descontos).toBe(0);
    expect(r.produtos[0].quantidade).toBe(2);
    expect(r.formas).toEqual([]);
  });

  it("ordena do que mais vendeu para o que menos vendeu", () => {
    const p = produtosDoDia([
      { nome: "Taxa", quantidade: 1, valor: 0, lucro: -2 },
      { nome: "Old Parr", quantidade: 1, valor: 180, lucro: 130 },
      { nome: "Skol", quantidade: 9, valor: 36, lucro: 12 },
    ]);
    expect(p.map((x) => x.nome)).toEqual(["Old Parr", "Skol", "Taxa"]);
  });
});
