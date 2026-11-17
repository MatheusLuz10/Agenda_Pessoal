// COMPARAR PREÇOS (migração 0037): contas da comparação, sem tela.
// Preço atual = o último lançado para o produto naquele fornecedor.
// Tudo é comparado pelo PREÇO POR UNIDADE (fardo c/ 12 × caixa c/ 15).

export interface CpCategoria {
  id: string;
  nome: string;
}

export type FormaPagamento = "boleto" | "pix" | "dinheiro" | "cartao" | "transferencia" | "a_prazo";

export interface CpFornecedor {
  id: string;
  nome: string;
  cnpj: string | null;
  inscricao_estadual?: string | null;
  vendedor: string | null;
  telefone: string | null;
  whatsapp: string | null;
  email: string | null;
  cidade: string | null;
  uf: string | null;
  endereco: string | null;
  prazo_entrega_dias: number | null;
  pedido_minimo: number | null;
  formas_pagamento: FormaPagamento[];
  prazo_pagamento_dias: number | null;
  categorias: string[];
  observacoes: string | null;
  ativo: boolean;
}

export interface CpProduto {
  id: string;
  nome: string;
  categoria_id: string | null;
  observacoes: string | null;
  ativo: boolean;
}

export interface CpPreco {
  id: string;
  fornecedor_id: string;
  produto_id: string;
  embalagem: string;
  unidades: number;
  preco: number;
  preco_unitario: number;
  data: string;
  observacao: string | null;
  autor: string | null;
  criado_em: string;
}

export interface CpDados {
  categorias: CpCategoria[];
  fornecedores: CpFornecedor[];
  produtos: CpProduto[];
  precos: CpPreco[];
}

export const FORMAS: { valor: FormaPagamento; rotulo: string }[] = [
  { valor: "pix", rotulo: "Pix" },
  { valor: "boleto", rotulo: "Boleto" },
  { valor: "dinheiro", rotulo: "Dinheiro" },
  { valor: "cartao", rotulo: "Cartão" },
  { valor: "transferencia", rotulo: "Transferência" },
  { valor: "a_prazo", rotulo: "A prazo" },
];

export interface Filtros {
  categoriaProduto?: string;
  categoriaFornecedor?: string;
  /** vazio = todos */
  fornecedores?: string[];
  busca?: string;
  /** só produtos com preço em 2 ou mais fornecedores */
  soDoisOuMais?: boolean;
  variacao?: "todas" | "subiu" | "baixou";
}

export interface LinhaComparacao {
  produto: CpProduto;
  categoria: string | null;
  fornecedor: CpFornecedor;
  atual: CpPreco;
  anterior: CpPreco | null;
  /** menor e maior preço por unidade que ESTE fornecedor já cobrou */
  menorHistorico: number;
  maiorHistorico: number;
  /** % do preço atual sobre o anterior do mesmo fornecedor (null = primeiro preço) */
  variacaoAnterior: number | null;
  /** menor e maior preço por unidade hoje, entre os fornecedores comparados */
  menorMercado: number;
  maiorMercado: number;
  /** % acima do mais barato (0 = é o mais barato) */
  acimaDoMenor: number;
  maisBarato: boolean;
  /** quantos fornecedores têm preço para o produto (na comparação) */
  nFornecedores: number;
}

const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r1 = (v: number) => Math.round(v * 10) / 10;
export const unitario = (p: Pick<CpPreco, "preco" | "unidades" | "preco_unitario">) =>
  p.preco_unitario !== undefined && p.preco_unitario !== null ? n(p.preco_unitario) : n(p.preco) / Math.max(n(p.unidades), 1);

const maisNovo = (a: CpPreco, b: CpPreco) => b.data.localeCompare(a.data) || b.criado_em.localeCompare(a.criado_em);
const semAcento = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Monta a comparação com os filtros. */
export function compararPrecos(dados: CpDados, filtros: Filtros = {}): LinhaComparacao[] {
  const cats = new Map(dados.categorias.map((c) => [c.id, c.nome]));
  const fornAtivos = dados.fornecedores.filter(
    (f) =>
      f.ativo &&
      (!filtros.fornecedores?.length || filtros.fornecedores.includes(f.id)) &&
      (!filtros.categoriaFornecedor || f.categorias.includes(filtros.categoriaFornecedor)),
  );
  const fornIds = new Set(fornAtivos.map((f) => f.id));
  const busca = semAcento(filtros.busca?.trim() ?? "");
  const produtos = dados.produtos.filter(
    (p) => p.ativo && (!filtros.categoriaProduto || p.categoria_id === filtros.categoriaProduto) && (!busca || semAcento(p.nome).includes(busca)),
  );

  // preços por produto+fornecedor, do mais novo para o mais antigo
  const porPar = new Map<string, CpPreco[]>();
  for (const pr of dados.precos) {
    if (!fornIds.has(pr.fornecedor_id)) continue;
    const k = `${pr.produto_id}|${pr.fornecedor_id}`;
    porPar.set(k, [...(porPar.get(k) ?? []), pr]);
  }
  for (const lista of porPar.values()) lista.sort(maisNovo);

  const linhas: LinhaComparacao[] = [];
  for (const produto of produtos) {
    const doProduto = fornAtivos
      .map((f) => ({ f, lista: porPar.get(`${produto.id}|${f.id}`) ?? [] }))
      .filter((x) => x.lista.length > 0);
    if (!doProduto.length) continue;
    if (filtros.soDoisOuMais && doProduto.length < 2) continue;
    const atuais = doProduto.map((x) => unitario(x.lista[0]));
    const menorMercado = Math.min(...atuais);
    const maiorMercado = Math.max(...atuais);
    for (const { f, lista } of doProduto) {
      const atual = lista[0];
      const anterior = lista[1] ?? null;
      const u = unitario(atual);
      const hist = lista.map(unitario);
      const variacaoAnterior = anterior && unitario(anterior) > 0 ? r1(((u - unitario(anterior)) / unitario(anterior)) * 100) : null;
      linhas.push({
        produto,
        categoria: produto.categoria_id ? (cats.get(produto.categoria_id) ?? null) : null,
        fornecedor: f,
        atual,
        anterior,
        menorHistorico: Math.min(...hist),
        maiorHistorico: Math.max(...hist),
        variacaoAnterior,
        menorMercado,
        maiorMercado,
        acimaDoMenor: menorMercado > 0 ? r1(((u - menorMercado) / menorMercado) * 100) : 0,
        maisBarato: u === menorMercado,
        nFornecedores: doProduto.length,
      });
    }
  }

  const filtradas =
    filtros.variacao === "subiu"
      ? linhas.filter((l) => (l.variacaoAnterior ?? 0) > 0)
      : filtros.variacao === "baixou"
        ? linhas.filter((l) => (l.variacaoAnterior ?? 0) < 0)
        : linhas;
  return filtradas.sort((a, b) => a.produto.nome.localeCompare(b.produto.nome, "pt-BR") || unitario(a.atual) - unitario(b.atual));
}

/** Resumo: produtos comparados e quanto se economiza comprando sempre do mais barato (por unidade). */
export function resumoComparacao(linhas: LinhaComparacao[]) {
  const produtos = new Set(linhas.map((l) => l.produto.id));
  const comConcorrencia = new Set(linhas.filter((l) => l.nFornecedores >= 2).map((l) => l.produto.id));
  const subiram = linhas.filter((l) => (l.variacaoAnterior ?? 0) > 0).length;
  const baixaram = linhas.filter((l) => (l.variacaoAnterior ?? 0) < 0).length;
  const vencedores = new Map<string, number>();
  for (const l of linhas) if (l.maisBarato && l.nFornecedores >= 2) vencedores.set(l.fornecedor.nome, (vencedores.get(l.fornecedor.nome) ?? 0) + 1);
  return {
    produtos: produtos.size,
    comConcorrencia: comConcorrencia.size,
    subiram,
    baixaram,
    /** fornecedor que tem o menor preço em mais produtos */
    vencedores: [...vencedores.entries()].sort((a, b) => b[1] - a[1]),
  };
}

const moeda = (v: number, casas = 2) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: casas });
const pct = (v: number) => `${v > 0 ? "+" : ""}${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
const dataBR = (d: string) => d.slice(0, 10).split("-").reverse().join("/");
export const descreverEmbalagem = (p: Pick<CpPreco, "embalagem" | "unidades">) => (p.unidades > 1 ? `${p.embalagem} c/ ${p.unidades}` : p.embalagem);

/** Texto para conferir na tela e mandar no WhatsApp. */
export function textoComparacao(linhas: LinhaComparacao[], titulo = "Comparação de preços"): string {
  const out: string[] = [`*${titulo}*`, `${new Date().toLocaleDateString("pt-BR")}`, ""];
  let atual = "";
  for (const l of linhas) {
    if (l.produto.id !== atual) {
      if (atual) out.push("");
      atual = l.produto.id;
      out.push(`*${l.produto.nome}*${l.categoria ? ` (${l.categoria})` : ""}`);
    }
    const partes = [
      `${l.maisBarato && l.nFornecedores >= 2 ? "✅" : "•"} ${l.fornecedor.nome}: ${moeda(n(l.atual.preco))} ${descreverEmbalagem(l.atual)}`,
      `= ${moeda(unitario(l.atual), 4)}/un`,
    ];
    if (!l.maisBarato) partes.push(`(${pct(l.acimaDoMenor)} do mais barato)`);
    if (l.variacaoAnterior !== null && l.variacaoAnterior !== 0) partes.push(`[${l.variacaoAnterior > 0 ? "subiu" : "baixou"} ${pct(l.variacaoAnterior)}]`);
    out.push(partes.join(" "));
  }
  return out.join("\n");
}

/** Linhas para Excel/PDF (mesma ordem das colunas de COLUNAS_RELATORIO). */
export const COLUNAS_RELATORIO = [
  { titulo: "Produto" },
  { titulo: "Categoria" },
  { titulo: "Fornecedor" },
  { titulo: "Embalagem" },
  { titulo: "Preço", formato: "moeda" as const },
  { titulo: "Preço por unidade", formato: "moeda4" as const },
  { titulo: "Menor já cobrado (un)", formato: "moeda4" as const },
  { titulo: "Maior já cobrado (un)", formato: "moeda4" as const },
  { titulo: "Variação desde o anterior", formato: "percentual" as const },
  { titulo: "Acima do mais barato", formato: "percentual" as const },
  { titulo: "Mais barato?" },
  { titulo: "Atualizado em", formato: "data" as const },
];

export function linhasRelatorio(linhas: LinhaComparacao[]): (string | number | null)[][] {
  return linhas.map((l) => [
    l.produto.nome,
    l.categoria ?? "—",
    l.fornecedor.nome,
    descreverEmbalagem(l.atual),
    n(l.atual.preco),
    unitario(l.atual),
    l.menorHistorico,
    l.maiorHistorico,
    l.variacaoAnterior,
    l.nFornecedores >= 2 ? l.acimaDoMenor : null,
    l.nFornecedores >= 2 ? (l.maisBarato ? "Sim" : "Não") : "Único",
    l.atual.data,
  ]);
}

export { moeda as moedaCp, pct as pctCp, dataBR as dataCp };
