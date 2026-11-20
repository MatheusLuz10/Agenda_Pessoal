import { describe, expect, it } from "vitest";
import { acharProduto, CATALOGO_COMBOS } from "@/modules/deu-sede/domain/catalogoCombos";
import { descontoAutomatico, descreverRegra, type RegraDesconto } from "@/modules/deu-sede/domain/pdv";

const regra = (r: Partial<RegraDesconto>): RegraDesconto => ({ id: "x", nome: "", condicao: "valor", minimo: 100, desconto: 10, desconto_tipo: "valor", ativo: true, ...r });

describe("desconto automático", () => {
  it("só vale acima do mínimo e escolhe o maior", () => {
    const regras = [regra({ id: "a" }), regra({ id: "b", minimo: 200, desconto: 10, desconto_tipo: "porcentagem" }), regra({ id: "c", condicao: "quantidade", minimo: 6, desconto: 5 })];
    expect(descontoAutomatico(regras, 99.99, 1)).toBeNull();
    expect(descontoAutomatico(regras, 100, 1)).toEqual({ regra: regras[0], valor: 10 });
    expect(descontoAutomatico(regras, 250, 1)?.valor).toBe(25);
    expect(descontoAutomatico(regras, 50, 6)?.regra.id).toBe("c");
    expect(descontoAutomatico([regra({ ativo: false })], 500, 1)).toBeNull();
  });
  it("descreve a regra", () => {
    expect(descreverRegra(regra({}))).toBe("Compra a partir de R$ 100,00: R$ 10,00 de desconto");
    expect(descreverRegra(regra({ condicao: "quantidade", minimo: 6, desconto: 5, desconto_tipo: "porcentagem" }))).toBe("A partir de 6 itens: 5% de desconto");
  });
});

describe("catálogo de combos", () => {
  it("tem as 30 combinações", () => {
    expect(CATALOGO_COMBOS).toHaveLength(30);
    expect(new Set(CATALOGO_COMBOS.map((c) => c.nome)).size).toBe(30);
  });
  it("acha o produto pelo nome, sem acento e com o tamanho", () => {
    const ps = [
      { id: "1", nome: "Whisky Red Label 1 L" },
      { id: "2", nome: "Whisky Black Label 1L" },
      { id: "3", nome: "Gin Eternity 900 ml" },
      { id: "4", nome: "Vodka Eternity 900ml" },
      { id: "5", nome: "Energético Monster Energy 473 ml" },
      { id: "6", nome: "Energético Baly 2 Litros" },
      { id: "7", nome: "Gelo em cubo 5kg" },
      { id: "8", nome: "Whisky Jack Daniel's Honey 1L" },
    ];
    expect(acharProduto("Whisky Red Label 1L", ps)?.id).toBe("1");
    expect(acharProduto("Gin Eternity 900ml", ps)?.id).toBe("3");
    expect(acharProduto("Vodka Eternity 900ml", ps)?.id).toBe("4");
    expect(acharProduto("Monster 473ml", ps)?.id).toBe("5");
    expect(acharProduto("Baly 2L", ps)?.id).toBe("6");
    expect(acharProduto("Gelo", ps)?.id).toBe("7");
    expect(acharProduto("Whisky Jack Daniel's Honey 1L", ps)?.id).toBe("8");
    expect(acharProduto("Tanqueray 750ml", ps)).toBeNull();
  });
});
