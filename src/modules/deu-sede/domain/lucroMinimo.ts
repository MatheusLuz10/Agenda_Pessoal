// Trava de venda sem lucro: o banco (0098) barra a venda e o cadastro com
// preço <= custo e devolve uma mensagem que começa com Alerta de emergência.
// Aqui ficam as contas da tela, para avisar antes de salvar.

export const PREFIXO_EMERGENCIA = "Alerta de emergência";

export function ehAlertaDeEmergencia(texto: unknown): texto is string {
  return typeof texto === "string" && texto.toLocaleLowerCase("pt-BR").startsWith(PREFIXO_EMERGENCIA.toLocaleLowerCase("pt-BR")); // o banco escreve em maiúsculas
}

const reais = (v: number) => `R$ ${v.toFixed(2).replace(".", ",")}`;

/** Preço que não cobre o custo (custo desconhecido ou zero não trava). */
export function semLucro(preco: number | null | undefined, custo: number | null | undefined): boolean {
  if (preco == null || custo == null || !Number.isFinite(preco) || !Number.isFinite(custo)) return false;
  return custo > 0 && preco <= custo;
}

export type ConferenciaPreco = {
  ativo: boolean;
  consumoInterno?: boolean;
  /** custo por unidade (cadastro, ou do fornecedor) */
  custoUnidade: number | null | undefined;
  precoUnidade: number | null | undefined;
  precoEmbalagem?: number | null;
  unidadesPorEmbalagem?: number | null;
};

/** Mensagem do alerta, ou null se o preço tem lucro. Mesmo texto do banco. */
export function alertaPrecoSemLucro(nome: string, c: ConferenciaPreco): string | null {
  if (!c.ativo || c.consumoInterno) return null;
  const custo = c.custoUnidade ?? null;
  const msg = (rotulo: string, preco: number, custoItem: number) =>
    `${PREFIXO_EMERGENCIA}: preço sem lucro. "${rotulo}" sai a ${reais(preco)} e custa ${reais(custoItem)}. Não foi salvo: coloque um preço maior que o custo (ou corrija o custo, se estiver errado).`;
  if (custo != null && semLucro(c.precoUnidade, custo)) return msg(nome, c.precoUnidade as number, custo);
  const un = Math.max(1, c.unidadesPorEmbalagem ?? 1);
  if (custo != null && un > 1 && semLucro(c.precoEmbalagem, custo * un)) {
    return msg(`${nome} (embalagem com ${un})`, c.precoEmbalagem as number, custo * un);
  }
  return null;
}

export type ItemSemLucro = { tipo: "produto" | "combo" | "promocao"; id: string; nome: string; preco: number; custo: number };
