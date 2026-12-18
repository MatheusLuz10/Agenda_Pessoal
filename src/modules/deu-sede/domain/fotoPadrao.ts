// FOTO PADRONIZADA (18/12, pedido do dono: "padronize o tamanho da foto").
// Cada foto chega de um jeito: umas com muito fundo branco em volta, outras
// largas, outras recortadas. Aqui achamos onde o produto está na foto (o que
// não é fundo branco nem transparente) e encaixamos esse pedaço num quadrado
// com a mesma margem para todos. Assim todo produto aparece do mesmo tamanho.

export interface Retangulo {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Margem em volta do produto no quadrado final (fração do lado). */
export const MARGEM_PADRAO = 0.07;

/**
 * Retângulo do produto na imagem (pixels RGBA, como no ImageData do canvas).
 * Fundo = branco ou transparente. `limiar` é o quanto um pixel precisa se
 * afastar do branco para contar como produto. Sem nada além do fundo: null.
 */
export function limitesDoProduto(
  dados: ArrayLike<number>,
  largura: number,
  altura: number,
  limiar = 24,
): Retangulo | null {
  let x0 = largura;
  let y0 = altura;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) {
      const i = (y * largura + x) * 4;
      const a = dados[i + 3] / 255;
      // pixel sobre fundo branco (o transparente vira branco)
      const menor = Math.min(dados[i], dados[i + 1], dados[i + 2]) * a + 255 * (1 - a);
      if (255 - menor <= limiar) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return null;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/**
 * Onde desenhar o produto num quadrado de `lado` px: o maior tamanho que cabe
 * deixando a margem, centralizado.
 */
export function encaixarNoQuadrado(produto: Pick<Retangulo, "w" | "h">, lado: number, margem = MARGEM_PADRAO): Retangulo {
  const util = lado * (1 - 2 * margem);
  const escala = Math.min(util / produto.w, util / produto.h);
  const w = produto.w * escala;
  const h = produto.h * escala;
  return { x: (lado - w) / 2, y: (lado - h) / 2, w, h };
}
