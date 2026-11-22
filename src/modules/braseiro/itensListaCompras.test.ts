import { describe, expect, it } from "vitest";
import { LISTA_COMPRAS, textoPedido } from "@/modules/braseiro/itensListaCompras";

describe("lista de compras do Braseiro", () => {
  it("tem os 8 grupos e 51 itens, sem id repetido", () => {
    const ids = LISTA_COMPRAS.flatMap((g) => g.itens.map((i) => i.id));
    expect(LISTA_COMPRAS).toHaveLength(8);
    expect(ids).toHaveLength(51);
    expect(new Set(ids).size).toBe(51);
  });
  it("pedido só com os selecionados: quantidade e produto", () => {
    expect(textoPedido(new Set(["carnes-1", "vinagrete-1"]))).toBe("*Pedido — Braseiro*\n\n• 5 kg — Acém ou miolo da panela\n• 2 kg — Tomate");
  });
});
