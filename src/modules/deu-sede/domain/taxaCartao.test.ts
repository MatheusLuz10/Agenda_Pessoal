import { describe, expect, it } from "vitest";
import { pctDaForma, valorTaxa } from "@/modules/deu-sede/domain/taxaCartao";

describe("taxa da maquininha", () => {
  const c = { debito: 1.99, credito: 3.5, padrao: "cliente" as const };
  it("só débito e crédito, e não no pagamento dividido", () => {
    expect(pctDaForma(c, "credito", false)).toBe(3.5);
    expect(pctDaForma(c, "debito", false)).toBe(1.99);
    expect(pctDaForma(c, "pix", false)).toBe(0);
    expect(pctDaForma(c, "dinheiro", false)).toBe(0);
    expect(pctDaForma(c, "credito", true)).toBe(0);
  });
  it("calcula em centavos", () => {
    expect(valorTaxa(100, 3.5)).toBe(3.5);
    expect(valorTaxa(39.68, 3.5)).toBe(1.39);
    expect(valorTaxa(50, 0)).toBe(0);
  });
});
