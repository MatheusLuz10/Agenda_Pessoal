// DESCONTO NA COMANDA (0131)
import { describe, expect, it } from "vitest";
import { descontoComandaParaVenda, rotuloDescontoComanda, valorDescontoComanda } from "@/modules/deu-sede/domain/comandas";

describe("desconto na comanda", () => {
  it("sem desconto: zero e nada vai para a venda", () => {
    expect(valorDescontoComanda({ desconto: null, desconto_tipo: null, total: 50 })).toBe(0);
    expect(descontoComandaParaVenda({ desconto: null, desconto_tipo: null })).toBeNull();
  });
  it("em R$ e em %, sobre o total dos itens", () => {
    expect(valorDescontoComanda({ desconto: 5, desconto_tipo: "valor", total: 50 })).toBe(5);
    expect(valorDescontoComanda({ desconto: 10, desconto_tipo: "porcentagem", total: 47.5 })).toBe(4.75);
  });
  it("não passa do que sobra depois das promoções", () => {
    expect(valorDescontoComanda({ desconto: 30, desconto_tipo: "valor", total: 20 })).toBe(20);
    expect(valorDescontoComanda({ desconto: 10, desconto_tipo: "valor", total: 20 }, 15)).toBe(5);
  });
  it("vai para a venda do PDV no formato do campo de desconto", () => {
    expect(descontoComandaParaVenda({ desconto: 5, desconto_tipo: "valor" })).toEqual({ desconto: "5,00", descontoTipo: "valor" });
    expect(descontoComandaParaVenda({ desconto: 7.5, desconto_tipo: "porcentagem" })).toEqual({ desconto: "7,5", descontoTipo: "porcentagem" });
    expect(rotuloDescontoComanda({ desconto: 7.5, desconto_tipo: "porcentagem" })).toBe("7,5%");
    expect(rotuloDescontoComanda({ desconto: 5, desconto_tipo: "valor" })).toBe("R$ 5,00");
  });
});
