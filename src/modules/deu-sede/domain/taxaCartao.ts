// TAXA DA MAQUININHA (só no visual do PDV; não muda o banco).
// % de débito e de crédito ficam guardadas no aparelho. Em cada venda no
// cartão dá para escolher quem paga a taxa:
//   * "cliente": a taxa é cobrada a mais (entra na venda como um item
//     "Taxa do cartão" — o total sobe);
//   * "loja": a loja absorve (entra como item de R$ 0,00 com custo = taxa,
//     então o ganho da venda diminui).

export interface ConfigTaxas {
  debito: number;
  credito: number;
  /** quem paga, já marcado ao escolher cartão */
  padrao: "cliente" | "loja";
}

const CHAVE = "deusede.pdv.taxas-maquininha";
export const TAXAS_PADRAO: ConfigTaxas = { debito: 0, credito: 0, padrao: "cliente" };

export function lerTaxas(): ConfigTaxas {
  try {
    const t = localStorage.getItem(CHAVE);
    if (!t) return TAXAS_PADRAO;
    const v = JSON.parse(t) as Partial<ConfigTaxas>;
    const pct = (x: unknown) => (typeof x === "number" && x >= 0 && x <= 30 ? x : 0);
    return { debito: pct(v.debito), credito: pct(v.credito), padrao: v.padrao === "loja" ? "loja" : "cliente" };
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

export function valorTaxa(base: number, pct: number): number {
  return pct > 0 && base > 0 ? Math.round(base * pct) / 100 : 0;
}

export const DESCRICAO_TAXA = "Taxa do cartão";
