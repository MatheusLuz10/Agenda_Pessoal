import { describe, expect, it } from "vitest";
import { soConsumoNoLocal, temConsumoNoLocal } from "@/modules/deu-sede/domain/consumoNoLocal";

describe("cerveja 600ml só para consumo no local", () => {
  it("acha as cervejas 600ml pelo nome, categoria ou volume", () => {
    expect(soConsumoNoLocal({ nome: "Cerveja Brahma 600ml", categoria: "Outros" })).toBe(true);
    expect(soConsumoNoLocal({ nome: "Cerveja Império Pilsen 600ml", categoria: "Cerveja Garrafão 600ml" })).toBe(true);
    expect(soConsumoNoLocal({ nome: "Cerveja Skoll 600 ML", categoria: "Outros" })).toBe(true);
    expect(soConsumoNoLocal({ nome: "Original garrafa", categoria: "Cervejas", volume: "600.000", unidade_medida: "ml" })).toBe(true);
    expect(soConsumoNoLocal({ nome: "Heineken", categoria: "Cervejas", volume: 0.6, unidade_medida: "L" })).toBe(true);
  });
  it("deixa de fora o que não é cerveja 600ml", () => {
    expect(soConsumoNoLocal({ nome: "Chopp de Vinho Stempel TT Red 600ml", categoria: "Outros", volume: 600, unidade_medida: "ml" })).toBe(false);
    expect(soConsumoNoLocal({ nome: "Refrigerante Coca-Cola 600ml", categoria: "Refrigerantes" })).toBe(false);
    expect(soConsumoNoLocal({ nome: "Cerveja Brahma Lata 350ml", categoria: "Cervejas", volume: 350, unidade_medida: "ml" })).toBe(false);
    expect(soConsumoNoLocal({ nome: "Cerveja Skol Litrão 1L", categoria: "Cervejas", volume: 1, unidade_medida: "l" })).toBe(false);
    expect(soConsumoNoLocal({ nome: "Cerveja Stella 6000ml", categoria: "Cervejas" })).toBe(false);
  });
  it("carrinho com 600ml não tem entrega", () => {
    expect(temConsumoNoLocal([{ consumoNoLocal: false }, {}])).toBe(false);
    expect(temConsumoNoLocal([{}, { consumoNoLocal: true }])).toBe(true);
  });
});
