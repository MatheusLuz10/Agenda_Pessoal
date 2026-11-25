// TAXA DA MAQUININHA (só no visual do PDV; não muda o banco).
// % de débito e de crédito ficam guardadas no aparelho. Em cada venda no
// cartão dá para escolher quem paga a taxa:
//   * "cliente": a taxa é cobrada a mais (entra na venda como um item
//     "Taxa do cartão" — o total sobe);
//   * "loja": a loja absorve (entra como item de R$ 0,00 com custo = taxa,
//     então o ganho da venda diminui).

export type QuemPaga = "cliente" | "loja";

export interface ConfigTaxas {
  debito: number;
  credito: number;
  /** quem paga, já marcado ao escolher a forma (separado: crédito e débito) */
  padraoCredito: QuemPaga;
  padraoDebito: QuemPaga;
}

const CHAVE = "deusede.pdv.taxas-maquininha";
export const TAXAS_PADRAO: ConfigTaxas = { debito: 0, credito: 0, padraoCredito: "cliente", padraoDebito: "cliente" };

export function lerTaxas(): ConfigTaxas {
  try {
    const t = localStorage.getItem(CHAVE);
    if (!t) return TAXAS_PADRAO;
    // (versão antiga guardava um "padrao" só para os dois)
    const v = JSON.parse(t) as Partial<ConfigTaxas> & { padrao?: QuemPaga };
    const pct = (x: unknown) => (typeof x === "number" && x >= 0 && x <= 30 ? x : 0);
    const quem = (x: unknown): QuemPaga => (x === "loja" ? "loja" : "cliente");
    return { debito: pct(v.debito), credito: pct(v.credito), padraoCredito: quem(v.padraoCredito ?? v.padrao), padraoDebito: quem(v.padraoDebito ?? v.padrao) };
  } catch {
    return TAXAS_PADRAO;
  }
}

export function guardarTaxas(c: ConfigTaxas) {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(c));
  } catch {
    /* sem armazenamento: vale só agora */
  }
}

/** % da forma escolhida (só débito e crédito; pagamento dividido não tem taxa automática) */
export function pctDaForma(c: ConfigTaxas, forma: string, dividido: boolean): number {
  if (dividido) return 0;
  return forma === "credito" ? c.credito : forma === "debito" ? c.debito : 0;
}

/** quem paga a taxa nessa forma, pelo padrão guardado */
export function padraoDaForma(c: ConfigTaxas, forma: string): QuemPaga {
  return forma === "debito" ? c.padraoDebito : c.padraoCredito;
}

export function valorTaxa(base: number, pct: number): number {
  return pct > 0 && base > 0 ? Math.round(base * pct) / 100 : 0;
}

export const DESCRICAO_TAXA = "Taxa do cartão";
