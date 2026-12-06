import type { FormaPagamento, ProdutoPdv } from "@/modules/deu-sede/data/tipos";
import { arredondar } from "@/modules/deu-sede/domain/formatos";

// Carrinho do PDV (cálculo na tela; o banco recalcula e confere tudo ao
// finalizar a venda).

export const FORMAS_PAGAMENTO: { valor: Exclude<FormaPagamento, "misto">; rotulo: string }[] = [
  { valor: "dinheiro", rotulo: "Dinheiro" },
  { valor: "pix", rotulo: "PIX" },
  { valor: "debito", rotulo: "Débito" },
  { valor: "credito", rotulo: "Crédito" },
  { valor: "outro", rotulo: "Outro" },
];
/** Rótulo de qualquer forma, inclusive o pagamento dividido ("misto"). */
export const ROTULO_FORMA: Record<FormaPagamento, string> = {
  ...(Object.fromEntries(FORMAS_PAGAMENTO.map((f) => [f.valor, f.rotulo])) as Record<Exclude<FormaPagamento, "misto">, string>),
  misto: "Dividido",
};

export interface ItemCarrinho {
  chave: string;
  produto: ProdutoPdv;
  unidade_venda: "unidade" | "embalagem";
  quantidade: number;
  /** preço digitado no caixa (null = preço cadastrado) */
  preco_manual: number | null;
  desconto?: number;
  desconto_tipo?: "valor" | "porcentagem";
  /** item "Outro" (sem cadastro, não mexe no estoque): custo opcional por unidade */
  avulso?: { custo: number | null };
}

/** Item "Outro": vira um "produto" só do carrinho (sem estoque, preço digitado). */
export function itemOutro(descricao: string, preco: number, quantidade: number, custo: number | null): ItemCarrinho {
  const chave = crypto.randomUUID();
  return {
    chave,
    produto: {
      produto_id: `outro:${chave}`,
      nome: descricao,
      codigo: null,
      marca: null,
      categoria_id: "",
      categoria_nome: "Outro",
      tipo_embalagem: "unidade",
      unidades_por_embalagem: 1,
      preco_venda: preco,
      preco_venda_embalagem: null,
      saldo_unidades: Number.POSITIVE_INFINITY,
    },
    unidade_venda: "unidade",
    quantidade,
    preco_manual: null,
    desconto: 0,
    desconto_tipo: "valor",
    avulso: { custo },
  };
}

/** Pagamento dividido: quanto falta (positivo) ou sobra (negativo) e a parte em dinheiro. */
export function contaPartes(total: number, partes: { forma: string; valor: number | null }[]) {
  const soma = arredondar(partes.reduce((s, p) => s + (p.valor ?? 0), 0));
  const dinheiro = arredondar(partes.filter((p) => p.forma === "dinheiro").reduce((s, p) => s + (p.valor ?? 0), 0));
  return { soma, falta: arredondar(total - soma), dinheiro };
}

/** Preço de tabela do item (unidade ou embalagem fechada). */
export function precoTabela(p: ProdutoPdv, unidade: "unidade" | "embalagem"): number | null {
  if (unidade === "embalagem") {
    if (p.preco_venda_embalagem !== null) return Number(p.preco_venda_embalagem);
    return p.preco_venda === null ? null : arredondar(Number(p.preco_venda) * p.unidades_por_embalagem);
  }
  return p.preco_venda === null ? null : Number(p.preco_venda);
}

export function precoItem(i: ItemCarrinho): number | null {
  const base = i.preco_manual ?? precoTabela(i.produto, i.unidade_venda);
  if (base === null) return null;
  const valorDesconto = i.desconto ?? 0;
  const desconto = i.desconto_tipo === "porcentagem" ? base * Math.min(valorDesconto, 100) / 100 : valorDesconto;
  return arredondar(Math.max(0, base - Math.min(base, desconto)));
}

export function precoBaseItem(i: ItemCarrinho): number | null {
  return i.preco_manual ?? precoTabela(i.produto, i.unidade_venda);
}

export function unidadesDoItem(i: ItemCarrinho): number {
  return i.quantidade * (i.unidade_venda === "embalagem" ? i.produto.unidades_por_embalagem : 1);
}

export function subtotalItem(i: ItemCarrinho): number {
  const p = precoItem(i);
  return p === null ? 0 : arredondar(i.quantidade * p);
}

export interface TotaisCarrinho {
  subtotal: number;
  desconto: number;
  total: number;
  troco: number | null;
  semPreco: ItemCarrinho[];
  /** produtos em que o carrinho pede mais que o saldo */
  semSaldo: { produto: ProdutoPdv; pedido: number }[];
}

export function totaisCarrinho(itens: ItemCarrinho[], desconto: number, forma: FormaPagamento, recebido: number | null): TotaisCarrinho {
  const subtotal = arredondar(itens.reduce((s, i) => s + subtotalItem(i), 0));
  const d = Math.min(Math.max(desconto || 0, 0), subtotal);
  const total = arredondar(subtotal - d);
  const porProduto = new Map<string, { produto: ProdutoPdv; pedido: number }>();
  for (const i of itens) {
    const x = porProduto.get(i.produto.produto_id) ?? { produto: i.produto, pedido: 0 };
    x.pedido += unidadesDoItem(i);
    porProduto.set(i.produto.produto_id, x);
  }
  return {
    subtotal,
    desconto: d,
    total,
    troco: forma === "dinheiro" && recebido !== null && recebido >= total ? arredondar(recebido - total) : null,
    semPreco: itens.filter((i) => precoItem(i) === null),
    semSaldo: [...porProduto.values()].filter((x) => !x.produto.produto_id.startsWith("outro:") && x.pedido > Number(x.produto.saldo_unidades) + 1e-9),
  };
}

/** Regra de desconto automático (0064): acima de X (R$ ou itens), dar Y (R$ ou %). */
export interface RegraDesconto {
  id: string;
  nome: string;
  condicao: "valor" | "quantidade";
  minimo: number;
  desconto: number;
  desconto_tipo: "valor" | "porcentagem";
  ativo: boolean;
}

/** A melhor regra que a venda alcança (o maior desconto), ou null. */
export function descontoAutomatico(regras: RegraDesconto[], subtotal: number, qtdItens: number): { regra: RegraDesconto; valor: number } | null {
  let melhor: { regra: RegraDesconto; valor: number } | null = null;
  for (const r of regras) {
    if (!r.ativo) continue;
    const alcancou = r.condicao === "valor" ? subtotal >= Number(r.minimo) - 1e-9 : qtdItens >= Number(r.minimo) - 1e-9;
    if (!alcancou) continue;
    const valor = arredondar(Math.min(subtotal, r.desconto_tipo === "porcentagem" ? (subtotal * Math.min(100, Number(r.desconto))) / 100 : Number(r.desconto)));
    if (valor > 0 && (!melhor || valor > melhor.valor)) melhor = { regra: r, valor };
  }
  return melhor;
}

/** "acima de R$ 100: R$ 10 de desconto" / "a partir de 6 itens: 5% de desconto" */
export function descreverRegra(r: Pick<RegraDesconto, "condicao" | "minimo" | "desconto" | "desconto_tipo">): string {
  const cond = r.condicao === "valor" ? `Compra a partir de R$ ${Number(r.minimo).toFixed(2).replace(".", ",")}` : `A partir de ${Number(r.minimo)} itens`;
  const desc = r.desconto_tipo === "porcentagem" ? `${Number(r.desconto).toString().replace(".", ",")}%` : `R$ ${Number(r.desconto).toFixed(2).replace(".", ",")}`;
  return `${cond}: ${desc} de desconto`;
}

/** Promoção por produto (0083): "leve N por R$ X" (ex.: 3 Brahma lata por R$ 10). */
export interface PromocaoProduto {
  id: string;
  produto_id: string;
  produto_nome?: string;
  quantidade: number;
  preco: number;
  ativo: boolean;
}

/** Linha que pode entrar na promoção: só a unidade avulsa no preço normal da tabela. */
export interface LinhaPromocao {
  produto_id: string;
  quantidade: number;
  /** preço normal da unidade (tabela de agora) */
  preco_normal: number;
}

export interface AplicacaoPromocao {
  promocao: PromocaoProduto;
  /** quantas vezes a promoção fechou (ex.: 7 Brahma em "3 por 10" = 2) */
  vezes: number;
  /** quanto a promoção tira do total */
  valor: number;
}

/**
 * A cada N unidades do produto, cobra R$ X em vez de N × preço normal.
 * O que sobra (ex.: a 7ª Brahma) fica no preço normal.
 */
export function aplicarPromocoes(linhas: LinhaPromocao[], promocoes: PromocaoProduto[]): AplicacaoPromocao[] {
  const r: AplicacaoPromocao[] = [];
  for (const promo of promocoes) {
    const n = Number(promo.quantidade);
    if (!promo.ativo || !(n >= 2)) continue;
    const doProduto = linhas.filter((l) => l.produto_id === promo.produto_id);
    const qtd = doProduto.reduce((s, l) => s + l.quantidade, 0);
    const vezes = Math.floor(qtd / n + 1e-9);
    if (vezes < 1) continue;
    const normal = Math.max(...doProduto.map((l) => l.preco_normal));
    const valor = arredondar(vezes * (n * normal - Number(promo.preco)));
    if (valor > 0) r.push({ promocao: promo, vezes, valor });
  }
  return r;
}

/** Itens do carrinho que entram na promoção (sem preço digitado nem desconto no item). */
export function linhasPromocaoCarrinho(itens: ItemCarrinho[]): LinhaPromocao[] {
  const r: LinhaPromocao[] = [];
  for (const i of itens) {
    if (i.avulso || i.produto.combo || i.unidade_venda !== "unidade" || i.preco_manual !== null || (i.desconto ?? 0) > 0) continue;
    const normal = precoTabela(i.produto, "unidade");
    if (normal !== null) r.push({ produto_id: i.produto.produto_id, quantidade: i.quantidade, preco_normal: normal });
  }
  return r;
}

/** "3 por R$ 10,00" */
export function descreverPromocao(p: Pick<PromocaoProduto, "quantidade" | "preco">): string {
  return `${Number(p.quantidade)} por R$ ${Number(p.preco).toFixed(2).replace(".", ",")}`;
}

/** cigarro: só a carteira fechada (não vende cigarro solto) */
export const soCarteira = (p: Pick<ProdutoPdv, "tipo_embalagem" | "unidades_por_embalagem" | "combo">) =>
  !p.combo && p.tipo_embalagem === "carteira" && Number(p.unidades_por_embalagem) === 20;
