import { describe, expect, it } from "vitest";
import { dataHoraBR, fimDoMes, hojeISO, inicioDoMes, somarDias } from "@/modules/deu-sede/domain/formatos";

// O computador da loja estava com o fuso de Adelaide (Austrália): às 11h16 de
// 30/12 o app mostrava 31/12, 0h46. Rode também com TZ=Australia/Adelaide.
describe("horário da loja, qualquer que seja o fuso do aparelho", () => {
  it("dia e hora de Uruará", () => {
    expect(hojeISO(new Date("2026-12-30T14:16:00Z"))).toBe("2026-12-30");
    expect(hojeISO(new Date("2026-12-31T02:59:00Z"))).toBe("2026-12-30");
    expect(hojeISO(new Date("2026-12-31T03:00:00Z"))).toBe("2026-12-31");
    expect(dataHoraBR("2026-12-30T14:16:00Z")).toBe("30/12/2026, 11:16");
  });
  it("contas de calendário não mudam de dia", () => {
    expect(somarDias("2026-12-31", 1)).toBe("2027-01-01");
    expect(somarDias("2026-03-01", -1)).toBe("2026-02-28");
    expect(inicioDoMes("2026-01-15", -1)).toBe("2025-12-01");
    expect(fimDoMes("2026-02-10")).toBe("2026-02-28");
  });
});
