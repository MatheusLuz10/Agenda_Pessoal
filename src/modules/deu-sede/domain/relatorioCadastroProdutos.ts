// RELATÓRIO DO CADASTRO DE PRODUTOS: a tabela de produtos inteira com os
// complementos (categoria, embalagem, estoque, custo, preço, margem,
// fornecedores…). Filtros e colunas escolhidos na hora de gerar.

import type { Categoria, Fornecedor, FornecedorProduto, ItemEstoque, Produto } from "@/modules/deu-sede/data/tipos";
import type { Formato } from "@/modules/deu-sede/exportar";
import { contemBusca, descreverEmbalagem, descreverVolume } from "@/modules/deu-sede/domain/formatos";

export interface LinhaCadastro {
  id: string;
  codigo: string | null;
  nome: string;
  marca: string | null;
  categoria: string;
  categoria_id: string;
  embalagem: string;
  unidades: number;
  volume: string | null;
  situacao: "Ativo" | "Inativo";
  tipo: "Venda" | "Consumo interno";
  estoque_un: number;
  estoque_emb: number;
  estoque_minimo: number | null;
  abaixo_minimo: boolean;
  custo_un: number | null;
  custo_de: string;
  custo_emb: number | null;
  venda_un: number | null;
  venda_emb: number | null;
  margem: number | null;
  valor_custo: number;
  valor_venda: number;
  fornecedores: string;
  qtd_fornecedores: number;
  melhor_fornecedor: string | null;
  melhor_preco_un: number | null;
  ultima_entrada: string | null;
  observacoes: string | null;
}

export interface FiltrosCadastro {
  busca: string;
  categoria: string;
  fornecedor: string;
  situacao: "ativos" | "inativos" | "todos";
  tipo: "todos" | "venda" | "interno";
  estoque: "todos" | "com" | "sem" | "abaixo";
  semPreco: boolean;
  semCusto: boolean;
  ordem: "nome" | "categoria" | "estoque" | "valor" | "margem";
}

export const FILTROS_CADASTRO: FiltrosCadastro = { busca: "", categoria: "", fornecedor: "", situacao: "ativos", tipo: "todos", estoque: "todos", semPreco: false, semCusto: false, ordem: "categoria" };

export interface ColunaCadastro {
  chave: keyof LinhaCadastro;
  titulo: string;
  formato?: Formato;
  /** marcada no começo */
  padrao?: boolean;
  /** some no total da tabela */
  somar?: boolean;
}

export const COLUNAS_CADASTRO: ColunaCadastro[] = [
  { chave: "codigo", titulo: "Código", padrao: true },
  { chave: "nome", titulo: "Produto", padrao: true },
  { chave: "marca", titulo: "Marca" },
  { chave: "categoria", titulo: "Categoria", padrao: true },
  { chave: "embalagem", titulo: "Embalagem", padrao: true },
  { chave: "volume", titulo: "Volume" },
  { chave: "situacao", titulo: "Situação" },
  { chave: "tipo", titulo: "Tipo" },
  { chave: "estoque_un", titulo: "Estoque (un)", formato: "numero", padrao: true, somar: true },
  { chave: "estoque_emb", titulo: "Estoque (emb.)", formato: "numero" },
  { chave: "estoque_minimo", titulo: "Estoque mínimo (emb.)", formato: "numero" },
  { chave: "custo_un", titulo: "Custo un.", formato: "moeda4", padrao: true },
  { chave: "custo_de", titulo: "Custo vem de" },
  { chave: "custo_emb", titulo: "Custo embalagem", formato: "moeda" },
  { chave: "venda_un", titulo: "Venda un.", formato: "moeda", padrao: true },
  { chave: "venda_emb", titulo: "Venda embalagem", formato: "moeda" },
  { chave: "margem", titulo: "Margem (venda acima do custo)", padrao: true },
  { chave: "valor_custo", titulo: "Estoque a custo", formato: "moeda", padrao: true, somar: true },
  { chave: "valor_venda", titulo: "Estoque a venda", formato: "moeda", somar: true },
  { chave: "fornecedores", titulo: "Fornecedores" },
  { chave: "melhor_fornecedor", titulo: "Melhor fornecedor" },
  { chave: "melhor_preco_un", titulo: "Melhor preço un.", formato: "moeda4" },
  { chave: "ultima_entrada", titulo: "Última entrada", formato: "data" },
  { chave: "observacoes", titulo: "Observações" },
];

const r2 = (v: number) => Math.round(v * 100) / 100;

export function montarLinhas(
  produtos: Produto[],
  categorias: Map<string, Categoria>,
  fornecedores: Map<string, Fornecedor>,
  vinculosPorProduto: Map<string, FornecedorProduto[]>,
  estoque: ItemEstoque[],
): LinhaCadastro[] {
  const est = new Map(estoque.map((e) => [e.produto_id, e]));
  return produtos.map((p) => {
    const e = est.get(p.id);
    const vinc = (vinculosPorProduto.get(p.id) ?? []).filter((v) => v.ativo);
    const comPreco = vinc.filter((v) => v.preco_unitario !== null);
    const melhor = comPreco.length ? comPreco.reduce((a, b) => (Number(b.preco_unitario) < Number(a.preco_unitario) ? b : a)) : null;
    const unidades = Number(p.unidades_por_embalagem) || 1;
    // mesmo custo da tela Produtos: última entrada; sem ela, fornecedor; sem ele, cadastro
    const custoUn =
      e?.ultimo_custo_unitario != null ? Number(e.ultimo_custo_unitario) : melhor ? Number(melhor.preco_unitario) : p.custo_referencia != null ? Number(p.custo_referencia) : null;
    const custoDe = e?.ultimo_custo_unitario != null ? "Última entrada" : melhor ? "Fornecedor" : p.custo_referencia != null ? "Cadastro" : "Sem custo";
    const vendaUn = p.preco_venda != null ? Number(p.preco_venda) : p.preco_venda_embalagem != null ? Number(p.preco_venda_embalagem) / unidades : null;
    const vendaEmb = p.preco_venda_embalagem != null ? Number(p.preco_venda_embalagem) : p.preco_venda != null && unidades > 1 ? r2(Number(p.preco_venda) * unidades) : null;
    const saldo = Number(e?.saldo_unidades ?? 0);
    const positivo = Math.max(0, saldo);
    return {
      id: p.id,
      codigo: p.codigo,
      nome: p.nome,
      marca: p.marca,
      categoria: categorias.get(p.categoria_id)?.nome ?? "—",
      categoria_id: p.categoria_id,
      embalagem: descreverEmbalagem(p.tipo_embalagem, unidades),
      unidades,
      volume: p.volume_por_unidade ? descreverVolume(p.volume_por_unidade, p.unidade_medida) : null,
      situacao: p.ativo ? "Ativo" : "Inativo",
      tipo: p.consumo_interno ? "Consumo interno" : "Venda",
      estoque_un: saldo,
      estoque_emb: Math.round((saldo / unidades) * 1000) / 1000,
      estoque_minimo: p.estoque_minimo,
      abaixo_minimo: !!e?.abaixo_minimo,
      custo_un: custoUn,
      custo_de: custoDe,
      custo_emb: custoUn === null ? null : r2(custoUn * unidades),
      venda_un: vendaUn,
      venda_emb: vendaEmb,
      margem: custoUn && vendaUn !== null && custoUn > 0 ? Math.round((vendaUn / custoUn - 1) * 1000) / 10 : null,
      valor_custo: r2(positivo * (custoUn ?? 0)),
      valor_venda: p.consumo_interno ? 0 : r2(positivo * (vendaUn ?? 0)),
      fornecedores: vinc.map((v) => fornecedores.get(v.fornecedor_id)?.nome ?? "?").sort((a, b) => a.localeCompare(b, "pt-BR")).join(", "),
      qtd_fornecedores: vinc.length,
      melhor_fornecedor: melhor ? (fornecedores.get(melhor.fornecedor_id)?.nome ?? null) : null,
      melhor_preco_un: melhor ? Number(melhor.preco_unitario) : null,
      ultima_entrada: e?.ultima_entrada ?? null,
      observacoes: p.observacoes,
    };
  });
}

export function filtrarLinhas(linhas: LinhaCadastro[], f: FiltrosCadastro, vinculosPorProduto: Map<string, FornecedorProduto[]>): LinhaCadastro[] {
  const fora = linhas.filter((l) => {
    if (f.busca && !contemBusca(f.busca, l.nome, l.marca, l.codigo)) return false;
    if (f.categoria && l.categoria_id !== f.categoria) return false;
    if (f.fornecedor === "sem" && l.qtd_fornecedores > 0) return false;
    if (f.fornecedor && f.fornecedor !== "sem" && !(vinculosPorProduto.get(l.id) ?? []).some((v) => v.ativo && v.fornecedor_id === f.fornecedor)) return false;
    if (f.situacao !== "todos" && (l.situacao === "Ativo") !== (f.situacao === "ativos")) return false;
    if (f.tipo !== "todos" && (l.tipo === "Consumo interno") !== (f.tipo === "interno")) return false;
    if (f.estoque === "com" && !(l.estoque_un > 0)) return false;
    if (f.estoque === "sem" && l.estoque_un > 0) return false;
    if (f.estoque === "abaixo" && !l.abaixo_minimo) return false;
    if (f.semPreco && (l.venda_un !== null || l.tipo === "Consumo interno")) return false;
    if (f.semCusto && l.custo_un !== null) return false;
    return true;
  });
  const nome = (a: LinhaCadastro, b: LinhaCadastro) => a.nome.localeCompare(b.nome, "pt-BR");
  const cmp: Record<FiltrosCadastro["ordem"], (a: LinhaCadastro, b: LinhaCadastro) => number> = {
    nome,
    categoria: (a, b) => a.categoria.localeCompare(b.categoria, "pt-BR") || nome(a, b),
    estoque: (a, b) => b.estoque_un - a.estoque_un || nome(a, b),
    valor: (a, b) => b.valor_custo - a.valor_custo || nome(a, b),
    margem: (a, b) => (a.margem ?? Infinity) - (b.margem ?? Infinity) || nome(a, b),
  };
  return fora.sort(cmp[f.ordem]);
}

/** valor da célula (margem vira texto "+42%") */
export function valorCelula(l: LinhaCadastro, c: ColunaCadastro): string | number | null {
  const v = l[c.chave];
  if (c.chave === "margem") return v === null ? null : `${Number(v) > 0 ? "+" : ""}${String(v).replace(".", ",")}%`;
  if (typeof v === "boolean") return v ? "Sim" : "Não";
  return (v as string | number | null) ?? null;
}
