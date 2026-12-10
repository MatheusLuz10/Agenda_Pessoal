import { describe, expect, it } from "vitest";
import { agruparProdutosSite, infoProduto, linkMapa, linkProcurarFoto, linkWhatsapp, numeroWhatsapp, type ProdutoSite } from "@/modules/deu-sede/domain/site";

const p = (nome: string, categoria: string): ProdutoSite => ({ id: nome, nome, categoria, preco: null, preco_embalagem: null, tipo_embalagem: "caixa", unidades_por_embalagem: 1, disponivel: true });

describe("site para os clientes", () => {
  it("WhatsApp com 55 e mensagem", () => {
    expect(numeroWhatsapp("(11) 99999-0000")).toBe("5511999990000");
    expect(numeroWhatsapp("5511999990000")).toBe("5511999990000");
    expect(linkWhatsapp("11999990000", "Olá! Valor de: Água")).toBe("https://wa.me/5511999990000?text=Ol%C3%A1!%20Valor%20de%3A%20%C3%81gua");
    expect(linkWhatsapp("", "x")).toBe("");
  });
  it("mapa: link cadastrado ou busca do endereço", () => {
    expect(linkMapa({ mapa_link: "https://maps.app.goo.gl/x", endereco: "Rua A" })).toBe("https://maps.app.goo.gl/x");
    expect(linkMapa({ mapa_link: "javascript:x", endereco: "Rua A, 10" })).toContain("query=Rua%20A%2C%2010");
    expect(linkMapa({ mapa_link: "", endereco: "" })).toBe("");
  });
  it("agrupa por categoria e busca sem acento", () => {
    const g = agruparProdutosSite([p("Água Mineral", "Águas"), p("Cerveja Lata", "Cervejas"), p("Água com gás", "Águas")]);
    expect(g.map((x) => [x.categoria, x.produtos.length])).toEqual([["Águas", 2], ["Cervejas", 1]]);
    expect(agruparProdutosSite([p("Água Mineral", "Águas"), p("Cerveja Lata", "Cervejas")], "agua")[0].produtos[0].nome).toBe("Água Mineral");
  });
  it("informações do produto sem repetir o nome", () => {
    expect(infoProduto({ nome: "Cerveja Lata", marca: "Skol", volume: 350, unidade_medida: "ml" }, "Caixa c/ 12")).toBe("Skol · 350 ml · Caixa c/ 12");
    expect(infoProduto({ nome: "Skol Lata 350 ml", marca: "Skol", volume: 350, unidade_medida: "ml" })).toBe("");
    expect(infoProduto({ nome: "Água", marca: null, volume: 1.5, unidade_medida: "l" })).toBe("1,5 L");
    expect(linkProcurarFoto({ nome: "Cerveja Lata", marca: "Skol" })).toContain("q=Cerveja%20Lata%20Skol");
  });
});
