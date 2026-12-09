import { describe, expect, it } from "vitest";
import type { PedidoDetalhe } from "@/modules/deu-sede/data/tipos";
import {
  cnpjValido,
  contemBusca,
  dataBR,
  descreverEmbalagem,
  descreverQuantidade,
  formatarCnpj,
  formatarTelefone,
  lerDecimal,
  moeda,
  moedaUnitaria,
  normalizarWhatsapp,
  somarDias,
} from "./formatos";
import { linkWhatsapp, listaPedido, mensagemPedido, numeroWhatsapp } from "./whatsapp";

describe("formatos", () => {
  it("lê números digitados em pt-BR", () => {
    expect(lerDecimal("39,90")).toBe(39.9);
    expect(lerDecimal("1.234,56")).toBe(1234.56);
    expect(lerDecimal("39.90")).toBe(39.9);
    expect(lerDecimal("R$ 5")).toBe(5);
    expect(lerDecimal("")).toBeNull();
    expect(lerDecimal("abc")).toBeNaN();
  });

  it("formata dinheiro e preço por unidade", () => {
    expect(moeda(1278).replace(/\s/g, " ")).toBe("R$ 1.278,00");
    expect(moedaUnitaria(3.325).replace(/\s/g, " ")).toBe("R$ 3,325");
    expect(moeda(null)).toBe("—");
  });

  it("valida CNPJ pelos dígitos verificadores", () => {
    expect(cnpjValido("11.222.333/0001-81")).toBe(true);
    expect(cnpjValido("11222333000182")).toBe(false);
    expect(cnpjValido("11111111111111")).toBe(false);
    expect(formatarCnpj("11222333000181")).toBe("11.222.333/0001-81");
  });

  it("normaliza WhatsApp e telefone", () => {
    expect(normalizarWhatsapp("(11) 99999-0000")).toBe("11999990000");
    expect(normalizarWhatsapp("123")).toBe("");
    expect(normalizarWhatsapp("")).toBeNull();
    expect(formatarTelefone("5511999990000")).toBe("(11) 99999-0000");
  });

  it("datas sem erro de fuso", () => {
    expect(dataBR("2026-11-07")).toBe("07/11/2026");
    expect(somarDias("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("descrição de embalagem e busca sem acento", () => {
    expect(descreverEmbalagem("fardo", 15)).toBe("Fardo c/ 15");
    expect(contemBusca("agua", "Água Mineral")).toBe(true);
  });
});

describe("quantidade em estoque", () => {
  it("embalagens + unidades, e negativo (vende sem estoque, 0085)", () => {
    expect(descreverQuantidade(108, 12, "pack")).toBe("9 packs c/ 12");
    expect(descreverQuantidade(26, 12, "pack")).toBe("2 packs c/ 12 + 2 un");
    expect(descreverQuantidade(5, 12, "pack")).toBe("5 un");
    expect(descreverQuantidade(-4892, 12, "pack")).toBe("−407 packs c/ 12 − 8 un");
    expect(descreverQuantidade(-12, 12, "pack")).toBe("−1 pack c/ 12");
    expect(descreverQuantidade(-3, 12, "pack")).toBe("−3 un");
    expect(descreverQuantidade(-3, 1, "unidade")).toBe("-3 un");
  });
});

describe("WhatsApp", () => {
  it("monta o número internacional", () => {
    expect(numeroWhatsapp("11999990000")).toBe("5511999990000");
    expect(numeroWhatsapp("5511999990000")).toBe("5511999990000");
    expect(numeroWhatsapp("123")).toBeNull();
  });

  it("mensagem traz número, itens, frete e total", () => {
    const pedido = {
      numero_formatado: "PED-00012",
      data_pedido: "2026-11-07",
      fornecedor_nome: "Fornecedor C",
      itens: [
        {
          produto_nome: "Brahma 269",
          quantidade_embalagens: 16,
          tipo_embalagem: "fardo",
          unidades_por_embalagem: 15,
          preco_embalagem: 48,
          desconto_valor: 0,
          subtotal: 768,
        },
      ],
      valor_bruto: 768,
      total_descontos: 0,
      frete: 50,
      valor_total: 818,
      condicao_pagamento: "Boleto 28 dias",
      previsao_entrega: null,
      observacoes: null,
      empresa: { nome: "DEU SEDE!" },
      fornecedor: null,
    } as unknown as PedidoDetalhe;
    const msg = mensagemPedido(pedido);
    expect(msg).toContain("PED-00012");
    expect(msg).toContain("16 × Fardo c/ 15");
    expect(msg.replace(/\s/g, " ")).toContain("*Total: R$ 818,00*");
    expect(msg).toContain("Boleto 28 dias");
    expect(linkWhatsapp("5511999990000", "Olá & tchau")).toBe("https://wa.me/5511999990000?text=Ol%C3%A1%20%26%20tchau");
  });

  it("produto sem preço vai como solicitação de orçamento", () => {
    const item = (nome: string, preco: number) => ({
      produto_nome: nome, quantidade_embalagens: 2, tipo_embalagem: "caixa", unidades_por_embalagem: 12,
      preco_embalagem: preco, desconto_valor: 0, subtotal: preco * 2,
    });
    const base = { numero_formatado: "PED-00020", data_pedido: "2026-11-17", fornecedor_nome: "AmBev", total_descontos: 0, frete: 0,
      condicao_pagamento: null, previsao_entrega: null, observacoes: null, empresa: { nome: "DEU SEDE!" }, fornecedor: null };
    const misto = mensagemPedido({ ...base, itens: [item("Stella 600", 213.9), item("Corona 330", 0)], valor_bruto: 427.8, valor_total: 427.8 } as unknown as PedidoDetalhe);
    expect(misto).toContain("*Pedido de compra PED-00020*");
    expect(misto).toContain("2 × Caixa c/ 12 — *solicito orçamento*");
    expect(misto.replace(/\s/g, " ")).toContain("*Total (itens com preço): R$ 427,80*");
    expect(misto).toContain("1 item está sem preço");
    const so = mensagemPedido({ ...base, itens: [item("Corona 330", 0)], valor_bruto: 0, valor_total: 0 } as unknown as PedidoDetalhe);
    expect(so).toContain("*Solicitação de orçamento PED-00020*");
    expect(so).not.toContain("Total");
    expect(so).toContain("Por favor, envie o orçamento.");
  });

  it("só a lista: quantidade e nome, com ou sem valor e embalagem", () => {
    const item = (nome: string, preco: number) => ({
      produto_nome: nome, quantidade_embalagens: 2, tipo_embalagem: "caixa", unidades_por_embalagem: 12,
      preco_embalagem: preco, desconto_valor: 0, subtotal: preco * 2,
    });
    const p = { itens: [item("Stella 600", 100), item("Corona 330", 0)], valor_total: 200 } as unknown as PedidoDetalhe;
    expect(listaPedido(p, { embalagem: false, valor: false, total: false })).toBe("2 — Stella 600\n2 — Corona 330");
    const com = listaPedido(p, { embalagem: true, valor: true, total: true }).replace(/\u00a0/g, " ");
    expect(com).toContain("2 × Caixa c/ 12 — Stella 600 (R$ 100,00 cada = R$ 200,00)");
    expect(com).toContain("Corona 330 (a orçar)");
    expect(com.replace(/\s/g, " ")).toContain("*Total: R$ 200,00*");
  });
});
