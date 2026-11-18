// Totais da tela Produtos: o que está no estoque agora, a preço de custo e
// a preço de venda, e o lucro (venda − custo, sem despesas).

export interface EntradaTotal {
  /** unidades em estoque (negativo conta como zero) */
  saldo: number;
  /** custo por unidade (última entrada; sem ela, o menor preço de fornecedor / cadastro) */
  custoUnitario: number | null;
  precoVenda: number | null;
  precoVendaEmbalagem: number | null;
  unidadesPorEmbalagem: number;
  /** consumo interno (0046): não é vendido — o custo entra no total, fora do lucro */
  consumoInterno?: boolean;
}

export interface TotaisProdutos {
  custo: number;
  venda: number;
  /** venda − custo, só dos produtos que têm os dois preços */
  lucro: number;
  /** % de lucro sobre a venda */
  margem: number | null;
  comEstoque: number;
  /** com estoque e sem preço de venda: o custo entra no total, mas fica fora do lucro */
  semVenda: number;
  custoSemVenda: number;
  /** com estoque e sem custo: a venda entra no total, mas fica fora do lucro */
  semCusto: number;
  vendaSemCusto: number;
  /** consumo interno com estoque (o custo entra no total, fora do lucro) */
  interno: number;
  custoInterno: number;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/** Preço de venda de uma unidade: o da unidade ou a embalagem ÷ unidades. */
export function vendaPorUnidade(e: Pick<EntradaTotal, "precoVenda" | "precoVendaEmbalagem" | "unidadesPorEmbalagem">): number | null {
  if (e.precoVenda !== null) return Number(e.precoVenda);
  if (e.precoVendaEmbalagem !== null && e.unidadesPorEmbalagem > 0) return Number(e.precoVendaEmbalagem) / e.unidadesPorEmbalagem;
  return null;
}

export function totaisProdutos(itens: EntradaTotal[]): TotaisProdutos {
  const t = { custo: 0, venda: 0, lucro: 0, margem: null as number | null, comEstoque: 0, semVenda: 0, custoSemVenda: 0, semCusto: 0, vendaSemCusto: 0, interno: 0, custoInterno: 0 };
  let vendaComCusto = 0;
  for (const e of itens) {
    const saldo = Math.max(0, Number(e.saldo) || 0);
    if (saldo <= 0) continue;
    t.comEstoque++;
    const cu = e.custoUnitario === null ? null : Number(e.custoUnitario);
    const vu = vendaPorUnidade(e);
    const custo = cu === null ? 0 : saldo * cu;
    const venda = vu === null ? 0 : saldo * vu;
    t.custo += custo;
    if (e.consumoInterno) {
      t.interno++;
      t.custoInterno += custo;
      continue;
    }
    t.venda += venda;
    if (cu !== null && vu !== null) {
      t.lucro += venda - custo;
      vendaComCusto += venda;
    } else if (vu === null && cu !== null) {
      t.semVenda++;
      t.custoSemVenda += custo;
    } else if (cu === null && vu !== null) {
      t.semCusto++;
      t.vendaSemCusto += venda;
    } else {
      t.semVenda++;
      t.semCusto++;
    }
  }
  t.margem = vendaComCusto > 0 ? (t.lucro / vendaComCusto) * 100 : null;
  return { ...t, custo: r2(t.custo), venda: r2(t.venda), lucro: r2(t.lucro), custoSemVenda: r2(t.custoSemVenda), vendaSemCusto: r2(t.vendaSemCusto), custoInterno: r2(t.custoInterno) };
}
