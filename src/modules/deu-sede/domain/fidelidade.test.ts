import { describe, expect, it } from "vitest";
import { foneBonito, foneFidelidade, linkPremioWhatsapp, mensagemPremio, premiosDoSaldo } from "./fidelidade";

describe("cliente fiel (pontos)", () => {
  it("WhatsApp com ou sem 55 vira o mesmo número (igual ao banco)", () => {
    expect(foneFidelidade("5593988881020")).toBe("93988881020");
    expect(foneFidelidade("(93) 98888-1020")).toBe("93988881020");
    expect(foneFidelidade("093988881020")).toBe("93988881020");
    expect(foneFidelidade("123")).toBeNull();
    expect(foneFidelidade("")).toBeNull();
  });

  it("mostra o número bonito", () => {
    expect(foneBonito("5593988881020")).toBe("(93) 98888-1020");
  });

  it("conta os prêmios do saldo", () => {
    expect(premiosDoSaldo(99, 100)).toBe(0);
    expect(premiosDoSaldo(100, 100)).toBe(1);
    expect(premiosDoSaldo(250, 100)).toBe(2);
    expect(premiosDoSaldo(50, 0)).toBe(0);
  });

  it("monta a mensagem e o link do WhatsApp do cliente", () => {
    const m = mensagemPremio({ nome: "Ana Paula", saldo: 120, premio: "Skol lata", premios: 1 });
    expect(m).toContain("Oi, Ana!");
    expect(m).toContain("120 pontos");
    expect(m).toContain("1 Skol lata");
    const l = linkPremioWhatsapp("93988881020", m);
    expect(l?.startsWith("https://wa.me/5593988881020?text=")).toBe(true);
    expect(linkPremioWhatsapp("12", m)).toBeNull();
  });
});
