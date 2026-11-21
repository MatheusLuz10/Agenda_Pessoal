import { describe, expect, it } from "vitest";
import { instrucaoParaIA, lerCombos } from "@/modules/deu-sede/domain/colarCombos";

const ps = [
  { id: "w", nome: "Whisky Red Label 1L" },
  { id: "m", nome: "Energético Monster 473ml" },
  { id: "g", nome: "Gelo" },
  { id: "v", nome: "Vodka Smirnoff 998ml" },
  { id: "b", nome: "Energético Baly 2L" },
];

describe("colar lista de combos", () => {
  it("lê preço, %, tipo, linha e produtos", () => {
    const r = lerCombos(
      `Nome do combo | Tipo | Linha | Preço | % do lucro | Produtos
Combo Whisky Red Label + 2 Monster | Whisky | Especial | R$ 135,00 |  | 1x Whisky Red Label 1L + 2x Energético Monster 473ml + 3x Gelo

# comentário
- Combo Vodka | Vodka | Especial |  | 50% | 1 x Vodka Smirnoff 998ml + 1x Baly 2L + 3 Gelo
Combo ruim | Whisky | Especial
Combo sem preço | Gin | Clássica |  |  | 1x Gelo`,
      ps,
    );
    expect(r).toHaveLength(4);
    expect(r[0]).toMatchObject({ nome: "Combo Whisky Red Label + 2 Monster", grupo: "Whisky", linhaCombo: "Especial", preco: 135, pct: null, erro: null });
    expect(r[0].itens.map((i) => [i.produto_id, i.quantidade])).toEqual([["w", 1], ["m", 2], ["g", 3]]);
    expect(r[1]).toMatchObject({ nome: "Combo Vodka", preco: null, pct: 50, erro: null });
    expect(r[1].itens.map((i) => [i.produto_id, i.quantidade])).toEqual([["v", 1], ["b", 1], ["g", 3]]);
    expect(r[2].erro).toMatch(/Faltam campos/);
    expect(r[3].erro).toMatch(/preço ou o %/);
  });
  it("produto que não existe fica para escolher", () => {
    const r = lerCombos("Combo X | Gin | Premium | 150 |  | 1x Gin Tanqueray 750ml + 3x Gelo", ps);
    expect(r[0].itens.map((i) => i.produto_id)).toEqual([null, "g"]);
  });
  it("instrução leva a lista de produtos com preço", () => {
    const t = instrucaoParaIA([{ nome: "Gelo", venda: 5, custo: 2 }]);
    expect(t).toContain("- Gelo | venda R$ 5,00 | custo R$ 2,00");
    expect(t).toContain("Nome do combo | Tipo | Linha | Preço | % do lucro | Produtos");
  });
});
