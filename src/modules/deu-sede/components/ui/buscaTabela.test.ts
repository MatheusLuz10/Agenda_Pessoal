import { describe, expect, it } from "vitest";
import { linhaBate } from "@/modules/deu-sede/components/ui/buscaTabela";

describe("pesquisa nas tabelas", () => {
  it("sem pesquisa, toda linha aparece", () => {
    expect(linhaBate("Cerveja Heineken 250ml", "")).toBe(true);
    expect(linhaBate("Cerveja Heineken 250ml", "   ")).toBe(true);
  });

  it("todas as palavras, sem acento e sem maiúscula, em qualquer ordem", () => {
    expect(linhaBate("Refrigerante Guaraná Paraense 2L", "guarana 2l")).toBe(true);
    expect(linhaBate("Refrigerante Guaraná Paraense 2L", "2L GUARANÁ")).toBe(true);
    expect(linhaBate("Refrigerante Guaraná Paraense 2L", "guarana lata")).toBe(false);
    expect(linhaBate("Energético Red Bull", "energetico")).toBe(true);
  });

  it("linha vazia só aparece sem pesquisa", () => {
    expect(linhaBate(null, "x")).toBe(false);
    expect(linhaBate(undefined, "")).toBe(true);
  });
});
