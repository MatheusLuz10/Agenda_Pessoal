import { contemBusca, dataBR, dataHoraBR, fimDoMes, hojeISO, inicioDoMes, moeda, somarDias } from "@/modules/deu-sede/domain/formatos";
import type { Relatorio, TabelaRelatorio } from "@/modules/deu-sede/exportar";

// Vendas e relatório do BRASEIRO (migração 0034): tipos, período, filtros e
// o que vai para o PDF/Excel. Sem tela aqui, para dar para testar.

export type StatusVenda = "concluida" | "cancelada";

export interface ItemVendaBr {
  id: string;
  nome: string;
  quantidade: number;
  preco_unitario: number;
  subtotal: number;
  formato: string | null;
  combo: { nome: string; quantidade: number }[];
}

export interface BebidasVendaBr {
  id: string;
  numero_formatado: string;
  total: number;
  status: StatusVenda;
  custo: number;
  itens: { nome: string; quantidade: number; subtotal: number }[];
}

export interface AlteracaoPagamento {
  em: string;
  de: string;
  para: string;
  por: string;
}

export interface VendaBr {
  id: string;
  numero: number;
  total: number;
  forma_pagamento: string;
  status: StatusVenda;
  criada_em: string;
  cancelada_em: string | null;
  motivo_cancelamento: string | null;
  alteracoes: AlteracaoPagamento[];
  vendedor: string;
  custo: number;
  itens: ItemVendaBr[];
  bebidas: BebidasVendaBr | null;
}

export interface ListaVendasBr {
  sem_acesso?: boolean;
  de?: string;
  ate?: string;
  itens: VendaBr[];
}

export interface ResumoRelatorioBr {
  total: number;
  comandas: number;
  ticket_medio: number;
  custo: number;
  canceladas: number;
  total_cancelado: number;
  espetos: number;
  bebidas_total: number;
  bebidas_custo: number;
  bebidas_vendas: number;
  desperdicio: number;
  consumo_proprio: number;
  gastos: number;
  compras: number;
  lucro_bruto: number;
  lucro: number;
}

export interface RelatorioBr {
  sem_acesso?: boolean;
  de: string;
  ate: string;
  resumo: ResumoRelatorioBr;
  por_dia: { dia: string; comandas: number; total: number; custo: number }[];
  por_forma: { forma: string; comandas: number; total: number }[];
  por_hora: { hora: number; comandas: number; total: number }[];
  por_dia_semana: { dia_semana: number; comandas: number; total: number; dias: number }[];
  por_item: { nome: string; categoria: string; quantidade: number; em_combos: number; receita: number }[];
  por_formato: { formato: string; nome: string; ordem: number; quantidade: number; em_combos: number; receita: number }[];
  por_categoria: { categoria: string; quantidade: number; receita: number }[];
  bebidas: { nome: string; unidades: number; total: number }[];
  gastos: { categoria: string; total: number; quantidade: number }[];
}

// ---------- Período

export type AtalhoBr = "hoje" | "ontem" | "7dias" | "mes" | "mes_passado" | "personalizado";

export interface PeriodoBr {
  atalho: AtalhoBr;
  de: string;
  ate: string;
}

export const ATALHOS_PERIODO: { valor: AtalhoBr; rotulo: string }[] = [
  { valor: "hoje", rotulo: "Hoje" },
  { valor: "ontem", rotulo: "Ontem" },
  { valor: "7dias", rotulo: "7 dias" },
  { valor: "mes", rotulo: "Este mês" },
  { valor: "mes_passado", rotulo: "Mês passado" },
  { valor: "personalizado", rotulo: "Outro" },
];

export function periodoBraseiro(atalho: AtalhoBr, atual?: PeriodoBr, hoje = hojeISO()): PeriodoBr {
  switch (atalho) {
    case "hoje":
      return { atalho, de: hoje, ate: hoje };
    case "ontem": {
      const ontem = somarDias(hoje, -1);
      return { atalho, de: ontem, ate: ontem };
    }
    case "7dias":
      return { atalho, de: somarDias(hoje, -6), ate: hoje };
    case "mes":
      return { atalho, de: inicioDoMes(hoje), ate: hoje };
    case "mes_passado":
      return { atalho, de: inicioDoMes(hoje, -1), ate: fimDoMes(inicioDoMes(hoje, -1)) };
    default:
      return { atalho: "personalizado", de: atual?.de ?? hoje, ate: atual?.ate ?? hoje };
  }
}

export const descreverPeriodo = (p: { de: string; ate: string }) => (p.de === p.ate ? dataBR(p.de) : `${dataBR(p.de)} a ${dataBR(p.ate)}`);

// ---------- Rótulos

/** Cartão no PDV do Braseiro grava "debito"; crédito antigo também é cartão. */
export type GrupoForma = "dinheiro" | "cartao" | "pix" | "outro";

export const FORMAS_BR: { valor: GrupoForma; rotulo: string; grava: string }[] = [
  { valor: "dinheiro", rotulo: "Dinheiro", grava: "dinheiro" },
  { valor: "cartao", rotulo: "Cartão", grava: "debito" },
  { valor: "pix", rotulo: "Pix", grava: "pix" },
  { valor: "outro", rotulo: "Outro", grava: "outro" },
];

export function grupoForma(forma: string): GrupoForma {
  if (forma === "debito" || forma === "credito") return "cartao";
  if (forma === "dinheiro" || forma === "pix") return forma;
  return "outro";
}

export const rotuloForma = (forma: string) => FORMAS_BR.find((f) => f.valor === grupoForma(forma))!.rotulo;

export const ROTULO_CATEGORIA: Record<string, string> = {
  espetinhos: "Espetinhos",
  acompanhamentos: "Acompanhamentos",
  combos: "Combos",
  bebidas: "Bebidas",
  outros: "Itens que saíram do cardápio",
};

export const ROTULO_GASTO: Record<string, string> = {
  carvao: "Carvão",
  gas: "Gás",
  transporte: "Transporte",
  manutencao: "Manutenção",
  energia: "Energia",
  outros: "Outros",
};

export const DIAS_SEMANA = ["", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

export const numeroComanda = (n: number) => `#${String(n).padStart(3, "0")}`;

/** Dinheiro, Cartão (débito + crédito), Pix e Outro, nessa ordem; sem formas zeradas. */
export function agruparFormas(porForma: RelatorioBr["por_forma"]) {
  return FORMAS_BR.map((f) => {
    const linhas = porForma.filter((x) => grupoForma(x.forma) === f.valor);
    return { forma: f.valor, rotulo: f.rotulo, comandas: linhas.reduce((s, x) => s + Number(x.comandas), 0), total: linhas.reduce((s, x) => s + Number(x.total), 0) };
  }).filter((f) => f.comandas > 0);
}

// ---------- Lista de vendas

export interface FiltroVendas {
  busca: string;
  status: "todas" | StatusVenda;
  forma: "" | GrupoForma;
}

export function filtrarVendas(vendas: VendaBr[], f: FiltroVendas): VendaBr[] {
  const busca = f.busca.trim().replace(/^#/, "");
  const ehNumero = /^\d+$/.test(busca);
  return vendas.filter(
    (v) =>
      (f.status === "todas" || v.status === f.status) &&
      (!f.forma || grupoForma(v.forma_pagamento) === f.forma) &&
      (!busca ||
        (ehNumero && Number(busca) === Number(v.numero)) ||
        contemBusca(
          busca,
          v.vendedor,
          v.motivo_cancelamento,
          rotuloForma(v.forma_pagamento),
          ...v.itens.flatMap((i) => [i.nome, ...i.combo.map((c) => c.nome)]),
          ...(v.bebidas?.itens.map((b) => b.nome) ?? []),
        )),
  );
}

export function resumirVendas(vendas: VendaBr[]) {
  const ok = vendas.filter((v) => v.status === "concluida");
  const canceladas = vendas.filter((v) => v.status === "cancelada");
  const total = ok.reduce((s, v) => s + Number(v.total), 0);
  return {
    total,
    comandas: ok.length,
    ticket_medio: ok.length ? total / ok.length : 0,
    custo: ok.reduce((s, v) => s + Number(v.custo), 0),
    bebidas: ok.reduce((s, v) => s + (v.bebidas?.status === "concluida" ? Number(v.bebidas.total) : 0), 0),
    canceladas: canceladas.length,
    total_cancelado: canceladas.reduce((s, v) => s + Number(v.total), 0),
  };
}

/** "2× Carne bovina · Jantinha completa, 1× Casal" */
export function descreverItens(v: VendaBr): string {
  return v.itens.map((i) => `${Number(i.quantidade)}× ${i.nome}`).join(", ");
}

// ---------- Gráficos

/** Topo "redondo" do eixo (1, 2, 2,5, 5 ou 10 × potência de 10). */
export function topoDoEixo(max: number): number {
  if (!(max > 0)) return 1;
  const pot = 10 ** Math.floor(Math.log10(max));
  const n = Math.round((max / pot) * 1e9) / 1e9;
  const passo = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return passo * pot;
}

/** De quantas em quantas colunas escrever o nome no eixo, para não encavalar. */
export function passoDoEixo(n: number): number {
  return n <= 8 ? 1 : n <= 14 ? 2 : Math.ceil(n / 7);
}

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const SEMANA_CURTA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** Colunas por dia; num período longo (mais de 62 dias), por mês. */
export function colunasPorDia(porDia: RelatorioBr["por_dia"]) {
  const comandas = (n: number) => `${n} ${n === 1 ? "comanda" : "comandas"}`;
  if (porDia.length > 62) {
    const meses = new Map<string, { total: number; comandas: number }>();
    for (const d of porDia) {
      const m = d.dia.slice(0, 7);
      const atual = meses.get(m) ?? { total: 0, comandas: 0 };
      atual.total += Number(d.total);
      atual.comandas += Number(d.comandas);
      meses.set(m, atual);
    }
    return {
      porMes: true,
      colunas: [...meses].map(([m, x]) => {
        const rotulo = `${MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;
        return { chave: m, rotulo, eixo: rotulo, valor: x.total, detalhe: comandas(x.comandas) };
      }),
    };
  }
  return {
    porMes: false,
    colunas: porDia.map((d) => {
      const [y, m, dd] = d.dia.split("-").map(Number);
      const semana = SEMANA_CURTA[new Date(y, m - 1, dd).getDay()];
      return { chave: d.dia, rotulo: `${semana}, ${dataBR(d.dia).slice(0, 5)}`, eixo: dataBR(d.dia).slice(0, 5), valor: Number(d.total), detalhe: comandas(Number(d.comandas)) };
    }),
  };
}

/** Colunas por horário, sem buracos entre o primeiro e o último horário com venda. */
export function colunasPorHora(porHora: RelatorioBr["por_hora"]) {
  if (porHora.length === 0) return [];
  const horas = porHora.map((h) => Number(h.hora));
  const de = Math.min(...horas);
  const ate = Math.max(...horas);
  return Array.from({ length: ate - de + 1 }, (_, k) => {
    const hora = de + k;
    const h = porHora.find((x) => Number(x.hora) === hora);
    const n = Number(h?.comandas ?? 0);
    const hh = `${String(hora).padStart(2, "0")}h`;
    return { chave: hh, rotulo: `${hh} às ${String(hora + 1).padStart(2, "0")}h`, eixo: hh, valor: Number(h?.total ?? 0), detalhe: `${n} ${n === 1 ? "comanda" : "comandas"}` };
  });
}

// ---------- PDF / Excel

const BASE = { empresa: "BRASEIRO", subtitulo: "Espetinhos na brasa", filtros: [] as string[] };

export function exportarListaVendas(vendas: VendaBr[], periodo: { de: string; ate: string }, filtros: string[] = []): Relatorio {
  const r = resumirVendas(vendas);
  return {
    ...BASE,
    filtros,
    titulo: "Vendas do Braseiro",
    periodo: descreverPeriodo(periodo),
    resumo: [
      ["Vendido", moeda(r.total)],
      ["Comandas concluídas", String(r.comandas)],
      ["Ticket médio", moeda(r.ticket_medio)],
      ["Bebidas vendidas junto (DEU SEDE!)", moeda(r.bebidas)],
      ["Canceladas", `${r.canceladas} · ${moeda(r.total_cancelado)}`],
    ],
    tabelas: [
      {
        titulo: "Comandas",
        colunas: [
          { titulo: "Comanda" },
          { titulo: "Data e hora" },
          { titulo: "Pagamento" },
          { titulo: "Situação" },
          { titulo: "Itens" },
          { titulo: "Vendido", formato: "moeda" },
          { titulo: "Custo", formato: "moeda" },
          { titulo: "Bebidas (DEU SEDE!)", formato: "moeda" },
          { titulo: "Vendedor" },
          { titulo: "Motivo do cancelamento" },
        ],
        linhas: vendas.map((v) => [
          numeroComanda(v.numero),
          dataHoraBR(v.criada_em),
          rotuloForma(v.forma_pagamento),
          v.status === "concluida" ? "Concluída" : "Cancelada",
          descreverItens(v),
          Number(v.total),
          Number(v.custo),
          v.bebidas ? Number(v.bebidas.total) : null,
          v.vendedor || null,
          v.motivo_cancelamento,
        ]),
        totais: ["Total (concluídas)", null, null, null, null, r.total, r.custo, r.bebidas, null, null],
      },
    ],
  };
}

export function exportarRelatorio(rel: RelatorioBr): Relatorio {
  const s = rel.resumo;
  const pct = (v: number) => (Number(s.total) > 0 ? Math.round((Number(v) / Number(s.total)) * 1000) / 10 : 0);
  const formas = agruparFormas(rel.por_forma);
  const dias = rel.por_dia.filter((d) => Number(d.comandas) > 0);
  const tabelas: TabelaRelatorio[] = [
      {
        titulo: "Vendas por dia",
        colunas: [{ titulo: "Dia", formato: "data" }, { titulo: "Comandas", formato: "numero" }, { titulo: "Vendido", formato: "moeda" }, { titulo: "Custo", formato: "moeda" }, { titulo: "Lucro bruto", formato: "moeda" }],
        linhas: dias.map((d) => [d.dia, Number(d.comandas), Number(d.total), Number(d.custo), Number(d.total) - Number(d.custo)]),
        totais: ["Total", Number(s.comandas), Number(s.total), Number(s.custo), Number(s.lucro_bruto)],
      },
      {
        titulo: "Por forma de pagamento",
        colunas: [{ titulo: "Forma" }, { titulo: "Comandas", formato: "numero" }, { titulo: "Vendido", formato: "moeda" }, { titulo: "Parte do total (%)", formato: "numero" }],
        linhas: formas.map((f) => [f.rotulo, f.comandas, f.total, pct(f.total)]),
        totais: ["Total", Number(s.comandas), Number(s.total), Number(s.total) > 0 ? 100 : 0],
      },
      {
        titulo: "Por item",
        colunas: [{ titulo: "Item" }, { titulo: "Categoria" }, { titulo: "Vendidos", formato: "numero" }, { titulo: "Nos combos", formato: "numero" }, { titulo: "Vendido", formato: "moeda" }, { titulo: "Parte do total (%)", formato: "numero" }],
        linhas: rel.por_item.map((i) => [i.nome, ROTULO_CATEGORIA[i.categoria] ?? i.categoria, Number(i.quantidade), Number(i.em_combos), Number(i.receita), pct(i.receita)]),
        totais: ["Total", null, rel.por_item.reduce((a, i) => a + Number(i.quantidade), 0), rel.por_item.reduce((a, i) => a + Number(i.em_combos), 0), Number(s.total), null],
      },
      {
        titulo: "Por formato",
        colunas: [{ titulo: "Formato" }, { titulo: "Vendidos", formato: "numero" }, { titulo: "Nos combos", formato: "numero" }, { titulo: "Vendido", formato: "moeda" }],
        linhas: rel.por_formato.map((f) => [f.nome, Number(f.quantidade), Number(f.em_combos), Number(f.receita)]),
      },
      {
        titulo: "Por horário",
        colunas: [{ titulo: "Horário" }, { titulo: "Comandas", formato: "numero" }, { titulo: "Vendido", formato: "moeda" }],
        linhas: rel.por_hora.map((h) => [`${String(h.hora).padStart(2, "0")}h`, Number(h.comandas), Number(h.total)]),
      },
      {
        titulo: "Por dia da semana",
        colunas: [{ titulo: "Dia" }, { titulo: "Dias com venda", formato: "numero" }, { titulo: "Comandas", formato: "numero" }, { titulo: "Vendido", formato: "moeda" }, { titulo: "Média por dia", formato: "moeda" }],
        linhas: rel.por_dia_semana.map((d) => [DIAS_SEMANA[d.dia_semana], Number(d.dias), Number(d.comandas), Number(d.total), Number(d.dias) ? Number(d.total) / Number(d.dias) : 0]),
      },
      {
        titulo: "Bebidas vendidas no churrasquinho (DEU SEDE!)",
        colunas: [{ titulo: "Bebida" }, { titulo: "Unidades", formato: "numero" }, { titulo: "Vendido", formato: "moeda" }],
        linhas: rel.bebidas.map((b) => [b.nome, Number(b.unidades), Number(b.total)]),
        totais: ["Total", rel.bebidas.reduce((a, b) => a + Number(b.unidades), 0), Number(s.bebidas_total)],
      },
      {
        titulo: "Gastos operacionais",
        colunas: [{ titulo: "Categoria" }, { titulo: "Lançamentos", formato: "numero" }, { titulo: "Valor", formato: "moeda" }],
        linhas: rel.gastos.map((g) => [ROTULO_GASTO[g.categoria] ?? g.categoria, Number(g.quantidade), Number(g.total)]),
        totais: ["Total", rel.gastos.reduce((a, g) => a + Number(g.quantidade), 0), Number(s.gastos)],
      },
  ];
  return {
    ...BASE,
    titulo: "Relatório do Braseiro",
    periodo: descreverPeriodo(rel),
    resumo: [
      ["Vendido", moeda(s.total)],
      ["Comandas", String(s.comandas)],
      ["Ticket médio", moeda(s.ticket_medio)],
      ["Espetos vendidos (com os dos combos)", String(Number(s.espetos))],
      ["Custo dos itens vendidos", moeda(s.custo)],
      ["Lucro bruto", moeda(s.lucro_bruto)],
      ["Gastos operacionais", moeda(s.gastos)],
      ["Desperdício", moeda(s.desperdicio)],
      ["Consumo próprio", moeda(s.consumo_proprio)],
      ["Lucro estimado", moeda(s.lucro)],
      ["Compras de insumos", moeda(s.compras)],
      ["Bebidas vendidas no churrasquinho (vão para a DEU SEDE!)", moeda(s.bebidas_total)],
      ["Canceladas", `${s.canceladas} · ${moeda(s.total_cancelado)}`],
    ],
    tabelas: tabelas.filter((t) => t.linhas.length > 0),
  };
}
