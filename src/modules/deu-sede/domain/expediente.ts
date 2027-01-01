// ABRIR O DIA (0130): quando o expediente começou e as vendas desde então.
// O dia vira às 6h (como as rotinas): a madrugada conta no dia anterior.

export interface EntradaExpediente {
  quem: string;
  entrada_em: string;
}

export interface VendasDoDia {
  inicio: string;
  qtd: number;
  total: number;
  dinheiro: number;
  pix: number;
  debito: number;
  credito: number;
  outro: number;
  ultima_venda_em: string | null;
  /** na ordem do expediente (14h ... 23h, 0h, 1h) */
  por_hora: { hora: number; qtd: number; total: number }[];
}

export interface DadosExpediente {
  dia: string;
  /** do mais novo para o mais antigo; só dias com entrada */
  dias: { dia: string; entradas: EntradaExpediente[] }[];
  /** só para quem vê o financeiro */
  vendas?: VendasDoDia | null;
}

export const entradasDeHoje = (d: DadosExpediente): EntradaExpediente[] => d.dias.find((x) => x.dia === d.dia)?.entradas ?? [];

/** A pergunta ao abrir o PDV: só enquanto ninguém abriu o dia e a pessoa não escolheu "só entrar". */
export function devePerguntar(d: DadosExpediente | undefined, dispensadoNoDia: string | null): boolean {
  return !!d && entradasDeHoje(d).length === 0 && dispensadoNoDia !== d.dia;
}

/** "14:05" no horário da loja (Uruará/Belém, sem horário de verão). */
export function horaDaEntrada(iso: string): string {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Belem" });
}

/** As formas de pagamento com valor, da maior para a menor. */
export function formasComValor(v: VendasDoDia): { nome: string; valor: number }[] {
  return (
    [
      ["Dinheiro", v.dinheiro],
      ["Pix", v.pix],
      ["Débito", v.debito],
      ["Crédito", v.credito],
      ["Outro", v.outro],
    ] as const
  )
    .filter(([, valor]) => Number(valor) > 0)
    .map(([nome, valor]) => ({ nome, valor: Number(valor) }))
    .sort((a, b) => b.valor - a.valor);
}
