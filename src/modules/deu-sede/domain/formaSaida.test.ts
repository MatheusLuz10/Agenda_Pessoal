import { describe, expect, it } from "vitest";
import { descricaoComForma, lerFormaSaida } from "@/modules/deu-sede/domain/formaSaida";

describe("forma da saída do caixa", () => {
  it("grava e lê de volta (como o servidor monta a descrição)", () => {
    expect(descricaoComForma("pix", " gelo ")).toBe("(PIX) gelo");
    expect(lerFormaSaida("Compra de mercadoria: (PIX) gelo")).toEqual({ forma: "pix", texto: "Compra de mercadoria: gelo" });
    expect(lerFormaSaida(`Pagamento de serviço: ${descricaoComForma("dinheiro", "")}`)).toEqual({ forma: "dinheiro", texto: "Pagamento de serviço" });
  });
  it("saída antiga, sem forma", () => {
    expect(lerFormaSaida("Outra saída: troco")).toEqual({ forma: null, texto: "Outra saída: troco" });
  });
});
