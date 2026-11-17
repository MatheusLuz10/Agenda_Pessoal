import { describe, expect, it } from "vitest";
import { compararPrecos, linhasRelatorio, resumoComparacao, textoComparacao, type CpDados, type CpFornecedor, type CpPreco } from "@/modules/comparar/comparacao";

const forn = (id: string, o: Partial<CpFornecedor> = {}): CpFornecedor => ({
  id, nome: id, cnpj: null, vendedor: null, telefone: null, whatsapp: null, email: null, cidade: null, uf: null, endereco: null,
  prazo_entrega_dias: null, pedido_minimo: null, formas_pagamento: [], prazo_pagamento_dias: null, categorias: [], observacoes: null, ativo: true, ...o,
});
let seq = 0;
const preco = (f: string, p: string, preco: number, unidades: number, data: string): CpPreco => ({
  id: `x${++seq}`, fornecedor_id: f, produto_id: p, embalagem: unidades > 1 ? "fardo" : "unidade", unidades, preco,
  preco_unitario: Math.round((preco / unidades) * 10000) / 10000, data, observacao: null, autor: null, criado_em: `${data}T10:00:00Z`,
});
const dados = (): CpDados => ({
  categorias: [{ id: "beb", nome: "Bebidas" }, { id: "atac", nome: "Atacado" }],
  fornecedores: [forn("A", { categorias: ["atac"] }), forn("B"), forn("C", { ativo: false })],
  produtos: [
    { id: "cerv", nome: "Cerveja lata", categoria_id: "beb", observacoes: null, ativo: true },
    { id: "gelo", nome: "Gelo 5 kg", categoria_id: null, observacoes: null, ativo: true },
  ],
  precos: [
    preco("A", "cerv", 36, 12, "2026-11-01"), // 3,00
    preco("A", "cerv", 39.6, 12, "2026-11-10"), // 3,30 (atual, subiu 10%)
    preco("B", "cerv", 42, 15, "2026-11-05"), // 2,80
    preco("C", "cerv", 10, 12, "2026-11-05"), // inativo: fora
    preco("B", "gelo", 12, 1, "2026-11-05"),
  ],
});

describe("comparar preços", () => {
  it("compara por unidade, mais barato e % acima do menor", () => {
    const l = compararPrecos(dados());
    const cerv = l.filter((x) => x.produto.id === "cerv");
    expect(cerv.map((x) => x.fornecedor.id)).toEqual(["B", "A"]);
    expect(cerv[0].maisBarato).toBe(true);
    expect(cerv[1].acimaDoMenor).toBeCloseTo(17.9, 1);
    expect(cerv[1].nFornecedores).toBe(2);
  });
  it("variação desde o preço anterior, maior e menor do histórico", () => {
    const a = compararPrecos(dados()).find((x) => x.fornecedor.id === "A")!;
    expect(a.variacaoAnterior).toBe(10);
    expect(a.menorHistorico).toBe(3);
    expect(a.maiorHistorico).toBe(3.3);
  });
  it("filtros: categoria, fornecedor, busca, 2 ou mais, subiu", () => {
    const d = dados();
    expect(compararPrecos(d, { categoriaProduto: "beb" }).every((x) => x.produto.id === "cerv")).toBe(true);
    expect(compararPrecos(d, { categoriaFornecedor: "atac" }).map((x) => x.fornecedor.id)).toEqual(["A"]);
    expect(compararPrecos(d, { busca: "gélo" }).map((x) => x.produto.id)).toEqual(["gelo"]);
    expect(compararPrecos(d, { soDoisOuMais: true }).some((x) => x.produto.id === "gelo")).toBe(false);
    expect(compararPrecos(d, { variacao: "subiu" }).map((x) => x.fornecedor.id)).toEqual(["A"]);
    // filtrando só o A, ele vira o mais barato da comparação
    expect(compararPrecos(d, { fornecedores: ["A"] }).find((x) => x.produto.id === "cerv")?.maisBarato).toBe(true);
  });
  it("resumo, texto e linhas do Excel", () => {
    const l = compararPrecos(dados());
    const r = resumoComparacao(l);
    expect(r.produtos).toBe(2);
    expect(r.comConcorrencia).toBe(1);
    expect(r.subiram).toBe(1);
    expect(r.vencedores[0]).toEqual(["B", 1]);
    const t = textoComparacao(l);
    expect(t).toContain("*Cerveja lata* (Bebidas)");
    expect(t).toContain("✅ B:");
    expect(t).toContain("subiu +10%");
    const x = linhasRelatorio(l);
    expect(x[0][2]).toBe("B");
    expect(x[0][10]).toBe("Sim");
    expect(x.find((row) => row[0] === "Gelo 5 kg")?.[10]).toBe("Único");
  });
});
