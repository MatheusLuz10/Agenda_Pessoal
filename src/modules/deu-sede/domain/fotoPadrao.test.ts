import { describe, expect, it } from "vitest";
import { encaixarNoQuadrado, limitesDoProduto } from "@/modules/deu-sede/domain/fotoPadrao";

/** imagem branca w×h com um bloco escuro (ou transparente em volta) */
function imagem(w: number, h: number, bloco: { x: number; y: number; w: number; h: number }, fundoTransparente = false) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const dentro = x >= bloco.x && x < bloco.x + bloco.w && y >= bloco.y && y < bloco.y + bloco.h;
      if (dentro) d.set([30, 60, 200, 255], i);
      else d.set(fundoTransparente ? [0, 0, 0, 0] : [255, 255, 255, 255], i);
    }
  return d;
}

describe("foto padronizada", () => {
  it("acha o produto no meio do fundo branco", () => {
    expect(limitesDoProduto(imagem(40, 20, { x: 10, y: 3, w: 5, h: 12 }), 40, 20)).toEqual({ x: 10, y: 3, w: 5, h: 12 });
  });
  it("fundo transparente conta como fundo", () => {
    expect(limitesDoProduto(imagem(20, 20, { x: 2, y: 4, w: 6, h: 6 }, true), 20, 20)).toEqual({ x: 2, y: 4, w: 6, h: 6 });
  });
  it("branco quase puro (sombra leve) não conta", () => {
    const d = imagem(10, 10, { x: 0, y: 0, w: 0, h: 0 });
    d.set([245, 245, 245, 255], 0);
    expect(limitesDoProduto(d, 10, 10)).toBeNull();
  });
  it("produto alto e produto largo ocupam o mesmo espaço no quadrado", () => {
    const alto = encaixarNoQuadrado({ w: 100, h: 400 }, 600);
    const largo = encaixarNoQuadrado({ w: 400, h: 100 }, 600);
    expect(alto.h).toBeCloseTo(600 * 0.86);
    expect(largo.w).toBeCloseTo(600 * 0.86);
    expect(alto.y).toBeCloseTo(600 * 0.07);
    expect(alto.x + alto.w / 2).toBeCloseTo(300);
  });
});
