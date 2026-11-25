import { describe, expect, it } from "vitest";
import { lerTaxas, padraoDaForma, pctDaForma, valorTaxa, type ConfigTaxas } from "@/modules/deu-sede/domain/taxaCartao";

describe("taxa da maquininha", () => {
  const c: ConfigTaxas = { debito: 1.99, credito: 3.5, padraoCredito: "cliente", padraoDebito: "loja" };
  it("só débito e crédito, e não no pagamento dividido", () => {
    expect(pctDaForma(c, "credito", false)).toBe(3.5);
    expect(pctDaForma(c, "debito", false)).toBe(1.99);
    expect(pctDaForma(c, "pix", false)).toBe(0);
    expect(pctDaForma(c, "dinheiro", false)).toBe(0);
    expect(pctDaForma(c, "credito", true)).toBe(0);
  });
  it("quem paga é separado: crédito cobra do cliente, débito a loja paga", () => {
    expect(padraoDaForma(c, "credito")).toBe("cliente");
    expect(padraoDaForma(c, "debito")).toBe("loja");
  });
  it("calcula em centavos", () => {
    expect(valorTaxa(100, 3.5)).toBe(3.5);
    expect(valorTaxa(39.68, 3.5)).toBe(1.39);
    expect(valorTaxa(50, 0)).toBe(0);
  });
  it("lê a configuração antiga (um padrão só) para os dois", () => {
    const guardado: Record<string, string> = { "deusede.pdv.taxas-maquininha": JSON.stringify({ debito: 2, credito: 3, padrao: "loja" }) };
    (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => guardado[k] ?? null, setItem: () => undefined };
    expect(lerTaxas()).toEqual({ debito: 2, credito: 3, padraoCredito: "loja", padraoDebito: "loja" });
  });
});
