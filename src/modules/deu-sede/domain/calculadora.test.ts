import { describe, expect, it } from "vitest";
import { apertar, calcular, mostrarConta, mostrarResultado, resultadoComoConta, teclar, TELA_VAZIA } from "./calculadora";

const digitar = (teclas: string[], inicio = "") => teclas.reduce(teclar, inicio);

describe("calculadora do PDV", () => {
  it("faz × e ÷ antes de + e −", () => {
    expect(calcular("2+3×4")).toBe(14);
    expect(calcular("10−6÷2")).toBe(7);
    expect(calcular("−5+2")).toBe(-3);
  });

  it("decimais sem lixo", () => {
    expect(calcular("0.1+0.2")).toBe(0.3);
    expect(calcular("4.99×12")).toBe(59.88);
  });

  it("porcentagem de balcão", () => {
    expect(calcular("100+20%")).toBe(120);
    expect(calcular("100−10%")).toBe(90);
    expect(calcular("50×10%")).toBe(5);
    expect(calcular("20%")).toBe(0.2);
  });

  it("divisão por zero e conta vazia dão null", () => {
    expect(calcular("5÷0")).toBeNull();
    expect(calcular("")).toBeNull();
    expect(calcular("−")).toBeNull();
  });

  it("ignora operador pendurado no fim", () => {
    expect(calcular("5+")).toBe(5);
  });

  it("digitação: troca operador, uma vírgula só, zero à esquerda", () => {
    expect(digitar(["5", "+", "×", "2"])).toBe("5×2");
    expect(digitar([",", "5", ",", "5"])).toBe("0.55");
    expect(digitar(["0", "7"])).toBe("7");
    expect(digitar(["1", "2", "⌫"])).toBe("1");
    expect(digitar(["+"])).toBe("");
  });

  it("mostra com vírgula e milhar", () => {
    expect(mostrarConta("1234.5+3")).toBe("1.234,5+3");
    expect(mostrarResultado(1234.5)).toBe("1.234,5");
    expect(resultadoComoConta(-2.5)).toBe("−2.5");
  });
});

describe("tela da calculadora", () => {
  const seq = (teclas: string[]) => teclas.reduce(apertar, TELA_VAZIA);
  it("= fecha a conta; número novo recomeça, operador continua", () => {
    const t = seq(["1", "0", "0", "+", "2", "0", "%", "="]);
    expect(t.conta).toBe("120");
    expect(t.anterior).toBe("100+20%");
    expect(apertar(t, "5").conta).toBe("5");
    expect(apertar(t, "÷").conta).toBe("120÷");
  });
  it("÷ 0 marca erro e C limpa", () => {
    const t = seq(["5", "÷", "0", "="]);
    expect(t.erro).toBe(true);
    expect(apertar(t, "C")).toEqual(TELA_VAZIA);
  });
});
