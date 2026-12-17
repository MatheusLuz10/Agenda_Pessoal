import { describe, expect, it } from "vitest";
import { codigoCompleto, erroSenhaNova, formatarCodigo, limparCodigo } from "./motoboyAcesso";

describe("código do motoboy", () => {
  it("limpa espaços, traço e minúsculas", () => {
    expect(limparCodigo(" k7qm-2xpa ")).toBe("K7QM2XPA");
    expect(limparCodigo("K7QM2XPA99")).toBe("K7QM2XPA");
  });
  it("formata como XXXX-XXXX enquanto digita", () => {
    expect(formatarCodigo("k7q")).toBe("K7Q");
    expect(formatarCodigo("k7qm2")).toBe("K7QM-2");
    expect(formatarCodigo("k7qm2xpa")).toBe("K7QM-2XPA");
  });
  it("só aceita 8 símbolos do alfabeto (sem 0, O, 1, I)", () => {
    expect(codigoCompleto("K7QM-2XPA")).toBe(true);
    expect(codigoCompleto("K7QM-2XP")).toBe(false);
    expect(codigoCompleto("K7QM-2XP0")).toBe(false);
    expect(codigoCompleto("K7QM-2XPI")).toBe(false);
  });
});

describe("senha nova do motoboy", () => {
  it("pede pelo menos 6 e as duas iguais", () => {
    expect(erroSenhaNova("123", "123")).toMatch(/pelo menos 6/);
    expect(erroSenhaNova("segredo1", "segredo2")).toMatch(/não são iguais/);
    expect(erroSenhaNova("segredo1", "segredo1")).toBeNull();
    expect(erroSenhaNova("x".repeat(73), "x".repeat(73))).toMatch(/até 72/);
  });
});
