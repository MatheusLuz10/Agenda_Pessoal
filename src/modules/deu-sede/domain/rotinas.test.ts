import { describe, expect, it } from "vitest";
import { contar, periodoDaHora, type ItemRotina } from "./rotinas";

const item = (periodo: ItemRotina["periodo"], feito: boolean, hoje = true): ItemRotina => ({ id: "x", periodo, texto: "x", dia_semana: null, hoje, feito_em: feito ? "2026-12-24T12:00:00Z" : null, quem: null });

describe("rotinas", () => {
  it("abre na parte do dia certa, e de madrugada ainda é o fechamento", () => {
    expect([2, 6, 11, 12, 14, 18, 22, 23].map(periodoDaHora)).toEqual(["final", "comeco", "comeco", "meio", "tarde", "noite", "noite", "final"]);
  });
  it("conta só o que vale hoje", () => {
    const l = [item("comeco", true), item("comeco", false), item("meio", false, false)];
    expect(contar(l)).toEqual({ feitos: 1, total: 2 });
    expect(contar(l, "meio")).toEqual({ feitos: 0, total: 0 });
  });
});
