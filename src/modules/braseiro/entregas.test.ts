import { describe, expect, it } from "vitest";
import { distanciaKm, linkRota, linkWhats, precoItem, totaisPedido } from "@/modules/braseiro/entregas";

const cfg = { taxa_entrega: 5, acrescimo_debito_pct: 2, acrescimo_credito_pct: 5 };

describe("entregas do Braseiro", () => {
  it("total: itens + taxa + acréscimo do cartão (igual ao banco)", () => {
    expect(totaisPedido(30, cfg, "dinheiro")).toEqual({ subtotal: 30, taxa: 5, pct: 0, acrescimo: 0, total: 35 });
    expect(totaisPedido(30, cfg, "credito").total).toBe(36.75);
    expect(totaisPedido(30, cfg, "debito").acrescimo).toBe(0.7);
  });
  it("preço pelo formato", () => {
    const i = { formatos: true, preco: 8, preco_simples: 14, preco_jantinha: 22, preco_coberto: 18 };
    expect(precoItem(i, "simples")).toBe(14);
    expect(precoItem(i, "coberto_verde")).toBe(18);
    expect(precoItem(i, null)).toBe(8);
    expect(precoItem({ ...i, preco_jantinha: null }, "jantinha")).toBeNull();
  });
  it("distância, rota e WhatsApp", () => {
    expect(distanciaKm({ lat: -3.4, lng: -53.7 }, { lat: -3.41, lng: -53.7 })).toBeCloseTo(1.11, 1);
    expect(distanciaKm({ lat: null, lng: null }, { lat: 1, lng: 1 })).toBeNull();
    expect(linkRota({ lat: 1, lng: 2 }, { lat: 3, lng: 4 })).toContain("origin=1,2&destination=3,4");
    expect(linkWhats("(93) 99999-1234")).toBe("https://wa.me/5593999991234");
  });
});
