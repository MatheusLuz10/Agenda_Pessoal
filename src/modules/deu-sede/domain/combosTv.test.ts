import { describe, expect, it } from "vitest";
import { comCombos, combosDaTv } from "./combosTv";
import type { ComboSite, ProdutoSite } from "./site";

const combo = (id: string, mais: Partial<ComboSite> = {}): ComboSite => ({
  id,
  nome: `Combo ${id}`,
  grupo: "Gin",
  linha: "Clássica",
  preco: 55,
  disponivel: true,
  itens: [
    { nome: "Gin Intencion 900ml", quantidade: 1, produto_id: "g" },
    { nome: "Gelo saborizado 200ml", quantidade: 3, produto_id: "x" },
  ],
  ...mais,
});

describe("combos na TV", () => {
  it("só combo com estoque e preço, com a foto de cada item", () => {
    const r = combosDaTv(
      [combo("a"), combo("b", { disponivel: false }), combo("c", { preco: null }), combo("d", { preco: "60.00" as unknown as number })],
      [{ id: "g", foto: "gin.webp" } as ProdutoSite],
    );
    expect(r.map((c) => c.id)).toEqual(["a", "d"]);
    expect(r[1].preco).toBe(60);
    expect(r[0].itens).toEqual([
      { nome: "Gin Intencion 900ml", qtd: "1", foto: "gin.webp" },
      { nome: "Gelo saborizado 200ml", qtd: "3", foto: null },
    ]);
  });

  it("três produtos, um combo, e assim vai", () => {
    expect(comCombos<number | string>([1, 2, 3, 4, 5, 6], ["A", "B"])).toEqual([1, 2, 3, "A", 4, 5, 6, "B"]);
  });

  it("combo a mais: os produtos recomeçam até todos os combos passarem", () => {
    expect(comCombos<number | string>([1, 2, 3, 4], ["A", "B", "C"])).toEqual([1, 2, 3, "A", 4, 1, 2, "B", 3, 4, 1, "C"]);
  });

  it("produto a mais: os combos recomeçam", () => {
    expect(comCombos<number | string>([1, 2, 3, 4, 5, 6, 7], ["A"])).toEqual([1, 2, 3, "A", 4, 5, 6, "A", 7, 1, 2, "A"]);
  });

  it("sem combo ou sem produto, passa o que tiver", () => {
    expect(comCombos<number | string>([1, 2], [])).toEqual([1, 2]);
    expect(comCombos<number | string>([], ["A"])).toEqual(["A"]);
  });
});
