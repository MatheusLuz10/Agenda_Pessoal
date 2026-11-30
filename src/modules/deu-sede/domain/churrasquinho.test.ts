import { describe, expect, it } from "vitest";
import { lerChurrasquinho, nomeChurrasquinho } from "@/modules/deu-sede/domain/churrasquinho";

describe("churrasquinho", () => {
  it("nome do item na venda vai e volta (igual o banco lê)", () => {
    expect(nomeChurrasquinho(" Carne ", "Simples")).toBe("Churrasquinho · Carne · Simples");
    expect(lerChurrasquinho("Churrasquinho · Frango · Completo")).toEqual({ sabor: "Frango", tipo: "Completo" });
    expect(lerChurrasquinho("Espetinho simples")).toBeNull();
  });
});
