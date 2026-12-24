import { describe, expect, it } from "vitest";
import { gruposDaTv, intercalar, nomeParaTv } from "./gruposTv";
import type { ProdutoSite } from "./site";

const p = (id: string, nome: string, categoria: string, mais: Partial<ProdutoSite> = {}) => ({ id, nome, categoria, preco: 5, preco_embalagem: null, tipo_embalagem: "unidade", unidades_por_embalagem: 1, disponivel: true, ...mais }) as ProdutoSite;

describe("slides de salgadinho e doce na TV", () => {
  it("limpa o nome da nota", () => {
    expect(nomeParaTv("Bat Lisa Refinada Frango 24x40g")).toEqual({ nome: "Refinada Frango", detalhe: "40g" });
    expect(nomeParaTv("Salg Milho Mikao Requeijao 10x90g")).toEqual({ nome: "Mikão Requeijão", detalhe: "90g" });
    expect(nomeParaTv("KitKat Angr Branco 24x41,5g 4cx")).toEqual({ nome: "KitKat Branco", detalhe: "41,5g" });
    expect(nomeParaTv("Serenata de Amor Wafer 1x825g 10cx")).toEqual({ nome: "Serenata de Amor Wafer", detalhe: "" });
    expect(nomeParaTv("Prestigio Chocolate 1x30x33g")).toEqual({ nome: "Prestígio Chocolate", detalhe: "33g" });
    expect(nomeParaTv("Goiabada Val 300g")).toEqual({ nome: "Goiabada Val", detalhe: "300g" });
  });
  it("separa por marca e tipo, sem bebida, sem estoque zerado e sem preço", () => {
    const g = gruposDaTv(
      [
        p("1", "Bat Ond Crony Natural 24x35g", "Salgadinhos"),
        p("2", "Salgadinho Sullper Presunto 41g", "Outros"),
        p("3", "Bongo Biscoito Recheado Choc 66x90g", "Mercadinho"),
        p("4", "Prestigio Chocolate 1x30x33g", "Balinhas/chiclete"),
        p("5", "Chiclete Poosh", "Balinhas/chiclete", { preco: 0.5 }),
        p("6", "Dose Ballena Chocolate/Caramelo", "Dose"),
        p("7", "Salg Milho Mikao Queijo 10x90g", "Salgadinhos", { disponivel: false }),
        p("8", "Goiabada Val 300g", "Mercadinho", { preco: null }),
        p("9", "Coca-Cola 2L", "Refrigerantes"),
      ],
      [{ produto_id: "5", quantidade: 3, preco: 1 }],
    );
    expect(g.map((x) => `${x.titulo}: ${x.itens.map((i) => i.id).join()}`)).toEqual(["Batatas: 1", "Bolachas: 3", "Doces: 4", "Chicletes, pirulitos e balinhas: 5", "Salgadinhos: 2"]);
    expect(g[3].itens[0].promocao).toEqual({ quantidade: 3, preco: 1 });
  });
  it("divide em mais de um slide quando passa de 6", () => {
    const g = gruposDaTv(Array.from({ length: 8 }, (_, i) => p(String(i), `Chiclete ${i}`, "Balinhas/chiclete")));
    expect(g.map((x) => x.itens.length)).toEqual([4, 4]);
  });
  it("espalha entre as cervejas sem perder nenhum", () => {
    expect(intercalar([1, 2, 3, 4], [90, 91])).toEqual([1, 2, 90, 3, 4, 91]);
    expect(intercalar([1], [90, 91])).toEqual([1, 90, 91]);
    expect(intercalar([], [90])).toEqual([90]);
  });
});
