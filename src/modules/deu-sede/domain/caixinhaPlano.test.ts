import { describe, expect, it } from "vitest";
import { folgaDoGiro } from "./caixinhaPlano";

describe("plano das caixinhas", () => {
  it("avisa quando a compra passa do que sobra das vendas", () => {
    expect(folgaDoGiro({ vendas: 1000, compras: 700, percentual: 22 })).toBe(80);
    expect(folgaDoGiro({ vendas: 18000, compras: 18700, percentual: 22 })).toBe(-4660);
  });
});
