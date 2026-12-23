import { describe, expect, it } from "vitest";
import { diasParaAgendar, horariosDoDia, lerConfigAgendamento, liberadoParaMotoboy, paraIso, textoAgendado } from "@/modules/deu-sede/domain/agendamento";
import { crc16, pixCopiaECola, textoPix } from "@/modules/deu-sede/domain/pix";

const cfg = lerConfigAgendamento({ ativo: true, chave: "+5593984133489", nome: "Loja", cidade: "Uruará", dias: 2, antecedencia_min: 60, inicio: 18, fim: 23 });

describe("agendamento (0107)", () => {
  it("desligado sem chave", () => {
    expect(lerConfigAgendamento({ ativo: true, chave: "" }).ativo).toBe(false);
    expect(lerConfigAgendamento(null).ativo).toBe(false);
  });

  it("horários de 30 em 30, das 18h às 22h30", () => {
    const agora = new Date("2026-12-23T12:00:00-03:00");
    const h = horariosDoDia(cfg, "2026-12-23", agora);
    expect(h[0]).toBe("18:00");
    expect(h.at(-1)).toBe("22:30");
    expect(h).toHaveLength(10);
  });

  it("respeita a antecedência mínima", () => {
    const agora = new Date("2026-12-23T19:10:00-03:00");
    expect(horariosDoDia(cfg, "2026-12-23", agora)[0]).toBe("20:30");
  });

  it("dias: hoje até N à frente; pula o dia sem horário", () => {
    const tarde = new Date("2026-12-23T22:00:00-03:00");
    const d = diasParaAgendar(cfg, tarde);
    expect(d.map((x) => x.data)).toEqual(["2026-12-24", "2026-12-25"]);
    expect(d[0].rotulo).toBe("Amanhã (qui, 24/12)");
    // 01h da madrugada em Belém ainda é o dia 24 (UTC já seria outro horário)
    const madrugada = new Date("2026-12-24T01:00:00-03:00");
    expect(diasParaAgendar(cfg, madrugada)[0].rotulo).toBe("Hoje (24/12)");
  });

  it("texto e ISO no horário da loja", () => {
    expect(paraIso("2026-12-24", "19:30")).toBe("2026-12-24T19:30:00-03:00");
    expect(textoAgendado("2026-12-24T22:30:00Z")).toBe("qui, 24/12 às 19:30");
  });

  it("motoboy só vê 1 hora antes", () => {
    const agora = new Date("2026-12-24T18:00:00-03:00");
    expect(liberadoParaMotoboy("2026-12-24T19:00:00-03:00", agora)).toBe(true);
    expect(liberadoParaMotoboy("2026-12-24T19:30:00-03:00", agora)).toBe(false);
    expect(liberadoParaMotoboy(null, agora)).toBe(true);
  });
});

describe("Pix copia e cola (0107)", () => {
  it("CRC16-CCITT", () => {
    expect(crc16("123456789")).toBe("29B1");
  });

  it("monta o BR Code com chave, valor, nome, cidade e identificador", () => {
    const c = pixCopiaECola({ chave: "+5593984133489", nome: "Distribuidora Deu Sede", cidade: "Uruará", valor: 52.5, txid: "DEUSEDE-123" });
    expect(c.startsWith("000201")).toBe(true);
    expect(c).toContain("0014br.gov.bcb.pix0114+5593984133489");
    expect(c).toContain("540552.50");
    expect(c).toContain("5802BR");
    expect(c).toContain("5922DISTRIBUIDORA DEU SEDE");
    expect(c).toContain("6006URUARA");
    expect(c).toContain("62140510DEUSEDE123");
    // o CRC fecha a conta do próprio texto
    expect(c.slice(-4)).toBe(crc16(c.slice(0, -4)));
  });

  it("nome e cidade sem acento e no tamanho", () => {
    expect(textoPix("São João da Ponte Grande do Norte", 15)).toBe("SAO JOAO DA PON");
  });
});
