import { describe, expect, it } from "vitest";
import { LISTA_COMPRAS, textoDaLista } from "@/modules/braseiro/itensListaCompras";

describe("lista de compras do Braseiro", () => {
  it("tem os 8 grupos e 51 itens, sem id repetido", () => {
    const ids = LISTA_COMPRAS.flatMap((g) => g.itens.map((i) => i.id));
    expect(LISTA_COMPRAS).toHaveLength(8);
    expect(ids).toHaveLength(51);
    expect(new Set(ids).size).toBe(51);
  });
  it("texto do que falta deixa de fora o que foi marcado", () => {
    const t = textoDaLista(new Set(["carnes-1", "vinagrete-1"]), true);
    expect(t).not.toContain("Acém");
    expect(t).not.toContain("6. Vinagrete");
    expect(t).toContain("[ ] Gordura da ponta do peito — 1 kg");
  });
});
