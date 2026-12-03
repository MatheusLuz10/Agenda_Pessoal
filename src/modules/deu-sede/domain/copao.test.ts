import { describe, expect, it } from "vitest";
import { COPAO_PADRAO, lerCopao, lerTiposCopao, nomeCopao, relatorioCopao } from "@/modules/deu-sede/domain/copao";

describe("copão", () => {
  it("nome vai e volta; antigos sem ml", () => {
    expect(nomeCopao({ nome: "Gin", ml: 100 })).toBe("Copão · Gin · 100 ml");
    expect(lerCopao("Copão · Dreher · 120 ml")).toEqual({ tipo: "Dreher", ml: 120 });
    expect(lerCopao("copão dreher 500ml")).toEqual({ tipo: "Dreher", ml: null });
    expect(lerCopao("Cerveja")).toBeNull();
  });
  it("tipos guardados ou os iniciais", () => {
    expect(lerTiposCopao(null)).toBe(COPAO_PADRAO);
    expect(lerTiposCopao({ tipos: [{ id: "v", nome: "Vodka", preco: "12", bebida: "Vodka", ml: 80, garrafa_ml: 1000 }] })[0]).toMatchObject({ nome: "Vodka", preco: 12, ml: 80 });
  });
  it("relatório: ml e garrafas por tipo", () => {
    const r = relatorioCopao(
      [
        { produto_nome: "Copão · Gin · 100 ml", quantidade_unidades: 12, subtotal: 120 },
        { produto_nome: "Copão · Gin · 100 ml", quantidade_unidades: 3, subtotal: 30 },
        { produto_nome: "copão de gin 500ml", quantidade_unidades: 1, subtotal: 10 },
        { produto_nome: "Cerveja", quantidade_unidades: 5, subtotal: 25 },
      ],
      COPAO_PADRAO,
    );
    expect(r).toEqual([{ tipo: "Gin", bebida: "Gin", copoes: 16, ml: 1500, garrafas: 1.5, semMl: 1, valor: 160 }]);
  });
});
