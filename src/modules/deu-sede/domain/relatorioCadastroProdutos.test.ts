import { describe, expect, it } from "vitest";
import type { Categoria, Fornecedor, FornecedorProduto, ItemEstoque, Produto } from "@/modules/deu-sede/data/tipos";
import { FILTROS_CADASTRO, filtrarLinhas, montarLinhas, valorCelula, COLUNAS_CADASTRO } from "@/modules/deu-sede/domain/relatorioCadastroProdutos";

const prod = (p: Partial<Produto>): Produto =>
  ({ id: "x", nome: "X", categoria_id: "c1", marca: null, codigo: null, tipo_embalagem: "caixa", unidades_por_embalagem: 12, volume_por_unidade: null, unidade_medida: null, observacoes: null, ativo: true, estoque_minimo: null, preco_venda: null, preco_venda_embalagem: null, created_at: "", updated_at: "", ...p }) as Produto;
const cats = new Map<string, Categoria>([["c1", { id: "c1", nome: "Cervejas" } as Categoria], ["c2", { id: "c2", nome: "Águas" } as Categoria]]);
const forn = new Map<string, Fornecedor>([["f1", { id: "f1", nome: "Ambev" } as Fornecedor]]);
const vinc = new Map<string, FornecedorProduto[]>([["a", [{ fornecedor_id: "f1", produto_id: "a", ativo: true, preco_unitario: 2.5 } as FornecedorProduto]]]);
const est = [{ produto_id: "a", saldo_unidades: 24, ultimo_custo_unitario: 3, ultima_entrada: "2026-11-10", abaixo_minimo: false } as ItemEstoque];

describe("relatório do cadastro de produtos", () => {
  const linhas = montarLinhas(
    [prod({ id: "a", nome: "Skol", preco_venda: 4.5 }), prod({ id: "b", nome: "Água", categoria_id: "c2", ativo: false }), prod({ id: "c", nome: "Detergente", consumo_interno: true, custo_referencia: 2 })],
    cats, forn, vinc, est,
  );
  it("junta estoque, custo, venda, margem e fornecedor", () => {
    const a = linhas.find((l) => l.id === "a")!;
    expect(a).toMatchObject({ categoria: "Cervejas", estoque_un: 24, estoque_emb: 2, custo_un: 3, custo_de: "Última entrada", custo_emb: 36, venda_un: 4.5, venda_emb: 54, margem: 50, valor_custo: 72, valor_venda: 108, fornecedores: "Ambev", melhor_preco_un: 2.5 });
    expect(valorCelula(a, COLUNAS_CADASTRO.find((c) => c.chave === "margem")!)).toBe("+50%");
    expect(linhas.find((l) => l.id === "c")).toMatchObject({ tipo: "Consumo interno", custo_de: "Cadastro", custo_un: 2 });
  });
  it("filtra na hora de gerar", () => {
    const ids = (f: Partial<typeof FILTROS_CADASTRO>) => filtrarLinhas(linhas, { ...FILTROS_CADASTRO, ...f }, vinc).map((l) => l.id);
    expect(ids({})).toEqual(["c", "a"]);
    expect(ids({ situacao: "todos", ordem: "nome" })).toEqual(["b", "c", "a"]);
    expect(ids({ situacao: "inativos" })).toEqual(["b"]);
    expect(ids({ tipo: "interno" })).toEqual(["c"]);
    expect(ids({ fornecedor: "f1" })).toEqual(["a"]);
    expect(ids({ fornecedor: "sem" })).toEqual(["c"]);
    expect(ids({ estoque: "com" })).toEqual(["a"]);
    expect(ids({ semPreco: true, situacao: "todos" })).toEqual(["b"]);
    expect(ids({ busca: "deterg" })).toEqual(["c"]);
  });
});
