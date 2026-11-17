import type { Embalagem, FornecedorProduto, Produto } from "@/modules/deu-sede/data/tipos";
import { arredondar } from "@/modules/deu-sede/domain/formatos";

// Valor de partida de cada produto para o fornecedor escolhido: preço atual
// do fornecedor > custo da última entrada (nota) > custo do cadastro.
export interface Base {
  tipo: Embalagem;
  unidades: number;
  preco: number | null;
  origem: string;
}

export function precoDePartida(p: Produto, vinculosDoFornecedor: FornecedorProduto[], custoEntrada: Map<string, number | null>): Base {
  const v = vinculosDoFornecedor.find((x) => x.produto_id === p.id && x.ativo && x.preco_atual !== null);
  if (v) return { tipo: v.tipo_embalagem, unidades: v.unidades_por_embalagem, preco: Number(v.preco_atual), origem: "preço do fornecedor" };
  const c = custoEntrada.get(p.id);
  if (c !== null && c !== undefined)
    return { tipo: p.tipo_embalagem, unidades: p.unidades_por_embalagem, preco: arredondar(Number(c) * p.unidades_por_embalagem), origem: "último custo" };
  if (p.custo_referencia != null)
    return { tipo: p.tipo_embalagem, unidades: p.unidades_por_embalagem, preco: arredondar(Number(p.custo_referencia) * p.unidades_por_embalagem), origem: "custo do cadastro" };
  return { tipo: p.tipo_embalagem, unidades: p.unidades_por_embalagem, preco: null, origem: "sem preço" };
}
