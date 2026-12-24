import { describe, expect, it } from "vitest";
import {
  agruparCombosSite,
  agruparProdutosSite,
  bateBusca,
  cervejasDoSlide,
  eCerveja,
  combosDaBusca,
  economiaPromocao,
  escondidosSemEstoque,
  foraDoSite,
  infoProduto,
  itensComQuantidade,
  linkMapa,
  linkProcurarFoto,
  linkWhatsapp,
  numeroWhatsapp,
  promocoesDaBusca,
  textoItensCombo,
  type ComboSite,
  type InfoSite,
  type ProdutoSite,
  type PromocaoSite,
  type RespostaSite,
  rotuloCategoria,
} from "@/modules/deu-sede/domain/site";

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
  it("produto sem estoque some, e a categoria que fica vazia some também", () => {
    const falta = (nome: string, categoria: string): ProdutoSite => ({ ...p(nome, categoria), disponivel: false });
    const g = agruparProdutosSite([p("Skol Lata", "Cervejas"), falta("Heineken 250ml", "Cervejas"), falta("Império 600ml", "Cerveja Garrafão 600ml")]);
    expect(g.map((x) => [x.categoria, x.produtos.map((y) => y.nome).join(",")])).toEqual([["Cervejas", "Skol Lata"]]);
    expect(agruparProdutosSite([falta("Império 600ml", "Cerveja Garrafão 600ml")], "imperio")).toEqual([]);
  });
  it("dose não aparece no site do cliente", () => {
    expect(foraDoSite(p("Dose Campari", "Dose"))).toBe(true);
    expect(foraDoSite(p("Dose Campari", " Doses "))).toBe(true);
    expect(foraDoSite(p("Copão Dreher", "Copão"))).toBe(false);
    const g = agruparProdutosSite([p("Skol Lata", "Cervejas"), p("Dose Campari", "Dose")]);
    expect(g.map((x) => x.categoria)).toEqual(["Cervejas"]);
    expect(agruparProdutosSite([p("Dose Campari", "Dose")], "campari")).toEqual([]);
  });
  it("lista do ADM: o que o site esconde por falta de estoque, com o item que falta no combo", () => {
    const r: RespostaSite = {
      publicado: true,
      info: {} as InfoSite,
      produtos: [p("Skol Lata", "Cervejas"), { ...p("Heineken 250ml", "Cervejas"), id: "h", disponivel: false }],
      promocoes: [
        { id: "pr1", produto_id: "cor", nome: "Coronita", quantidade: 6, preco: 45, preco_normal: 54, disponivel: false },
        { id: "pr2", produto_id: "sk", nome: "Skol", quantidade: 12, preco: 40, preco_normal: 48, disponivel: true },
      ],
      combos: [
        { id: "c1", nome: "Combo Gin", grupo: "Gin", linha: null, preco: 80, itens: [], disponivel: false },
        { id: "c2", nome: "Combo Vodka", grupo: "Vodka", linha: null, preco: 60, itens: [], disponivel: true },
      ],
    };
    const combosApp = [{ id: "c1", itens: [{ produto_id: "gin", nome: "Gin Rocks", quantidade: 1 }, { produto_id: "rb", nome: "Red Bull", quantidade: 2 }] }];
    const saldo = new Map([["gin", 3], ["rb", 1], ["cor", 2]]);
    expect(escondidosSemEstoque(r, combosApp, saldo).map((x) => [x.tipo, x.nome, x.motivo])).toEqual([
      ["produto", "Heineken 250ml", "sem estoque · Cervejas"],
      ["promocao", "Coronita (6 por R$\u00a045,00)", "precisa de 6, tem 2"],
      ["combo", "Combo Gin", "falta: Red Bull"],
    ]);
    expect(escondidosSemEstoque({ publicado: false })).toEqual([]);
  });
  it("informações do produto sem repetir o nome", () => {
    expect(infoProduto({ nome: "Cerveja Lata", marca: "Skol", volume: 350, unidade_medida: "ml" }, "Caixa c/ 12")).toBe("Skol · 350 ml · Caixa c/ 12");
    expect(infoProduto({ nome: "Skol Lata 350 ml", marca: "Skol", volume: 350, unidade_medida: "ml" })).toBe("");
    expect(infoProduto({ nome: "Água", marca: null, volume: 1.5, unidade_medida: "l" })).toBe("1,5 L");
    expect(linkProcurarFoto({ nome: "Cerveja Lata", marca: "Skol" })).toContain("q=Cerveja%20Lata%20Skol");
  });
});

describe("cupons e promoções no site (0089)", () => {
  it("economia da promoção só quando sai mais barato", () => {
    expect(economiaPromocao({ preco: 48, preco_normal: 54 })).toBe(6);
    expect(economiaPromocao({ preco: 1, preco_normal: 1 })).toBeNull();
    expect(economiaPromocao({ preco: null, preco_normal: 54 })).toBeNull();
  });

  it("itens do combo em uma linha e combos por grupo", () => {
    expect(textoItensCombo([{ nome: "Eternity 900ml", quantidade: 1 }, { nome: "Gelo 200ml", quantidade: 3 }])).toBe("1 Eternity 900ml + 3 Gelo 200ml");
    const c = (id: string, grupo: string | null): ComboSite => ({ id, nome: id, grupo, linha: null, preco: 10, itens: [], disponivel: true });
    expect(agruparCombosSite([c("a", "Whisky"), c("b", "Vodka"), c("c", "Whisky"), c("d", null)]).map((g) => [g.grupo, g.combos.map((x) => x.id).join("")])).toEqual([
      ["Whisky", "ac"],
      ["Vodka", "b"],
      ["Outros", "d"],
    ]);
  });
});

describe("rotuloCategoria", () => {
  it("põe a primeira letra maiúscula sem mexer no resto", () => {
    expect(rotuloCategoria("gelo")).toBe("Gelo");
    expect(rotuloCategoria("Águas")).toBe("Águas");
    expect(rotuloCategoria("Cerveja Garrafão 600ml")).toBe("Cerveja Garrafão 600ml");
  });
  it("busca acha combos pelo nome e pelos itens (pedido de 20/12)", () => {
    const combo = (nome: string, grupo: string, itens: string[], disponivel = true): ComboSite => ({
      id: nome, nome, grupo, linha: null, preco: 50, itens: itens.map((n) => ({ nome: n, quantidade: 1 })), disponivel,
    });
    const combos = [
      combo("Eternity + 2 Monster", "Bebida Mista", ["Bebida Mista Eternity 900ml", "Monster Energy 473ml"]),
      combo("Combo Dreher", "Conhaque", ["Conhaque Dreher 900ml", "Baly Morango e Pêssego 2L", "Gelo saborizado"]),
      combo("Red Label + 3 Red Bull", "Whisky", ["Whisky Red Label 1L", "Red Bull 250ml"]),
      combo("Absolut + 2 Monster", "Vodka", ["Vodka Absolut 1L", "Monster Energy 473ml"], false),
    ];
    expect(combosDaBusca(combos, "monster").map((c) => c.nome)).toEqual(["Eternity + 2 Monster"]);
    expect(combosDaBusca(combos, "BALY pessego").map((c) => c.nome)).toEqual(["Combo Dreher"]);
    expect(combosDaBusca(combos, "whisky").map((c) => c.nome)).toEqual(["Red Label + 3 Red Bull"]);
    expect(combosDaBusca(combos, "")).toEqual([]);
    expect(combosDaBusca(combos, "skol")).toEqual([]);
    expect(bateBusca("Água  Mineral", "  agua   mineral ")).toBe(true);
  });
  it("busca acha promoções pelo nome do produto", () => {
    const promo = (nome: string, disponivel = true): PromocaoSite => ({ id: nome, produto_id: nome, nome, quantidade: 6, preco: 48, preco_normal: 54, disponivel });
    const promos = [promo("Stella Artois Long Neck 330ml"), promo("Heineken 250ml", false)];
    expect(promocoesDaBusca(promos, "stella").map((p) => p.nome)).toEqual(["Stella Artois Long Neck 330ml"]);
    expect(promocoesDaBusca(promos, "heineken")).toEqual([]);
    expect(promocoesDaBusca(promos, " ")).toEqual([]);
  });
  it("combo mostra a quantidade de cada produto", () => {
    const itens = [{ nome: "Eternity 900ml", quantidade: 1 }, { nome: "Monster 473ml", quantidade: "2" as unknown as number }];
    expect(itensComQuantidade(itens)).toEqual([{ qtd: "1", nome: "Eternity 900ml" }, { qtd: "2", nome: "Monster 473ml" }]);
    expect(textoItensCombo(itens)).toBe("1 Eternity 900ml + 2 Monster 473ml");
  });
});

describe("cervejasDoSlide (slide do site, 24/12)", () => {
  const base = { preco_embalagem: null, tipo_embalagem: "caixa", unidades_por_embalagem: 12, disponivel: true };
  const ps = [
    { ...base, id: "1", nome: "Cerveja Skol Lata 269ml", categoria: "Cervejas", preco: 4 },
    { ...base, id: "2", nome: "Skol Beats GT Lata 269ml", categoria: "Cervejas", preco: 7 },
    { ...base, id: "3", nome: "Cerveja Império Pilsen 600ml", categoria: "Cerveja Garrafão 600ml", preco: 12 },
    { ...base, id: "4", nome: "Coca-Cola 2L", categoria: "Refrigerantes", preco: 12 },
    { ...base, id: "5", nome: "Cerveja Heineken 250ml", categoria: "Cervejas", preco: 8, disponivel: false },
    { ...base, id: "6", nome: "Cerveja Spaten", categoria: "Cervejas", preco: null },
    { ...base, id: "7", nome: "Cerveja Original", categoria: "Cervejas", preco: null, preco_embalagem: 58 },
  ] as ProdutoSite[];
  it("só cervejas com estoque e com preço, na ordem do banco", () => {
    expect(cervejasDoSlide(ps).map((p) => p.id)).toEqual(["1", "2", "3", "7"]);
  });
  it("reconhece cerveja pela categoria ou pelo nome", () => {
    expect(eCerveja({ nome: "Skol Beats", categoria: "Cervejas" })).toBe(true);
    expect(eCerveja({ nome: "Cerveja Brahma 600ml", categoria: "Outros" })).toBe(true);
    expect(eCerveja({ nome: "Coca-Cola", categoria: "Refrigerantes" })).toBe(false);
  });
});
