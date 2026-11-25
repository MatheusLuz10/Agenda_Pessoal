import { FORMATOS, type Categoria, type Formato, type ItemCardapio } from "@/modules/braseiro/cardapio";

// Contas do PREPARO DO DIA e das RECEITAS do Braseiro (sem tela, para testar).
// Quantidades dos insumos: em gramas (unidade "g") ou em unidades ("unidade").
// Custos dos insumos: por grama ou por unidade, já com a perda.

export type TipoInsumo = "carne" | "descartavel" | "ingrediente";

export interface InsumoCusto {
  id: string;
  nome: string;
  tipo: TipoInsumo;
  unidade: "g" | "unidade";
  minimo: number;
  perda_pct: number;
  saldo: number;
  /** último preço pago, por g ou un (a compra já entra sem a perda) */
  custo_ultimo: number | null;
  custo_medio: number | null;
  /** preço de referência, por g ou un (usado até haver compra) — migração 0033 */
  custo_referencia?: number | null;
}

/** O que cada formato leva (farofa, vinagrete, arroz...). */
export interface ReceitaFormato {
  codigo: Formato;
  nome: string;
  descricao: string;
  receita: { insumo_id: string; insumo_nome: string; unidade: "g" | "unidade"; quantidade: number }[];
}

export interface LinhaReceita {
  item_id: string;
  insumo_id: string;
  quantidade: number;
}

export interface ConfigCustos {
  extra_por_espeto: number;
  carvao_por_dia: number;
  margem_pct: number;
}

/** Compra digitada no preparo: quanto veio (g ou un), quanto pagou e a perda. */
export interface CompraDia {
  quantidade: number;
  valor_total: number;
  perda_pct: number;
}

/** No preparo do dia, conta-se os espetos (sabores e pão de alho); os acompanhamentos vão em kg. */
export const CATEGORIAS_PREPARO: Categoria[] = ["espetinhos"];

const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Parte que sobra depois da perda (5 kg com 10% de perda = 4,5 kg). */
export const quantidadeUtil = (quantidade: number, perdaPct: number) => n(quantidade) * (1 - Math.min(Math.max(n(perdaPct), 0), 99) / 100);

/** Quanto custa 1 g (ou 1 un) do insumo: pela compra do dia, se houver; senão pelo último preço pago. */
export function custoDoInsumo(insumo: InsumoCusto, compra?: CompraDia | null): number | null {
  if (compra && n(compra.quantidade) > 0 && n(compra.valor_total) > 0) {
    return n(compra.valor_total) / quantidadeUtil(compra.quantidade, compra.perda_pct);
  }
  const ultimo = insumo.custo_ultimo ?? insumo.custo_medio ?? insumo.custo_referencia;
  return ultimo === null || ultimo === undefined ? null : n(ultimo);
}

export interface CustoItem {
  /** carne, ingredientes e descartáveis da receita */
  insumos: number;
  /** palito, tempero, embalagem (só espetinhos) */
  extra: number;
  /** carvão do dia dividido pelos espetinhos (só espetinhos) */
  carvao: number;
  total: number;
  semReceita: boolean;
  /** insumos da receita que ainda não têm preço */
  semPreco: string[];
}

export function custoDoItem(
  item: Pick<ItemCardapio, "id" | "categoria">,
  receitas: LinhaReceita[],
  insumos: InsumoCusto[],
  config: ConfigCustos,
  espetosNoDia: number,
  compras: Record<string, CompraDia | undefined> = {},
): CustoItem {
  const linhas = receitas.filter((r) => r.item_id === item.id);
  let custoInsumos = 0;
  const semPreco: string[] = [];
  for (const r of linhas) {
    const ins = insumos.find((i) => i.id === r.insumo_id);
    if (!ins) continue;
    const c = custoDoInsumo(ins, compras[ins.id]);
    if (c === null) semPreco.push(ins.nome);
    else custoInsumos += c * n(r.quantidade);
  }
  const espeto = item.categoria === "espetinhos";
  const extra = espeto ? n(config.extra_por_espeto) : 0;
  const carvao = espeto && espetosNoDia > 0 ? n(config.carvao_por_dia) / espetosNoDia : 0;
  return { insumos: custoInsumos, extra, carvao, total: custoInsumos + extra + carvao, semReceita: !linhas.length, semPreco };
}

/** Custo do que o formato leva (sem o espeto). */
export function custoDoFormato(formato: Formato, formatos: ReceitaFormato[], insumos: InsumoCusto[], compras: Record<string, CompraDia | undefined> = {}) {
  const f = formatos.find((x) => x.codigo === formato);
  let total = 0;
  const semPreco: string[] = [];
  for (const r of f?.receita ?? []) {
    const ins = insumos.find((i) => i.id === r.insumo_id);
    if (!ins) continue;
    const c = custoDoInsumo(ins, compras[ins.id]);
    if (c === null) semPreco.push(ins.nome);
    else total += c * n(r.quantidade);
  }
  return { total, semPreco };
}

/** Custo de um sabor num formato = espeto (carne, palito, extra, carvão) + o que o formato leva. */
export function custoNoFormato(
  item: Pick<ItemCardapio, "id" | "categoria">,
  formato: Formato,
  receitas: LinhaReceita[],
  formatos: ReceitaFormato[],
  insumos: InsumoCusto[],
  config: ConfigCustos,
  espetosNoDia: number,
): number {
  return custoDoItem(item, receitas, insumos, config, espetosNoDia).total + custoDoFormato(formato, formatos, insumos).total;
}

/** Custo médio da comida de um combo (espetos pela média dos sabores; bebidas ficam de fora: são da DEU SEDE!). */
export function custoDoCombo(
  combo: ItemCardapio,
  itens: ItemCardapio[],
  receitas: LinhaReceita[],
  formatos: ReceitaFormato[],
  insumos: InsumoCusto[],
  config: ConfigCustos,
  espetosNoDia: number,
): { comida: number; bebidas: number } {
  const sabores = itens.filter((i) => i.formatos);
  let comida = 0;
  let bebidas = 0;
  for (const p of combo.composicao ?? []) {
    if (p.tipo === "bebida") bebidas += p.quantidade;
    else if (p.tipo === "item") {
      const it = itens.find((i) => i.id === p.item_id);
      if (it) comida += custoDoItem(it, receitas, insumos, config, espetosNoDia).total * p.quantidade;
    } else if (sabores.length) {
      const f: Formato = p.formato === "coberto" ? "coberto_alho" : p.formato;
      const media = sabores.reduce((s, sb) => s + custoNoFormato(sb, f, receitas, formatos, insumos, config, espetosNoDia), 0) / sabores.length;
      comida += media * p.quantidade;
    }
  }
  return { comida, bebidas };
}

export const FORMATOS_PRECO: { valor: Formato; campo: "preco" | "preco_simples" | "preco_jantinha" | "preco_coberto"; rotulo: string }[] = [
  { valor: "adicional", campo: "preco", rotulo: "Só o espeto" },
  { valor: "simples", campo: "preco_simples", rotulo: "Simples" },
  { valor: "jantinha", campo: "preco_jantinha", rotulo: "Jantinha" },
  { valor: "coberto_alho", campo: "preco_coberto", rotulo: "Coberto" },
];
export const nomeFormato = (f: Formato) => FORMATOS.find((x) => x.valor === f)?.rotulo ?? f;

/** Preço que dá a margem pedida (margem sobre o preço de venda), arredondado para cima de R$ 0,50 em R$ 0,50. */
export function precoSugerido(custo: number, margemPct: number): number {
  if (!(custo > 0)) return 0;
  const m = Math.min(Math.max(n(margemPct), 0), 99) / 100;
  const bruto = custo / (1 - m);
  return Math.ceil(Math.round(bruto * 1000) / 500) / 2;
}

/** Margem (sobre o preço) que um preço dá para um custo. */
export const margemDoPreco = (preco: number, custo: number) => (preco > 0 ? ((preco - custo) / preco) * 100 : 0);

export interface LinhaPlano {
  item: ItemCardapio;
  quantidade: number;
  custo: CustoItem;
  custoTotal: number;
  receita: number;
  lucro: number;
}

export interface NecessidadeInsumo {
  insumo: InsumoCusto;
  /** quanto as receitas pedem para o preparo */
  precisa: number;
  /** saldo do estoque + o que foi comprado agora (sem a perda) */
  disponivel: number;
  falta: number;
  custoUnitario: number | null;
}

export interface LinhaAcompanhamento {
  insumo: InsumoCusto;
  quantidade: number;
  custoUnitario: number | null;
}

export interface Plano {
  linhas: LinhaPlano[];
  acompanhamentos: LinhaAcompanhamento[];
  custoAcompanhamentos: number;
  necessidades: NecessidadeInsumo[];
  espetos: number;
  custoTotal: number;
  custoInsumos: number;
  custoExtras: number;
  carvao: number;
  receita: number;
  lucro: number;
  semReceita: string[];
  semPreco: string[];
}

export function planejarPreparo(
  itens: ItemCardapio[],
  quantidades: Record<string, number>,
  receitas: LinhaReceita[],
  insumos: InsumoCusto[],
  config: ConfigCustos,
  compras: Record<string, CompraDia | undefined> = {},
  /** acompanhamentos que vou preparar: insumo -> g (ou un) */
  acompanhamentos: Record<string, number> = {},
): Plano {
  const escolhidos = itens.filter((i) => CATEGORIAS_PREPARO.includes(i.categoria) && n(quantidades[i.id]) > 0);
  const espetos = escolhidos.filter((i) => i.categoria === "espetinhos").reduce((s, i) => s + n(quantidades[i.id]), 0);
  const linhas: LinhaPlano[] = escolhidos.map((item) => {
    const quantidade = n(quantidades[item.id]);
    const custo = custoDoItem(item, receitas, insumos, config, espetos, compras);
    const receita = n(item.preco_simples ?? item.preco) * quantidade;
    return { item, quantidade, custo, custoTotal: custo.total * quantidade, receita, lucro: receita - custo.total * quantidade };
  });

  const precisa = new Map<string, number>();
  for (const l of linhas)
    for (const r of receitas.filter((r) => r.item_id === l.item.id)) precisa.set(r.insumo_id, (precisa.get(r.insumo_id) ?? 0) + n(r.quantidade) * l.quantidade);
  let custoAcomp = 0;
  const acompLinhas: LinhaAcompanhamento[] = [];
  for (const [id, q] of Object.entries(acompanhamentos)) {
    if (!(n(q) > 0)) continue;
    const insumo = insumos.find((i) => i.id === id);
    if (!insumo) continue;
    precisa.set(id, (precisa.get(id) ?? 0) + n(q));
    const c = custoDoInsumo(insumo, compras[id]);
    custoAcomp += (c ?? 0) * n(q);
    acompLinhas.push({ insumo, quantidade: n(q), custoUnitario: c });
  }
  const necessidades: NecessidadeInsumo[] = [];
  for (const [id, q] of precisa) {
    const insumo = insumos.find((i) => i.id === id);
    if (!insumo) continue;
    const compra = compras[id];
    const disponivel = Math.max(n(insumo.saldo), 0) + (compra && n(compra.quantidade) > 0 ? quantidadeUtil(compra.quantidade, compra.perda_pct) : 0);
    necessidades.push({ insumo, precisa: q, disponivel, falta: Math.max(q - disponivel, 0), custoUnitario: custoDoInsumo(insumo, compra) });
  }
  necessidades.sort((a, b) => ordemTipo(a.insumo.tipo) - ordemTipo(b.insumo.tipo) || a.insumo.nome.localeCompare(b.insumo.nome));

  const soma = (f: (l: LinhaPlano) => number) => linhas.reduce((s, l) => s + f(l), 0);
  const custoTotal = soma((l) => l.custoTotal) + custoAcomp;
  const receita = soma((l) => l.receita);
  return {
    linhas,
    acompanhamentos: acompLinhas,
    custoAcompanhamentos: custoAcomp,
    necessidades,
    espetos,
    custoTotal,
    custoInsumos: soma((l) => l.custo.insumos * l.quantidade),
    custoExtras: soma((l) => l.custo.extra * l.quantidade),
    carvao: soma((l) => l.custo.carvao * l.quantidade),
    receita,
    lucro: receita - custoTotal,
    semReceita: linhas.filter((l) => l.custo.semReceita).map((l) => l.item.nome),
    semPreco: [...new Set([...linhas.flatMap((l) => l.custo.semPreco), ...acompLinhas.filter((a) => a.custoUnitario === null).map((a) => a.insumo.nome)])],
  };
}

const ordemTipo = (t: TipoInsumo) => (t === "carne" ? 0 : t === "ingrediente" ? 1 : 2);

/** Mostra a quantidade como o usuário pensa: kg para peso, "un" para unidades. */
export function formatarQuantidade(q: number, unidade: "g" | "unidade"): string {
  const f = (v: number, casas: number) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: casas }).format(v);
  if (unidade === "unidade") return `${f(q, 2)} un`;
  return Math.abs(q) >= 1000 ? `${f(q / 1000, 3)} kg` : `${f(q, 0)} g`;
}

/** Preço por kg (peso) ou por unidade, a partir do custo por g/un. */
export const precoPorKgOuUn = (custo: number, unidade: "g" | "unidade") => (unidade === "g" ? custo * 1000 : custo);

export interface PreparoSalvo {
  id: string;
  dia: string;
  itens: { item_id: string; nome: string; categoria: Categoria; quantidade: number; custo_unitario: number; preco_venda: number }[];
  compras: { insumo_id: string; nome: string; unidade: "g" | "unidade"; quantidade_comprada: number; quantidade_util: number; valor_total: number; perda_pct: number }[];
  /** acompanhamentos preparados (0033) */
  insumos?: { insumo_id: string; nome: string; unidade: "g" | "unidade"; quantidade: number; custo_unitario: number }[];
  custo_total: number;
  receita_prevista: number;
  extra_por_espeto: number;
  carvao: number;
  observacoes: string;
  criado_em: string;
}

export interface DiaDePreparo {
  dia: string;
  preparos: PreparoSalvo[];
  custoTotal: number;
  receitaPrevista: number;
  itens: { item_id: string; nome: string; preparado: number; vendido: number; sobra: number; custoUnitario: number; custoParado: number }[];
  compras: { insumo_id: string; nome: string; unidade: "g" | "unidade"; precoUtil: number; precoAnterior: number | null }[];
  /** acompanhamentos: preparado × consumido pelas vendas */
  acompanhamentos: { insumo_id: string; nome: string; unidade: "g" | "unidade"; preparado: number; consumido: number; sobra: number; custoParado: number }[];
}

/** Junta os preparos por dia e compara com o que foi vendido no PDV naquele dia. */
export function historicoPorDia(
  preparos: PreparoSalvo[],
  vendidos: { dia: string; item_id: string; quantidade: number }[],
  consumo: { dia: string; insumo_id: string; quantidade: number }[] = [],
): DiaDePreparo[] {
  const porDia = new Map<string, PreparoSalvo[]>();
  for (const p of preparos) porDia.set(p.dia, [...(porDia.get(p.dia) ?? []), p]);
  const dias = [...porDia.keys()].sort((a, b) => b.localeCompare(a));
  // preço útil de cada compra, do mais antigo para o mais novo, para mostrar a variação
  const comprasEmOrdem = [...preparos]
    .sort((a, b) => a.dia.localeCompare(b.dia) || a.criado_em.localeCompare(b.criado_em))
    .flatMap((p) => p.compras.map((c) => ({ preparo: p.id, ...c, precoUtil: n(c.valor_total) / Math.max(n(c.quantidade_util), 0.0001) })));
  return dias.map((dia) => {
    const ps = porDia.get(dia)!;
    const mapa = new Map<string, { item_id: string; nome: string; preparado: number; custo: number }>();
    for (const p of ps)
      for (const it of p.itens) {
        const a = mapa.get(it.item_id) ?? { item_id: it.item_id, nome: it.nome, preparado: 0, custo: 0 };
        a.preparado += n(it.quantidade);
        a.custo += n(it.quantidade) * n(it.custo_unitario);
        mapa.set(it.item_id, a);
      }
    const itens = [...mapa.values()].map((a) => {
      const vendido = vendidos.filter((v) => v.dia === dia && v.item_id === a.item_id).reduce((s, v) => s + n(v.quantidade), 0);
      const custoUnitario = a.preparado ? a.custo / a.preparado : 0;
      const sobra = a.preparado - vendido;
      return { item_id: a.item_id, nome: a.nome, preparado: a.preparado, vendido, sobra, custoUnitario, custoParado: Math.max(sobra, 0) * custoUnitario };
    });
    const ids = new Set(ps.map((p) => p.id));
    const compras = comprasEmOrdem
      .filter((c) => ids.has(c.preparo))
      .map((c) => {
        const anteriores = comprasEmOrdem.slice(0, comprasEmOrdem.indexOf(c)).filter((x) => x.insumo_id === c.insumo_id);
        const anterior = anteriores.length ? anteriores[anteriores.length - 1].precoUtil : null;
        return { insumo_id: c.insumo_id, nome: c.nome, unidade: c.unidade, precoUtil: c.precoUtil, precoAnterior: anterior };
      });
    const acomp = new Map<string, { insumo_id: string; nome: string; unidade: "g" | "unidade"; preparado: number; custo: number }>();
    for (const p of ps)
      for (const a of p.insumos ?? []) {
        const x = acomp.get(a.insumo_id) ?? { insumo_id: a.insumo_id, nome: a.nome, unidade: a.unidade, preparado: 0, custo: 0 };
        x.preparado += n(a.quantidade);
        x.custo += n(a.quantidade) * n(a.custo_unitario);
        acomp.set(a.insumo_id, x);
      }
    const acompanhamentos = [...acomp.values()].map((a) => {
      const consumido = consumo.filter((c) => c.dia === dia && c.insumo_id === a.insumo_id).reduce((s, c) => s + n(c.quantidade), 0);
      const sobra = a.preparado - consumido;
      const cu = a.preparado ? a.custo / a.preparado : 0;
      return { insumo_id: a.insumo_id, nome: a.nome, unidade: a.unidade, preparado: a.preparado, consumido, sobra, custoParado: Math.max(sobra, 0) * cu };
    });
    return {
      dia,
      preparos: ps,
      acompanhamentos,
      custoTotal: ps.reduce((s, p) => s + n(p.custo_total), 0),
      receitaPrevista: ps.reduce((s, p) => s + n(p.receita_prevista), 0),
      itens,
      compras,
    };
  });
}

/** Itens cuja receita leva algum insumo do tipo "carne" (só esses vão para o preparo do dia). */
export function itensComCarne(receitas: LinhaReceita[], insumos: Pick<InsumoCusto, "id" | "tipo">[]): Set<string> {
  const carnes = new Set(insumos.filter((i) => i.tipo === "carne").map((i) => i.id));
  return new Set(receitas.filter((r) => carnes.has(r.insumo_id) && n(r.quantidade) > 0).map((r) => r.item_id));
}
