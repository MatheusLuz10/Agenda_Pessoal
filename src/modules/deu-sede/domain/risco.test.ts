import { describe, expect, it } from "vitest";
import type { ItemEstoque, MovimentoEstoque } from "@/modules/deu-sede/data/tipos";
import { calcularRisco, hojeBrasilia, somarDias } from "./risco";

const HOJE = "2026-11-14";

const item = (id: string, saldo: number, extra: Partial<ItemEstoque> = {}): ItemEstoque => ({
  produto_id: id,
  produto_nome: id,
  codigo: null,
  categoria_id: "c",
  categoria_nome: "Cervejas",
  tipo_embalagem: "caixa",
  unidades_por_embalagem: 12,
  estoque_minimo: null,
  ativo: true,
  saldo_unidades: saldo,
  saldo_embalagens: saldo / 12,
  ultima_entrada: null,
  ultima_movimentacao: null,
  ultimo_custo_unitario: null,
  valor_estimado: 0,
  abaixo_minimo: false,
  ...extra,
});

let seq = 0;
const venda = (produto: string, unidades: number, data: string, origem: MovimentoEstoque["origem"] = "venda"): MovimentoEstoque => ({
  id: ++seq,
  produto_id: produto,
  produto_nome: produto,
  unidades_por_embalagem: 12,
  tipo_embalagem: "caixa",
  tipo: origem === "venda" ? "saida" : "entrada",
  origem,
  quantidade_unidades: origem === "venda" ? -unidades : unidades,
  custo_unitario: null,
  saldo_apos: 0,
  motivo: null,
  data_movimento: data,
  created_at: `${data}T12:00:00Z`,
  recebimento_numero: null,
  pedido_id: null,
  pedido_numero: null,
  nota_entrada_id: null,
  nota_entrada_numero: null,
  venda_id: null,
  venda_numero: null,
  fornecedor_nome: null,
  nota_fiscal: null,
});

describe("datas", () => {
  it("soma e subtrai dias, virando o mês", () => {
    expect(somarDias("2026-11-14", -6)).toBe("2026-11-08");
    expect(somarDias("2026-11-28", 5)).toBe("2026-12-03");
    expect(somarDias("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("hoje no horário de Brasília (03:00 UTC ainda é o dia anterior)", () => {
    expect(hojeBrasilia(new Date("2026-11-15T02:30:00Z"))).toBe("2026-11-14");
    expect(hojeBrasilia(new Date("2026-11-15T03:30:00Z"))).toBe("2026-11-15");
  });
});

describe("sistema de risco", () => {
  it("vendeu muito e tem pouco estoque: crítico, com data em que acaba e compra sugerida", () => {
    // 70 un em 7 dias = 10/dia; saldo 20 = 2 dias
    const movs = [venda("coca", 40, "2026-11-08"), venda("coca", 30, "2026-11-10")];
    const [r] = calcularRisco([item("coca", 20)], movs, { dias: 7, hoje: HOJE });
    expect(r.nivel).toBe("critico");
    expect(r.vendidoPeriodo).toBe(70);
    expect(r.porDia).toBe(10);
    expect(r.coberturaDias).toBe(2);
    expect(r.acabaEm).toBe("2026-11-16");
    // 15 dias × 10 = 150 − 20 = 130 un → 11 caixas de 12
    expect(r.comprarEmbalagens).toBe(11);
    expect(r.comprarUnidades).toBe(132);
  });

  it("vendeu várias unidades em poucos dias: vale o ritmo novo e marca que acelerou", () => {
    // período: 30 un em 30 dias (1/dia); mas 24 un só nos últimos 3 dias (8/dia)
    const movs = [venda("skol", 6, "2026-10-20"), venda("skol", 12, "2026-11-13"), venda("skol", 12, "2026-11-14")];
    const [r] = calcularRisco([item("skol", 40)], movs, { dias: 30, hoje: HOJE });
    expect(r.acelerou).toBe(true);
    expect(r.porDia).toBe(8);
    expect(r.nivel).toBe("alto"); // 40 / 8 = 5 dias
    expect(r.motivo).toMatch(/aceleraram/);
  });

  it("acabou e continua vendendo: crítico, sem data", () => {
    const [r] = calcularRisco([item("agua", 0)], [venda("agua", 5, "2026-11-12")], { dias: 7, hoje: HOJE });
    expect(r.nivel).toBe("critico");
    expect(r.acabaEm).toBeNull();
    expect(r.motivo).toMatch(/Acabou/);
  });

  it("estoque com folga ou sem venda no período não aparece", () => {
    const movs = [venda("vodka", 7, "2026-11-10"), venda("gin", 5, "2026-10-01")];
    // vodka: 1/dia, 100 un = 100 dias; gin: vendeu fora do período de 7 dias
    expect(calcularRisco([item("vodka", 100), item("gin", 1)], movs, { dias: 7, hoje: HOJE })).toEqual([]);
  });

  it("venda cancelada não conta", () => {
    const movs = [venda("rum", 10, "2026-11-12"), venda("rum", 10, "2026-11-12", "estorno_venda")];
    expect(calcularRisco([item("rum", 1)], movs, { dias: 7, hoje: HOJE })).toEqual([]);
  });

  it("ignora entradas, saídas manuais e produtos inativos", () => {
    const movs = [
      { ...venda("x", 50, "2026-11-12"), origem: "saida_manual" as const },
      { ...venda("x", 50, "2026-11-12"), origem: "nota" as const, quantidade_unidades: 50 },
      venda("inativo", 50, "2026-11-12"),
    ];
    expect(calcularRisco([item("x", 1), item("inativo", 0, { ativo: false })], movs, { dias: 7, hoje: HOJE })).toEqual([]);
  });

  it("abaixo do mínimo e vendendo entra em atenção mesmo com cobertura boa", () => {
    const [r] = calcularRisco([item("cerveja", 30, { abaixo_minimo: true })], [venda("cerveja", 7, "2026-11-08")], { dias: 7, hoje: HOJE });
    expect(r.nivel).toBe("atencao");
    expect(r.motivo).toMatch(/mínimo/);
  });

  it("ordena: crítico primeiro, depois o que acaba antes", () => {
    const movs = [venda("a", 70, "2026-11-08"), venda("b", 70, "2026-11-08"), venda("c", 70, "2026-11-08")];
    // 10/dia: a = 10 dias (atenção), b = 4 dias (alto), c = 1 dia (crítico)
    const r = calcularRisco([item("a", 100), item("b", 40), item("c", 10)], movs, { dias: 7, hoje: HOJE });
    expect(r.map((x) => [x.item.produto_id, x.nivel])).toEqual([
      ["c", "critico"],
      ["b", "alto"],
      ["a", "atencao"],
    ]);
  });
});
