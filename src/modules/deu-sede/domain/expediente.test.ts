import { describe, expect, it } from "vitest";
import { horaDePico, dataCompleta, diasNoPeriodo, duracao, entradasDeHoje, horaComSegundos, horaDaEntrada, minutosTrabalhados, type DadosExpediente } from "@/modules/deu-sede/domain/expediente";

const ontem = { dia: "2026-12-28", entradas: [{ quem: "Matheus Luz", entrada_em: "2026-12-28T17:00:00Z" }] };
const hoje = { dia: "2026-12-29", entradas: [{ quem: "Atendente", entrada_em: "2026-12-29T17:05:00Z" }] };
const d = (dias: DadosExpediente["dias"]): DadosExpediente => ({ dia: "2026-12-29", dias });

describe("iniciar e finalizar o dia", () => {
  it("mostra a hora da loja", () => {
    expect(entradasDeHoje(d([hoje, ontem]))).toHaveLength(1);
    expect(horaDaEntrada("2026-12-29T17:05:00Z")).toBe("14:05");
  });
  it("quantas horas durou", () => {
    expect(duracao("2027-01-01T17:00:00Z", "2027-01-02T07:25:00Z")).toBe("14h25");
    expect(duracao("2027-01-01T17:00:00Z", null, new Date("2027-01-01T18:05:00Z"))).toBe("1h05");
  });
  it("horas trabalhadas no período contam só os dias finalizados", () => {
    const dias = [
      { dia: "2027-01-02", entradas: [{ quem: "", entrada_em: "2027-01-02T17:00:00Z" }], fechado_em: null },
      { dia: "2027-01-01", entradas: [{ quem: "", entrada_em: "2027-01-01T17:00:00Z" }], fechado_em: "2027-01-02T07:30:00Z" },
      { dia: "2026-12-30", entradas: [{ quem: "", entrada_em: "2026-12-30T17:00:00Z" }], fechado_em: "2026-12-31T03:00:00Z" },
    ];
    const p = diasNoPeriodo(dias, "2027-01-01", "2027-01-02");
    expect(p.map((d) => d.dia)).toEqual(["2027-01-01", "2027-01-02"]);
    expect(minutosTrabalhados(p)).toBe(14 * 60 + 30);
  });

  it('"hoje" de madrugada mostra o expediente que começou ontem', () => {
    const dias = [{ dia: "2027-01-01", entradas: [{ quem: "", entrada_em: "2027-01-01T17:00:00Z" }], fechado_em: null }];
    expect(diasNoPeriodo(dias, "2027-01-02", "2027-01-02", new Date("2027-01-02T06:00:00Z"))).toHaveLength(1);
    expect(diasNoPeriodo(dias, "2027-01-02", "2027-01-02", new Date("2027-01-01T23:00:00Z"))).toHaveLength(0);
  });

  it("relógio do topo em horário de Brasília, com a data completa", () => {
    const d = new Date("2027-01-01T23:49:10Z");
    expect(horaComSegundos(d)).toBe("20:49:10");
    expect(dataCompleta(d)).toBe("sexta-feira, 1 de janeiro de 2027");
  });

  it("hora de pico é a que mais vendeu em valor", () => {
    expect(horaDePico({ por_hora: [{ hora: 20, qtd: 9, total: 180 }, { hora: 23, qtd: 5, total: 250 }, { hora: 1, qtd: 2, total: 40 }] })?.hora).toBe(23);
    expect(horaDePico({ por_hora: [] })).toBeNull();
  });
});
