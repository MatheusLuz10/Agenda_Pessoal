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
