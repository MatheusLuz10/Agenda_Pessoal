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
