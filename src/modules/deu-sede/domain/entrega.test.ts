import { describe, expect, it } from "vitest";
import { chaveItem, distanciaKm, rotuloItemSite, faltaNoPedido, lerConfigEntrega, mensagemPedidoWhatsapp, somarItem, taxaPorDistancia, totaisPedido, type DadosCheckout, type ItemPedidoSite } from "./entrega";

const brahma: ItemPedidoSite = { produto_id: "b", nome: "Brahma lata", embalagem: false, preco: 4, quantidade: 1 };
const caixa: ItemPedidoSite = { produto_id: "b", nome: "Brahma lata", embalagem: true, rotuloEmbalagem: "Caixa c/ 15", preco: 45, quantidade: 1 };
const dados: DadosCheckout = { nome: "Ana", telefone: "93999991234", tipo: "entrega", endereco: "Rua A, 10", bairro: "Centro", referencia: "perto da praça", local: { lat: -3.7, lng: -53.73 }, km: 2.22, taxa: 5, forma: "dinheiro", troco: "100", observacao: "" };

describe("entrega pelo site", () => {
  it("mede a distância em linha reta igual ao banco", () => {
    expect(distanciaKm({ lat: -3.68, lng: -53.73 }, { lat: -3.7, lng: -53.73 })).toBe(2.22);
  });

  it("cobra pela primeira faixa que cobre a distância", () => {
    const f = [{ ate_km: 5, taxa: 8 }, { ate_km: 3, taxa: 5 }];
    expect(taxaPorDistancia(f, 2)).toBe(5);
    expect(taxaPorDistancia(f, 3)).toBe(5);
    expect(taxaPorDistancia(f, 4.5)).toBe(8);
    expect(taxaPorDistancia(f, 7)).toBeNull();
  });

  it("arruma a configuração que vem do banco", () => {
    const c = lerConfigEntrega({ ativo: true, pedido_app: true, loja: { lat: "-3.68", lng: "-53.73" }, faixas: [{ ate_km: "5", taxa: "8" }, { ate_km: 3, taxa: 5 }] });
    expect(c.faixas.map((x) => x.ate_km)).toEqual([3, 5]);
    expect(c.loja).toEqual({ lat: -3.68, lng: -53.73 });
    expect(c.pedido_whatsapp).toBe(true);
  });

  it("carrinho separa unidade de caixa e some com quantidade zero", () => {
    let c = somarItem([], brahma, 2);
    c = somarItem(c, caixa, 1);
    c = somarItem(c, brahma, 1);
    expect(c).toHaveLength(2);
    expect(c[0].quantidade).toBe(3);
    expect(totaisPedido(c, 5)).toEqual({ qtd: 4, semPreco: false, subtotal: 57, total: 62 });
    c = somarItem(c, brahma, -3);
    expect(c).toHaveLength(1);
  });

  it("monta a mensagem do WhatsApp com entrega, localização e troco", () => {
    const m = mensagemPedidoWhatsapp([{ ...brahma, quantidade: 2 }, caixa], dados);
    expect(m).toContain("2x Brahma lata");
    expect(m).toContain("(Caixa c/ 15)");
    expect(m).toContain("Entrega (2,2 km)");
    expect(m).toContain("https://www.google.com/maps?q=-3.700000,-53.730000");
    expect(m).toContain("troco para R$ 100");
    expect(m).toMatch(/Total: R\$\s?58,00/);
  });

  it("sem localização a taxa fica a combinar; retirada não fala de entrega", () => {
    expect(mensagemPedidoWhatsapp([brahma], { ...dados, local: null, km: null, taxa: null })).toContain("taxa a combinar");
    const r = mensagemPedidoWhatsapp([brahma], { ...dados, tipo: "retirada" });
    expect(r).toMatch(/retirar na loja/i);
    expect(r).not.toContain("Endereço");
  });

  it("mensagem traz número do pedido, nome, WhatsApp e endereço com bairro", () => {
    const m = mensagemPedidoWhatsapp([brahma], dados, 12);
    expect(m).toContain("PEDIDO Nº 12");
    expect(m).toContain("Nome: Ana");
    expect(m).toContain("WhatsApp: (93) 99999-1234");
    expect(m).toContain("Endereço: Rua A, 10 — Centro");
    expect(m).toContain("Referência: perto da praça");
  });

  it("só deixa mandar com os dados completos", () => {
    expect(faltaNoPedido(dados, 1, false)).toBeNull();
    expect(faltaNoPedido({ ...dados, nome: "" }, 1, false)).toMatch(/nome/);
    expect(faltaNoPedido({ ...dados, telefone: "99999" }, 1, false)).toMatch(/DDD/);
    expect(faltaNoPedido({ ...dados, endereco: "Rua das Flores" }, 1, false)).toMatch(/número/);
    expect(faltaNoPedido({ ...dados, endereco: "Rua das Flores, s/n" }, 1, false)).toBeNull();
    expect(faltaNoPedido({ ...dados, bairro: "" }, 1, false)).toMatch(/bairro/);
    expect(faltaNoPedido({ ...dados, referencia: "" }, 1, false)).toMatch(/referência/);
    expect(faltaNoPedido(dados, 1, true)).toMatch(/fora da nossa área/);
    expect(faltaNoPedido({ ...dados, tipo: "retirada", endereco: "", bairro: "", referencia: "" }, 1, false)).toBeNull();
    expect(faltaNoPedido(dados, 0, false)).toMatch(/vazio/);
  });

  it("0094: combo e promoção entram no carrinho sem misturar com o produto", () => {
    const combo: ItemPedidoSite = { produto_id: "b", tipo: "combo", nome: "Combo Gin + Baly", embalagem: false, preco: 60, quantidade: 1 };
    const promo: ItemPedidoSite = { produto_id: "p6", tipo: "promocao", nome: "6 Stella por R$ 48,00", embalagem: false, preco: 48, quantidade: 1 };
    let c = somarItem([], brahma, 2);
    c = somarItem(c, combo, 1);
    c = somarItem(c, combo, 1);
    c = somarItem(c, promo, 1);
    expect(c).toHaveLength(3);
    expect(chaveItem(combo)).not.toBe(chaveItem(brahma));
    expect(chaveItem(brahma)).toBe("b|u");
    expect(totaisPedido(c, 0).subtotal).toBe(4 * 2 + 60 * 2 + 48);
    expect(rotuloItemSite(combo)).toBe("Combo");
    expect(rotuloItemSite(promo)).toBe("Promoção");
    expect(rotuloItemSite(caixa)).toBe("Caixa c/ 15");
    const m = mensagemPedidoWhatsapp(c, { ...dados, tipo: "retirada" });
    expect(m).toContain("2x Combo Gin + Baly");
    expect(m).toContain("1x 6 Stella por R$ 48,00");
    c = somarItem(c, combo, -2);
    expect(c.some((i) => i.tipo === "combo")).toBe(false);
  });
  it("cerveja 600ml vai marcada como consumo no local (pedido de 20/12)", () => {
    const garrafa: ItemPedidoSite = { produto_id: "g6", nome: "Cerveja Império Pilsen 600ml", embalagem: false, preco: 12, quantidade: 2, consumoNoLocal: true };
    const m = mensagemPedidoWhatsapp([garrafa], { ...dados, tipo: "retirada" });
    expect(m).toContain("2x Cerveja Império Pilsen 600ml (consumo no local)");
    expect(m).toContain("NA LOJA: CERVEJA 600ML É CONSUMO NO LOCAL");
    expect(m).not.toContain("VOU RETIRAR NA LOJA");
  });
});
