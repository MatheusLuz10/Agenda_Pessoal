import { describe, expect, it } from "vitest";
import { copiaValida, diasParaApagar, maisNovas, precisaDeCopia, resumir, type DadosCopia } from "./copiaSeguranca";

const copia: DadosCopia = { versao: 1, feita_em: "2026-12-24T19:00:00Z", saldo_caixa: 10, estoque: [], tabelas: { vendas: [{ id: 1 }, { id: 2 }], produtos: [{ id: 1 }], caixa_movimentos: [] } };

describe("cópia de segurança", () => {
  it("não aceita resposta incompleta no lugar de uma cópia boa", () => {
    expect(copiaValida(copia)).toBe(true);
    expect(copiaValida(null)).toBe(false);
    expect(copiaValida({ ...copia, tabelas: {} })).toBe(false);
  });
  it("conta o que foi guardado", () => {
    expect(resumir(copia, "2026-12-24", 5, "u")).toEqual({ dia: "2026-12-24", em: 5, usuario: "u", linhas: 3, vendas: 2, produtos: 1 });
  });
  it("refaz a cópia depois de 12 horas", () => {
    expect(precisaDeCopia(null, 0)).toBe(true);
    expect(precisaDeCopia(0, 11 * 3600_000)).toBe(false);
    expect(precisaDeCopia(0, 12 * 3600_000)).toBe(true);
  });
  it("guarda só os 7 dias mais novos", () => {
    const dias = Array.from({ length: 9 }, (_, i) => `2026-12-${10 + i}`);
    expect(diasParaApagar(dias)).toEqual(["2026-12-11", "2026-12-10"]);
    expect(diasParaApagar(dias.slice(0, 3))).toEqual([]);
  });
  it("mostra as linhas mais novas primeiro", () => {
    expect(maisNovas([{ d: "1" }, { d: "3" }, { d: "2" }], "d", 2)).toEqual([{ d: "3" }, { d: "2" }]);
    expect(maisNovas(undefined, "d", 2)).toEqual([]);
  });
});
