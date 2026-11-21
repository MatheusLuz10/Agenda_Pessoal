// GESTÃO DE VENDAS (0067): filtros e contas da tela, a partir das vendas e
// itens do período (gestao_vendas). Ganho = total vendido − custo dos
// produtos. O frete fica à parte (não é venda nem entra no caixa).

import { arredondar } from "@/modules/deu-sede/domain/formatos";

export type FormaParte = "dinheiro" | "pix" | "debito" | "credito" | "outro";

export interface VendaGestao {
  id: string;
  numero_formatado: string;
  created_at: string;
  data: string;
  hora: number;
  status: "concluida" | "cancelada";
  forma_pagamento: FormaParte | "misto";
  pagamentos: { forma: FormaParte; valor: number }[];
  cliente: string | null;
  subtotal: number;
  desconto: number;
  total: number;
  custo_total: number;
  taxa_entrega: number;
  valor_recebido: number | null;
  troco: number | null;
  motivo_cancelamento: string | null;
  vendedor: string | null;
  qtd_itens: number;
}

export interface ItemGestao {
  venda_id: string;
  produto_id: string | null;
  produto_nome: string;
  categoria: string | null;
  quantidade_unidades: number;
  subtotal: number;
  custo: number;
  sem_custo: boolean;
}

export interface DadosGestao {
  de: string;
  ate: string;
  vendas: VendaGestao[];
  itens: ItemGestao[];
}

export interface FiltrosGestao {
  status: "concluida" | "cancelada" | "todas";
  /** "" = todas; "misto" = pagamento dividido */
  forma: "" | FormaParte | "misto";
  entrega: "todas" | "com" | "sem";
  categoria: string;
  vendedor: string;
  /** número da venda, cliente ou produto */
  busca: string;
}

export const FILTROS_INICIAIS: FiltrosGestao = { status: "concluida", forma: "", entrega: "todas", categoria: "", vendedor: "", busca: "" };

export const FORMAS: { valor: FormaParte; rotulo: string }[] = [
  { valor: "dinheiro", rotulo: "Dinheiro" },
  { valor: "pix", rotulo: "PIX" },
  { valor: "debito", rotulo: "Débito" },
  { valor: "credito", rotulo: "Crédito" },
  { valor: "outro", rotulo: "Outro" },
];

export const ROTULO_FORMA: Record<string, string> = { ...Object.fromEntries(FORMAS.map((f) => [f.valor, f.rotulo])), misto: "Dividido" };

function sem(t: string) {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Vendas que passam nos filtros (e os itens delas). */
export function filtrar(d: DadosGestao, f: FiltrosGestao): { vendas: VendaGestao[]; itens: ItemGestao[] } {
  const itensPorVenda = new Map<string, ItemGestao[]>();
  for (const i of d.itens) itensPorVenda.set(i.venda_id, [...(itensPorVenda.get(i.venda_id) ?? []), i]);
  const busca = sem(f.busca.trim());
  const vendas = d.vendas.filter((v) => {
    const its = itensPorVenda.get(v.id) ?? [];
    if (f.status !== "todas" && v.status !== f.status) return false;
    if (f.forma === "misto" ? v.pagamentos.length < 2 : f.forma && !v.pagamentos.some((p) => p.forma === f.forma)) return false;
    if (f.entrega === "com" && !(Number(v.taxa_entrega) > 0)) return false;
    if (f.entrega === "sem" && Number(v.taxa_entrega) > 0) return false;
    if (f.vendedor && (v.vendedor ?? "Sem nome") !== f.vendedor) return false;
    if (f.categoria && !its.some((i) => (i.categoria ?? "Sem categoria") === f.categoria)) return false;
    if (busca && ![v.numero_formatado, v.cliente ?? "", ...its.map((i) => i.produto_nome)].some((t) => sem(t).includes(busca))) return false;
    return true;
  });
  const ids = new Set(vendas.map((v) => v.id));
  const itens = d.itens.filter((i) => ids.has(i.venda_id) && (!f.categoria || (i.categoria ?? "Sem categoria") === f.categoria));
  return { vendas, itens };
}

export interface Linha {
  chave: string;
  qtd: number;
  total: number;
  custo: number;
  lucro: number;
}

export interface ResumoGestao {
  faturamento: number;
  custo: number;
  ganho: number;
  margem: number | null;
  qtdVendas: number;
  ticketMedio: number;
  unidades: number;
  descontos: number;
  fretes: number;
  qtdEntregas: number;
  canceladas: number;
  valorCancelado: number;
  semCusto: number;
  porForma: Record<FormaParte, number>;
  /** débito + crédito */
  cartao: number;
  porDia: (Linha & { formas: Record<FormaParte, number> })[];
  porHora: Linha[];
  porProduto: Linha[];
  porCategoria: Linha[];
  porVendedor: Linha[];
}

const zeroFormas = (): Record<FormaParte, number> => ({ dinheiro: 0, pix: 0, debito: 0, credito: 0, outro: 0 });

function somar(m: Map<string, Linha>, chave: string, qtd: number, total: number, custo: number) {
  const l = m.get(chave) ?? { chave, qtd: 0, total: 0, custo: 0, lucro: 0 };
  l.qtd += qtd;
  l.total += total;
  l.custo += custo;
  l.lucro = l.total - l.custo;
  m.set(chave, l);
}

const fechar = (l: Linha): Linha => ({ chave: l.chave, qtd: arredondar(l.qtd), total: arredondar(l.total), custo: arredondar(l.custo), lucro: arredondar(l.total - l.custo) });

/** Contas da tela (só as concluídas entram em faturamento e ganho). */
export function resumir(vendas: VendaGestao[], itens: ItemGestao[]): ResumoGestao {
  const ok = vendas.filter((v) => v.status === "concluida");
  const idsOk = new Set(ok.map((v) => v.id));
  const canc = vendas.filter((v) => v.status === "cancelada");
  const porForma = zeroFormas();
  const dia = new Map<string, Linha & { formas: Record<FormaParte, number> }>();
  const hora = new Map<string, Linha>();
  const vendedor = new Map<string, Linha>();
  for (const v of ok) {
    const custo = Number(v.custo_total) || 0;
    const d = dia.get(v.data) ?? { chave: v.data, qtd: 0, total: 0, custo: 0, lucro: 0, formas: zeroFormas() };
    d.qtd += 1;
    d.total += Number(v.total);
    d.custo += custo;
    for (const p of v.pagamentos) {
      porForma[p.forma] = (porForma[p.forma] ?? 0) + Number(p.valor);
      d.formas[p.forma] = (d.formas[p.forma] ?? 0) + Number(p.valor);
    }
    dia.set(v.data, d);
    somar(hora, String(v.hora).padStart(2, "0"), 1, Number(v.total), custo);
    somar(vendedor, v.vendedor ?? "Sem nome", 1, Number(v.total), custo);
  }
  const produto = new Map<string, Linha>();
  const categoria = new Map<string, Linha>();
  let unidades = 0;
  let semCusto = 0;
  for (const i of itens) {
    if (!idsOk.has(i.venda_id)) continue;
    unidades += Number(i.quantidade_unidades);
    if (i.sem_custo) semCusto++;
    somar(produto, i.produto_nome, Number(i.quantidade_unidades), Number(i.subtotal), Number(i.custo));
    somar(categoria, i.categoria ?? "Sem categoria", Number(i.quantidade_unidades), Number(i.subtotal), Number(i.custo));
  }
  const faturamento = arredondar(ok.reduce((s, v) => s + Number(v.total), 0));
  const custo = arredondar(ok.reduce((s, v) => s + (Number(v.custo_total) || 0), 0));
  const ganho = arredondar(faturamento - custo);
  const porTotal = (a: Linha, b: Linha) => b.total - a.total || a.chave.localeCompare(b.chave, "pt-BR");
  for (const k of Object.keys(porForma) as FormaParte[]) porForma[k] = arredondar(porForma[k]);
  return {
    faturamento,
    custo,
    ganho,
    margem: faturamento > 0 ? arredondar((ganho / faturamento) * 100) : null,
    qtdVendas: ok.length,
    ticketMedio: ok.length ? arredondar(faturamento / ok.length) : 0,
    unidades: arredondar(unidades),
    descontos: arredondar(ok.reduce((s, v) => s + Number(v.desconto), 0)),
    fretes: arredondar(ok.reduce((s, v) => s + Number(v.taxa_entrega || 0), 0)),
    qtdEntregas: ok.filter((v) => Number(v.taxa_entrega) > 0).length,
    canceladas: canc.length,
    valorCancelado: arredondar(canc.reduce((s, v) => s + Number(v.total), 0)),
    semCusto,
    porForma,
    cartao: arredondar(porForma.debito + porForma.credito),
    porDia: [...dia.values()]
      .sort((a, b) => a.chave.localeCompare(b.chave))
      .map((d) => ({ ...fechar(d), formas: Object.fromEntries(Object.entries(d.formas).map(([k, x]) => [k, arredondar(x)])) as Record<FormaParte, number> })),
    porHora: [...hora.values()].sort((a, b) => a.chave.localeCompare(b.chave)).map(fechar),
    porProduto: [...produto.values()].map(fechar).sort(porTotal),
    porCategoria: [...categoria.values()].map(fechar).sort(porTotal),
    porVendedor: [...vendedor.values()].map(fechar).sort(porTotal),
  };
}
