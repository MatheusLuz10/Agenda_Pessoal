import { createElement } from "react";
import type { ArteVitrine } from "@/modules/promocoes/Vitrine";
import { cervejasDoSlide, type ProdutoSite } from "@/modules/deu-sede/domain/site";
import { moeda } from "@/modules/deu-sede/domain/formatos";
import { urlFotoSite } from "@/modules/deu-sede/data/siteFotos";
import { CartaoCerveja } from "@/pages/contato/SlideCervejas";

/**
 * As cervejas do site como slides (vazio se o site estiver sem preços).
 * Usado no slide do site (/contato) e na aba Play do app (TV da loja).
 */
export function slidesCervejas(produtos: ProdutoSite[], mostrarPrecos: boolean, grande = false): ArteVitrine[] {
  if (!mostrarPrecos) return [];
  return cervejasDoSlide(produtos).map((p) => ({
    id: `cerveja-${p.id}`,
    rotulo: `${p.nome} ${moeda(p.preco ?? p.preco_embalagem ?? 0)}`,
    src: urlFotoSite(p.foto),
    alt: p.nome,
    conteudo: createElement(CartaoCerveja, { p, grande }),
  }));
}
