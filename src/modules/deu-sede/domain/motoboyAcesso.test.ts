import { describe, expect, it } from "vitest";
import { codigoCompleto, erroSenhaNova, formatarCodigo, limparCodigo, linkAjudaAdm, linkFalarAdm } from "./motoboyAcesso";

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

describe("falar com o administrador (cadastro repetido)", () => {
  it("usa o WhatsApp do site, com 55, e diz o motivo", () => {
    const l = linkFalarAdm("(93) 98413-3489", "nome", " João  Silva ", "93 98888-0001");
    expect(l.startsWith("https://wa.me/5593984133489?text=")).toBe(true);
    const texto = decodeURIComponent(l.split("text=")[1]);
    expect(texto).toContain("já existe cadastro com esse nome");
    expect(texto).toContain("Nome: João Silva.");
    expect(texto).toContain("WhatsApp: 93 98888-0001.");
  });
  it("sem WhatsApp no site, usa o da loja; motivo padrão é o WhatsApp", () => {
    const l = linkFalarAdm("", undefined, "Ana", "93988880002");
    expect(l.startsWith("https://wa.me/5593984133489?text=")).toBe(true);
    expect(decodeURIComponent(l)).toContain("com esse WhatsApp");
  });
});

describe("aviso de app novo", () => {
  it("abre o WhatsApp da loja com a mensagem pronta", () => {
    const l = linkAjudaAdm("Pedro Rocha");
    expect(l.startsWith("https://wa.me/5593984133489?text=")).toBe(true);
    expect(decodeURIComponent(l)).toContain("Sou Pedro, motoboy.");
    expect(decodeURIComponent(linkAjudaAdm())).toContain("Sou motoboy.");
  });
});
