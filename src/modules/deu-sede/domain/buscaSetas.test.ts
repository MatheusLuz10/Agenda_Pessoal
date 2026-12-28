import { describe, expect, it } from "vitest";
import { escolhaVale, inicioDaLista, moverEscolha, VALIDADE_ESCOLHA_MS } from "./buscaSetas";

describe("pesquisa com as setas", () => {
  it("desce, sobe e para nas pontas", () => {
    expect(moverEscolha(-1, 3, 1)).toBe(0);
    expect(moverEscolha(0, 3, 1)).toBe(1);
    expect(moverEscolha(2, 3, 1)).toBe(2);
    expect(moverEscolha(1, 3, -1)).toBe(0);
    expect(moverEscolha(0, 3, -1)).toBe(0);
  });
  it("sem escolha, ↑ não escolhe; sem resultado, nada é escolhido", () => {
    expect(moverEscolha(-1, 3, -1)).toBe(-1);
    expect(moverEscolha(-1, 0, 1)).toBe(-1);
    expect(moverEscolha(2, 0, -1)).toBe(-1);
  });
  it("a lista acompanha o escolhido", () => {
    expect(inicioDaLista(0, 5, 6)).toBe(0);
    expect(inicioDaLista(0, 6, 6)).toBe(1);
    expect(inicioDaLista(3, 2, 6)).toBe(2);
    expect(inicioDaLista(3, 4, 6)).toBe(3);
    expect(inicioDaLista(3, -1, 6)).toBe(3);
  });
  it("escolha antiga não vale para o Enter", () => {
    expect(escolhaVale(1000, 1000 + VALIDADE_ESCOLHA_MS)).toBe(true);
    expect(escolhaVale(1000, 1001 + VALIDADE_ESCOLHA_MS)).toBe(false);
  });
});
