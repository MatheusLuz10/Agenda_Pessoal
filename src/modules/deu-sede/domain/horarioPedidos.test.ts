import { describe, expect, it } from "vitest";
import { entregaAberta, expediente, lojaAberta } from "./horarioPedidos";

const em = (iso: string) => new Date(`${iso}:00-03:00`);

// 29/12/2026 é terça; 01/01/2027 é sexta; 04/01/2027 é segunda
describe("horário do site", () => {
  it("a madrugada conta no dia anterior", () => {
    expect(expediente(em("2026-12-30T00:30"))).toEqual({ dia: 2, hora: 24.5 });
  });
  it.each([
    ["2026-12-29T06:00", true],
    ["2026-12-29T10:45", true],
    ["2026-12-30T00:59", true],
    ["2026-12-30T05:59", true],
    ["2027-01-02T04:00", true],
    ["2027-01-04T05:59", true],
    ["2027-01-04T06:00", false],
    ["2027-01-04T20:00", false],
    ["2027-01-05T06:00", true],
  ])("loja em %s: %s", (t, esperado) => expect(lojaAberta(em(t))).toBe(esperado));
  it.each([
    ["2026-12-29T17:59", false],
    ["2026-12-29T18:00", true],
    ["2026-12-29T23:59", true],
    ["2026-12-30T00:00", false],
    ["2027-01-04T20:00", false],
  ])("entrega em %s: %s", (t, esperado) => expect(entregaAberta(em(t))).toBe(esperado));
});
