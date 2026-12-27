import { describe, expect, it } from "vitest";
import { alertasDeCombo, type ComboParaAlerta } from "./lucroCombo";

const combo = (nome: string, preco: number, custo: number, extra: Partial<ComboParaAlerta> = {}): ComboParaAlerta => ({
  id: nome, nome, preco, custo, ativo: true, sem_custo: false, itens: [{ nome: "Item", custo_unitario: custo }], ...extra,
});

describe("alerta de lucro dos combos", () => {
  it("combo com boa margem não entra", () => {
    expect(alertasDeCombo([combo("Busca Brisa", 75, 54.85)])).toEqual([]);
  });
  it("lucro abaixo de 15% entra como lucro baixo", () => {
    const [a] = alertasDeCombo([combo("Eternity + 2 Monster", 55, 47.07)]);
    expect(a.motivo).toBe("lucro_baixo");
    expect(a.lucro).toBe(7.93);
    expect(a.margem).toBeCloseTo(0.144, 3);
  });
  it("preço igual ou menor que o custo entra como sem lucro, primeiro da lista", () => {
    const r = alertasDeCombo([combo("Baixo", 55, 47.07), combo("Prejuízo", 40, 45)]);
    expect(r.map((x) => [x.nome, x.motivo])).toEqual([["Prejuízo", "sem_lucro"], ["Baixo", "lucro_baixo"]]);
  });
  it("produto sem custo no cadastro entra como sem custo", () => {
    const [a] = alertasDeCombo([combo("X", 50, 20, { itens: [{ nome: "Gelo", custo_unitario: null }, { nome: "Vodka", custo_unitario: 20 }] })]);
    expect(a.motivo).toBe("sem_custo");
    expect(a.semCusto).toEqual(["Gelo"]);
  });
  it("combo desativado não entra", () => {
    expect(alertasDeCombo([combo("Off", 10, 20, { ativo: false })])).toEqual([]);
  });
});
