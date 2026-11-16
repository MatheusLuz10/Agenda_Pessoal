import { describe, expect, it } from "vitest";
import {
  agruparFormas,
  colunasPorDia,
  colunasPorHora,
  exportarListaVendas,
  exportarRelatorio,
  filtrarVendas,
  passoDoEixo,
  periodoBraseiro,
  resumirVendas,
  rotuloForma,
  topoDoEixo,
  type RelatorioBr,
  type VendaBr,
} from "@/modules/braseiro/vendasRelatorio";

const venda = (x: Partial<VendaBr>): VendaBr => ({
  id: crypto.randomUUID(),
  numero: 1,
  total: 10,
  forma_pagamento: "dinheiro",
  status: "concluida",
  criada_em: "2026-11-15T22:30:00Z",
  cancelada_em: null,
  motivo_cancelamento: null,
  alteracoes: [],
  vendedor: "Matheus",
  custo: 4,
  itens: [{ id: "a", nome: "Carne bovina · Espetinho simples", quantidade: 1, preco_unitario: 10, subtotal: 10, formato: "simples", combo: [] }],
  bebidas: null,
  ...x,
});

describe("período do Braseiro", () => {
  it("atalhos a partir de hoje", () => {
    expect(periodoBraseiro("hoje", undefined, "2026-11-16")).toEqual({ atalho: "hoje", de: "2026-11-16", ate: "2026-11-16" });
    expect(periodoBraseiro("ontem", undefined, "2026-11-01")).toEqual({ atalho: "ontem", de: "2026-10-31", ate: "2026-10-31" });
    expect(periodoBraseiro("7dias", undefined, "2026-11-16")).toEqual({ atalho: "7dias", de: "2026-11-10", ate: "2026-11-16" });
    expect(periodoBraseiro("mes", undefined, "2026-11-16")).toEqual({ atalho: "mes", de: "2026-11-01", ate: "2026-11-16" });
    expect(periodoBraseiro("mes_passado", undefined, "2026-03-10")).toEqual({ atalho: "mes_passado", de: "2026-02-01", ate: "2026-02-28" });
  });
  it("'Outro' mantém as datas que já estavam", () => {
    expect(periodoBraseiro("personalizado", { atalho: "7dias", de: "2026-11-10", ate: "2026-11-16" })).toEqual({ atalho: "personalizado", de: "2026-11-10", ate: "2026-11-16" });
  });
});

describe("formas de pagamento", () => {
  it("débito e crédito são Cartão", () => {
    expect(rotuloForma("debito")).toBe("Cartão");
    expect(rotuloForma("credito")).toBe("Cartão");
    expect(rotuloForma("pix")).toBe("Pix");
  });
  it("agrupa e ordena: Dinheiro, Cartão, Pix", () => {
    const r = agruparFormas([
      { forma: "pix", comandas: 2, total: 30 },
      { forma: "credito", comandas: 1, total: 5 },
      { forma: "debito", comandas: 3, total: 40 },
      { forma: "dinheiro", comandas: 1, total: 12 },
    ]);
    expect(r.map((f) => [f.rotulo, f.comandas, f.total])).toEqual([
      ["Dinheiro", 1, 12],
      ["Cartão", 4, 45],
      ["Pix", 2, 30],
    ]);
  });
});

describe("lista de vendas", () => {
  const vendas = [
    venda({ numero: 7, forma_pagamento: "pix", total: 22 }),
    venda({ numero: 8, forma_pagamento: "debito", status: "cancelada", total: 13, motivo_cancelamento: "Cliente desistiu" }),
    venda({ numero: 12, itens: [{ id: "c", nome: "Casal", quantidade: 1, preco_unitario: 46, subtotal: 46, formato: null, combo: [{ nome: "Kafta com queijo · Jantinha completa (combo)", quantidade: 2 }] }], total: 46 }),
  ];
  it("busca pelo número com ou sem # e zeros", () => {
    expect(filtrarVendas(vendas, { busca: "#007", status: "todas", forma: "" }).map((v) => v.numero)).toEqual([7]);
    expect(filtrarVendas(vendas, { busca: "12", status: "todas", forma: "" }).map((v) => v.numero)).toEqual([12]);
  });
  it("busca por item de dentro do combo, sem acento", () => {
    expect(filtrarVendas(vendas, { busca: "kafta", status: "todas", forma: "" }).map((v) => v.numero)).toEqual([12]);
    expect(filtrarVendas(vendas, { busca: "desistiu", status: "todas", forma: "" }).map((v) => v.numero)).toEqual([8]);
  });
  it("filtra situação e forma (cartão pega o débito)", () => {
    expect(filtrarVendas(vendas, { busca: "", status: "cancelada", forma: "" }).map((v) => v.numero)).toEqual([8]);
    expect(filtrarVendas(vendas, { busca: "", status: "todas", forma: "cartao" }).map((v) => v.numero)).toEqual([8]);
  });
  it("resumo conta só as concluídas; canceladas à parte", () => {
    const r = resumirVendas(vendas);
    expect(r.total).toBe(68);
    expect(r.comandas).toBe(2);
    expect(r.ticket_medio).toBe(34);
    expect(r.canceladas).toBe(1);
    expect(r.total_cancelado).toBe(13);
  });
  it("exporta a lista com o total das concluídas", () => {
    const rel = exportarListaVendas(vendas, { de: "2026-11-15", ate: "2026-11-15" });
    expect(rel.periodo).toBe("15/11/2026");
    expect(rel.tabelas[0].linhas).toHaveLength(3);
    expect(rel.tabelas[0].totais?.[5]).toBe(68);
  });
});

describe("gráficos", () => {
  it("topo do eixo redondo", () => {
    expect(topoDoEixo(0)).toBe(1);
    expect(topoDoEixo(87)).toBe(100);
    expect(topoDoEixo(230)).toBe(250);
    expect(topoDoEixo(1200)).toBe(2000);
    expect(topoDoEixo(500)).toBe(500);
  });
  it("nomes do eixo sem encavalar", () => {
    expect(passoDoEixo(7)).toBe(1);
    expect(passoDoEixo(12)).toBe(2);
    expect(passoDoEixo(31)).toBe(5);
  });
  it("por dia com o dia da semana; período longo vira por mês", () => {
    const dias = colunasPorDia([{ dia: "2026-11-15", comandas: 3, total: 90, custo: 30 }]);
    expect(dias.porMes).toBe(false);
    expect(dias.colunas[0]).toMatchObject({ rotulo: "dom, 15/11", eixo: "15/11", valor: 90, detalhe: "3 comandas" });
    const longo = Array.from({ length: 70 }, (_, i) => ({ dia: i < 30 ? `2026-09-${String(i + 1).padStart(2, "0")}` : `2026-10-${String(i - 29).padStart(2, "0")}`, comandas: 1, total: 10, custo: 0 }));
    const meses = colunasPorDia(longo);
    expect(meses.porMes).toBe(true);
    expect(meses.colunas.map((c) => [c.eixo, c.valor])).toEqual([
      ["set/26", 300],
      ["out/26", 400],
    ]);
  });
  it("por horário preenche as horas sem venda entre a primeira e a última", () => {
    const h = colunasPorHora([
      { hora: 18, comandas: 2, total: 40 },
      { hora: 21, comandas: 1, total: 10 },
    ]);
    expect(h.map((x) => [x.eixo, x.valor])).toEqual([
      ["18h", 40],
      ["19h", 0],
      ["20h", 0],
      ["21h", 10],
    ]);
  });
});

describe("relatório em PDF/Excel", () => {
  it("leva resumo, tabelas com linhas e o nome do Braseiro", () => {
    const rel: RelatorioBr = {
      de: "2026-11-01",
      ate: "2026-11-16",
      resumo: { total: 100, comandas: 4, ticket_medio: 25, custo: 40, canceladas: 1, total_cancelado: 13, espetos: 9, bebidas_total: 18, bebidas_custo: 9, bebidas_vendas: 2, desperdicio: 2, consumo_proprio: 1, gastos: 20, compras: 50, lucro_bruto: 60, lucro: 37 },
      por_dia: [
        { dia: "2026-11-15", comandas: 4, total: 100, custo: 40 },
        { dia: "2026-11-16", comandas: 0, total: 0, custo: 0 },
      ],
      por_forma: [{ forma: "pix", comandas: 4, total: 100 }],
      por_hora: [{ hora: 19, comandas: 4, total: 100 }],
      por_dia_semana: [{ dia_semana: 7, comandas: 4, total: 100, dias: 1 }],
      por_item: [{ nome: "Carne bovina", categoria: "espetinhos", quantidade: 9, em_combos: 0, receita: 100 }],
      por_formato: [],
      por_categoria: [{ categoria: "espetinhos", quantidade: 9, receita: 100 }],
      bebidas: [],
      gastos: [{ categoria: "carvao", total: 20, quantidade: 1 }],
    };
    const r = exportarRelatorio(rel);
    expect(r.empresa).toBe("BRASEIRO");
    expect(r.subtitulo).toBe("Espetinhos na brasa");
    expect(r.periodo).toBe("01/11/2026 a 16/11/2026");
    const titulos = r.tabelas.map((t) => t.titulo);
    expect(titulos).toContain("Vendas por dia");
    expect(titulos).toContain("Gastos operacionais");
    expect(titulos).not.toContain("Por formato"); // sem linhas, não entra
    expect(r.tabelas.find((t) => t.titulo === "Vendas por dia")!.linhas).toHaveLength(1); // só dias com venda
    expect(r.resumo.find(([k]) => k === "Lucro estimado")?.[1]).toContain("37");
  });
});
