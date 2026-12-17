import { describe, expect, it } from "vitest";
import { distanciaKm, lerConfigEntrega, mensagemPedidoWhatsapp, somarItem, taxaPorDistancia, totaisPedido, type DadosCheckout, type ItemPedidoSite } from "./entrega";

const brahma: ItemPedidoSite = { produto_id: "b", nome: "Brahma lata", embalagem: false, preco: 4, quantidade: 1 };
const caixa: ItemPedidoSite = { produto_id: "b", nome: "Brahma lata", embalagem: true, rotuloEmbalagem: "Caixa c/ 15", preco: 45, quantidade: 1 };
const dados: DadosCheckout = { nome: "Ana", telefone: "93999991234", tipo: "entrega", endereco: "Rua A, 10", referencia: "perto da praça", local: { lat: -3.7, lng: -53.73 }, km: 2.22, taxa: 5, forma: "dinheiro", troco: "100", observacao: "" };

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
    expect(r).toContain("retirar na loja");
    expect(r).not.toContain("Endereço");
  });
});
