import { describe, expect, it } from "vitest";
import { lerCaixinha, semanaDaRetirada, somarPercentuais, type DadosCaixinha } from "./caixinha";

describe("caixinhas", () => {
  it("durante a semana só junta; a retirada é na próxima segunda", () => {
    expect(semanaDaRetirada({ segunda: "2026-12-21", a_retirar: 0, pendente: 127.6 })).toEqual({ fechada: false, valor: 127.6, juntando: 127.6, ate: null, proximaSegunda: "2026-12-28" });
  });
  it("na segunda mostra o total da semana que fechou no domingo", () => {
    expect(semanaDaRetirada({ segunda: "2026-12-28", a_retirar: 500.1, pendente: 520.3 })).toEqual({ fechada: true, valor: 500.1, juntando: 20.2, ate: "2026-12-27", proximaSegunda: "2027-01-04" });
  });
  it("soma os percentuais e recusa valor inválido", () => {
    expect(somarPercentuais([5, 3, 3, 1, 10])).toBe(22);
    expect(somarPercentuais([0.1, 0.2])).toBe(0.3);
    expect(somarPercentuais([5, null])).toBeNull();
    expect(somarPercentuais([5, NaN])).toBeNull();
    expect(somarPercentuais([60])).toBeNull();
  });
  it("converte números que chegam como texto", () => {
    const d = lerCaixinha({ hoje: "2026-12-24", saldo_caixa: "10.5", pendente: "3", segunda: "2026-12-21", a_retirar: "0", caixinhas: [{ id: "lucro", nome: "Lucro", detalhe: "", percentual: "5.00", pendente: "3", retirado: "0" }], dias: [], retiradas: [] } as unknown as DadosCaixinha);
    expect([d.saldo_caixa, d.pendente, d.caixinhas[0].percentual]).toEqual([10.5, 3, 5]);
  });
});
