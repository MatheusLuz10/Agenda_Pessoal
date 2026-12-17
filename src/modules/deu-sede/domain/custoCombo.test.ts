import { describe, expect, it } from "vitest";
import { custoDoItemDoCombo } from "@/modules/deu-sede/domain/custoCombo";

describe("custo do produto dentro do combo", () => {
  it("usa o preço de custo do cadastro, mesmo com a última entrada diferente", () => {
    // gelo saborizado: cadastro R$ 2,50, última nota R$ 3,00
    expect(custoDoItemDoCombo(2.5, 3)).toBe(2.5);
    expect(custoDoItemDoCombo("2.5000", "3.0000")).toBe(2.5);
  });
  it("sem custo no cadastro, usa a última entrada", () => {
    expect(custoDoItemDoCombo(null, 3)).toBe(3);
    expect(custoDoItemDoCombo(undefined, "4.0000")).toBe(4);
  });
  it("sem nenhum dos dois, fica sem custo", () => {
    expect(custoDoItemDoCombo(null, null)).toBeNull();
    expect(custoDoItemDoCombo(undefined, undefined)).toBeNull();
  });
  it("custo zero no cadastro vale (não cai para a entrada)", () => {
    expect(custoDoItemDoCombo(0, 3)).toBe(0);
  });
});
