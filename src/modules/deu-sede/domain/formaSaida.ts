// Forma da SAÍDA DO CAIXA (dinheiro ou PIX). Sem mudar o banco: vai no começo
// da descrição, "(PIX) gelo", e a tela lê de volta. O servidor grava
// "Compra de mercadoria: (PIX) gelo".

export type FormaSaida = "dinheiro" | "pix";

export const ROTULO_FORMA_SAIDA: Record<FormaSaida, string> = { dinheiro: "Dinheiro", pix: "PIX" };

/** Descrição que vai para o banco, com a forma na frente. */
export function descricaoComForma(forma: FormaSaida, descricao: string): string {
  const d = descricao.trim();
  return `(${ROTULO_FORMA_SAIDA[forma]})${d ? ` ${d}` : ""}`;
}

/** Separa a forma da descrição gravada. Saídas antigas (sem forma) voltam com forma null. */
export function lerFormaSaida(descricao: string): { forma: FormaSaida | null; texto: string } {
  const m = /^(.*?)(?::\s*)?\((Dinheiro|PIX)\)\s*(.*)$/i.exec(descricao);
  if (!m) return { forma: null, texto: descricao };
  const forma: FormaSaida = m[2].toLowerCase() === "pix" ? "pix" : "dinheiro";
  const texto = [m[1].trim(), m[3].trim()].filter(Boolean).join(": ");
  return { forma, texto };
}

export interface SaidaCaixaLinha {
  id: number;
  created_at: string;
  valor: number;
  descricao: string;
  quem: string | null;
  estornada: boolean;
  saldo_antes?: number | null;
  saldo_depois?: number | null;
}

export interface ResumoSaidas {
  dinheiro: number;
  pix: number;
  /** saídas antigas, de antes de escolher a forma */
  semForma: number;
  total: number;
  quantidade: number;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/** Soma das retiradas do caixa por forma (as desfeitas não contam). */
export function resumirSaidas(saidas: SaidaCaixaLinha[]): ResumoSaidas {
  const r = { dinheiro: 0, pix: 0, semForma: 0, total: 0, quantidade: 0 };
  for (const s of saidas) {
    if (s.estornada) continue;
    const v = Number(s.valor) || 0;
    const f = lerFormaSaida(s.descricao).forma;
    if (f === "dinheiro") r.dinheiro += v;
    else if (f === "pix") r.pix += v;
    else r.semForma += v;
    r.total += v;
    r.quantidade++;
  }
  return { dinheiro: r2(r.dinheiro), pix: r2(r.pix), semForma: r2(r.semForma), total: r2(r.total), quantidade: r.quantidade };
}
