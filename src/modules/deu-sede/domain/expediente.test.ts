import { describe, expect, it } from "vitest";
import { devePerguntar, entradasDeHoje, formasComValor, horaDaEntrada, type DadosExpediente, type VendasDoDia } from "@/modules/deu-sede/domain/expediente";

const ontem = { dia: "2026-12-28", entradas: [{ quem: "Matheus Luz", entrada_em: "2026-12-28T17:00:00Z" }] };
const hoje = { dia: "2026-12-29", entradas: [{ quem: "Atendente", entrada_em: "2026-12-29T17:05:00Z" }] };
const d = (dias: DadosExpediente["dias"]): DadosExpediente => ({ dia: "2026-12-29", dias });

describe("abrir o dia", () => {
  it("pergunta enquanto ninguém abriu o dia", () => {
    expect(devePerguntar(d([ontem]), null)).toBe(true);
    expect(devePerguntar(d([hoje, ontem]), null)).toBe(false);
    expect(devePerguntar(undefined, null)).toBe(false);
  });
  it('"só entrar" vale só para o dia', () => {
    expect(devePerguntar(d([]), "2026-12-29")).toBe(false);
    expect(devePerguntar(d([]), "2026-12-28")).toBe(true);
  });
  it("mostra a hora da loja", () => {
    expect(entradasDeHoje(d([hoje, ontem]))).toHaveLength(1);
    expect(horaDaEntrada("2026-12-29T17:05:00Z")).toBe("14:05");
  });
  it("formas de pagamento: só as que têm valor, maior primeiro", () => {
    const v = { dinheiro: 50, pix: 120, debito: 0, credito: 30, outro: 0 } as VendasDoDia;
    expect(formasComValor(v)).toEqual([
      { nome: "Pix", valor: 120 },
      { nome: "Dinheiro", valor: 50 },
      { nome: "Crédito", valor: 30 },
    ]);
  });
});
