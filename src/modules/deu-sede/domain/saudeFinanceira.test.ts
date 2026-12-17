import { describe, expect, it } from "vitest";
import { gerarRelatorio, lerSaude, resumo, rotuloMes, type DadosSaude } from "./saudeFinanceira";

const base = lerSaude({
  hoje: "2026-12-17",
  dias: 30,
  mes_atual: { vendas: 309, faturamento: "11734.68", custo: "6850.42", fretes: 0 },
  mes_anterior_ate_hoje: { vendas: 197, faturamento: 7135.85, custo: 4407.09 },
  por_dia: [],
  por_mes: [],
  pagamentos: [{ forma: "dinheiro", valor: 5208, vendas: 144 }],
  por_hora: [{ hora: 22, faturamento: 2189, vendas: 44 }, { hora: 19, faturamento: 1355, vendas: 43 }],
  por_dia_semana: [{ dia: 6, faturamento: 3119, dias: 2 }, { dia: 2, faturamento: 1600, dias: 3 }],
  produtos: [{ nome: "Brahma 600ml", faturamento: 490, lucro: 285.83, unidades: 49, sem_custo: false }],
  faturamento_sem_custo: 2425.68,
  caixa_mes: [{ mes: "2026-12", entradas: 11843, saidas: 12206 }],
  saidas_mes: [],
  contas_mes: [{ mes: "2027-02", valor: 1830, parcelas: 3 }],
  contas_vencidas: 0,
  estoque: { valor: 26532, parado_valor: 5342, parados: [] },
} as unknown as DadosSaude);

describe("saúde financeira", () => {
  it("calcula lucro, margem, ticket e a comparação com o mês passado", () => {
    const r = resumo(base);
    expect(r.lucro).toBeCloseTo(4884.26, 2);
    expect(r.margem).toBeCloseTo(41.6, 1);
    expect(r.ticket).toBeCloseTo(37.98, 2);
    expect(r.varFaturamento).toBeCloseTo(64.4, 1);
  });

  it("relatório aponta o que pede atenção e os destaques", () => {
    const t = gerarRelatorio(base);
    expect(t).toContain("SEM CUSTO");
    expect(t).toContain("Saiu mais do que entrou");
    expect(t).toContain("parada há mais de 20 dias");
    expect(t).toContain("fev/27");
    expect(t).toContain("Melhor dia da semana: sábado");
    expect(t).toContain("Horário que mais vende: 22h");
    expect(t).not.toContain("Contas vencidas");
  });

  it("rótulo do mês", () => {
    expect(rotuloMes("2026-12")).toBe("dez/26");
  });
});
