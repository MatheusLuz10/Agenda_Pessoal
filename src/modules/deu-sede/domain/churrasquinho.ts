// CHURRASQUINHO (0077): produto especial, sem estoque, com tipos (cada um
// com o seu preço) e sabores. No PDV entra como item "Outro" (sem estoque)
// com o nome "Churrasquinho · Sabor · Tipo" — é por esse nome que a aba
// Vendas Braseiro conta quantos foram vendidos.

export interface TipoChurrasquinho {
  codigo: string;
  nome: string;
  preco: number;
  descricao: string;
  ordem: number;
  ativo: boolean;
  /** 0079: preço vem deste produto (o preço de venda dele); sem produto, vale o preço próprio */
  produto_id?: string | null;
  produto_nome?: string | null;
  preco_proprio?: number;
  /** 0082: custo por unidade (custo de referência do produto ligado) */
  custo?: number | null;
}
export interface SaborChurrasquinho {
  id: string;
  nome: string;
  ordem: number;
  ativo: boolean;
}
export interface CatalogoChurrasquinho {
  tipos: TipoChurrasquinho[];
  sabores: SaborChurrasquinho[];
  /** 0079 (com "todos"): espetinhos cadastrados que podem dar o preço */
  produtos?: { id: string; nome: string; preco_venda: number }[] | null;
}

export const PREFIXO_CHURRASQUINHO = "Churrasquinho";

/** Nome do item na venda (e nas vendas do Braseiro). */
export function nomeChurrasquinho(sabor: string, tipo: string): string {
  return `${PREFIXO_CHURRASQUINHO} · ${sabor.trim()} · ${tipo.trim()}`;
}

/** Lê o nome do item de volta (null se não for um churrasquinho novo). */
export function lerChurrasquinho(nome: string): { sabor: string; tipo: string } | null {
  const p = nome.split(" · ");
  if (p.length !== 3 || p[0].toLowerCase() !== PREFIXO_CHURRASQUINHO.toLowerCase()) return null;
  return { sabor: p[1], tipo: p[2] };
}
