import { describe, expect, it } from "vitest";
import { alertaPrecoSemLucro, ehAlertaDeEmergencia, semLucro } from "./lucroMinimo";

describe("trava de venda sem lucro", () => {
  it("preço igual ou menor que o custo não tem lucro", () => {
    expect(semLucro(8, 8)).toBe(true);
    expect(semLucro(7.99, 8)).toBe(true);
    expect(semLucro(8.01, 8)).toBe(false);
  });
  it("sem custo (ou custo zero) não trava", () => {
    expect(semLucro(5, null)).toBe(false);
    expect(semLucro(5, 0)).toBe(false);
    expect(semLucro(null, 8)).toBe(false);
  });
  it("avisa pelo preço da unidade", () => {
    const m = alertaPrecoSemLucro("Brahma lata", { ativo: true, custoUnidade: 3.5, precoUnidade: 3.5 });
    expect(m).toMatch(/^Alerta de emergência: preço sem lucro\. "Brahma lata" sai a R\$ 3,50 e custa R\$ 3,50\./);
    expect(ehAlertaDeEmergencia(m)).toBe(true);
  });
  it("avisa pelo preço da embalagem (custo x unidades)", () => {
    const m = alertaPrecoSemLucro("Brahma lata", { ativo: true, custoUnidade: 3.5, precoUnidade: 5, precoEmbalagem: 40, unidadesPorEmbalagem: 12 });
    expect(m).toMatch(/embalagem com 12\)" sai a R\$ 40,00 e custa R\$ 42,00/);
  });
  it("com lucro, inativo ou consumo interno não avisa", () => {
    expect(alertaPrecoSemLucro("X", { ativo: true, custoUnidade: 3.5, precoUnidade: 5, precoEmbalagem: 50, unidadesPorEmbalagem: 12 })).toBeNull();
    expect(alertaPrecoSemLucro("X", { ativo: false, custoUnidade: 3.5, precoUnidade: 1 })).toBeNull();
    expect(alertaPrecoSemLucro("X", { ativo: true, consumoInterno: true, custoUnidade: 3.5, precoUnidade: 1 })).toBeNull();
  });
  it("só mensagem com o prefixo é emergência", () => {
    expect(ehAlertaDeEmergencia("Estoque insuficiente")).toBe(false);
    expect(ehAlertaDeEmergencia(undefined)).toBe(false);
  });
});
