import { describe, expect, it } from "vitest";
import { descricaoComForma, lerFormaSaida, resumirSaidas } from "@/modules/deu-sede/domain/formaSaida";

describe("forma da saída do caixa", () => {
  it("grava e lê de volta (como o servidor monta a descrição)", () => {
    expect(descricaoComForma("pix", " gelo ")).toBe("(Pix) gelo");
    expect(lerFormaSaida("Compra de mercadoria: (Pix) gelo")).toEqual({ forma: "pix", texto: "Compra de mercadoria: gelo" });
    expect(lerFormaSaida(`Pagamento de serviço: ${descricaoComForma("dinheiro", "")}`)).toEqual({ forma: "dinheiro", texto: "Pagamento de serviço" });
  });
  it("saída antiga, sem forma", () => {
    expect(lerFormaSaida("Outra saída: troco")).toEqual({ forma: null, texto: "Outra saída: troco" });
  });
  it("soma das retiradas por forma, sem as desfeitas", () => {
    const s = (id: number, valor: number, descricao: string, estornada = false) => ({ id, created_at: "", valor, descricao, quem: null, estornada });
    expect(resumirSaidas([s(1, 35, "Compra de mercadoria: (Pix) gelo"), s(2, 12.5, "Outra saída: (Dinheiro) pão"), s(3, 100, "Pagamento de serviço: (Dinheiro)", true), s(4, 5, "Outra saída: antiga")])).toEqual({
      dinheiro: 12.5, pix: 35, semForma: 5, total: 52.5, quantidade: 3,
    });
  });
});
