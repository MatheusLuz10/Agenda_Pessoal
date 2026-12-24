// CÓPIA DE SEGURANÇA (0109): regras puras (sem banco e sem navegador).

export type Linha = Record<string, unknown>;

export interface DadosCopia {
  versao: number;
  feita_em: string;
  saldo_caixa: number;
  estoque: Linha[];
  tabelas: Record<string, Linha[]>;
}

/** O que aparece na lista, sem abrir a cópia inteira. */
export interface ResumoCopia {
  dia: string;
  em: number;
  usuario: string;
  linhas: number;
  vendas: number;
  produtos: number;
}

/** Quantos dias de cópia ficam no aparelho. */
export const DIAS_GUARDADOS = 7;
/** Cópia mais velha que isso é refeita sozinha. */
export const HORAS_ENTRE_COPIAS = 12;

/** Confere se a resposta é mesmo uma cópia completa, antes de guardar por cima da anterior. */
export function copiaValida(d: unknown): d is DadosCopia {
  const c = d as DadosCopia | null;
  return !!c && !!c.feita_em && Array.isArray(c.estoque) && !!c.tabelas && Array.isArray(c.tabelas.vendas) && Array.isArray(c.tabelas.produtos);
}

export function resumir(d: DadosCopia, dia: string, em: number, usuario: string): ResumoCopia {
  return {
    dia,
    em,
    usuario,
    linhas: Object.values(d.tabelas).reduce((t, l) => t + l.length, 0),
    vendas: d.tabelas.vendas.length,
    produtos: d.tabelas.produtos.length,
  };
}

export function precisaDeCopia(ultima: number | null, agora: number): boolean {
  return ultima === null || agora - ultima >= HORAS_ENTRE_COPIAS * 3600_000;
}

/** Dias que saem do aparelho: ficam só os mais novos. */
export function diasParaApagar(dias: string[]): string[] {
  return [...dias].sort().reverse().slice(DIAS_GUARDADOS);
}

/** As linhas mais novas primeiro, por uma coluna de data. */
export function maisNovas(linhas: Linha[] | undefined, coluna: string, limite: number): Linha[] {
  return [...(linhas ?? [])].sort((a, b) => String(b[coluna] ?? "").localeCompare(String(a[coluna] ?? ""))).slice(0, limite);
}
