import { describe, expect, it } from "vitest";
import { diasAcumulados, lerCaixinha, situacaoDoDia, type DadosCaixinha } from "./caixinha";

const dia = (d: string, falta: number, retirado = 0) => ({ dia: d, vendas: 100, percentual: 5, separar: 5, retirado, falta });

describe("caixinha do lucro", () => {
  it("situação do dia", () => {
    expect(situacaoDoDia(dia("2026-12-24", 5))).toBe("pendente");
    expect(situacaoDoDia(dia("2026-12-24", 0, 5))).toBe("retirado");
    // vendeu mais depois de retirar: volta a ter o que tirar
    expect(situacaoDoDia(dia("2026-12-24", 2, 5))).toBe("pendente");
    expect(situacaoDoDia(dia("2026-12-24", 0))).toBe("sem_venda");
  });
  it("conta só os dias que ficaram para trás", () => {
    expect(diasAcumulados({ hoje: "2026-12-26", dias: [dia("2026-12-26", 5), dia("2026-12-25", 5), dia("2026-12-24", 0, 5)] })).toBe(1);
  });
  it("converte números que chegam como texto", () => {
    const d = lerCaixinha({ hoje: "2026-12-24", percentual: "5.00", saldo_caixa: "10.5", pendente: "3", guardado: "0", dias: [], retiradas: [] } as unknown as DadosCaixinha);
    expect([d.percentual, d.saldo_caixa, d.pendente]).toEqual([5, 10.5, 3]);
  });
});
