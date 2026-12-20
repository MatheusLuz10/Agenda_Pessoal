import { describe, expect, it } from "vitest";
import { aceitaPedidoAgora, horaNaLoja, TEXTO_HORARIO_PEDIDOS } from "./horarioPedidos";

// horário de Belém = UTC-3: 18h em Belém = 21h UTC
const belem = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 20, h + 3, m));

describe("horário de pedidos do site", () => {
  it("converte para o horário de Belém", () => {
    expect(horaNaLoja(new Date(Date.UTC(2026, 11, 20, 2, 30)))).toBe(23.5);
    expect(horaNaLoja(belem(18))).toBe(18);
  });
  it("aceita das 18h até antes das 23h", () => {
    expect(aceitaPedidoAgora(belem(18))).toBe(true);
    expect(aceitaPedidoAgora(belem(20, 30))).toBe(true);
    expect(aceitaPedidoAgora(belem(22, 59))).toBe(true);
  });
  it("bloqueia fora do horário", () => {
    expect(aceitaPedidoAgora(belem(17, 59))).toBe(false);
    expect(aceitaPedidoAgora(belem(23))).toBe(false);
    expect(aceitaPedidoAgora(belem(0, 30))).toBe(false);
    expect(aceitaPedidoAgora(belem(10))).toBe(false);
  });
  it("texto do aviso", () => {
    expect(TEXTO_HORARIO_PEDIDOS).toBe("das 18h às 23h");
  });
});
