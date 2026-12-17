import type { ArteVitrine } from "@/modules/promocoes/Vitrine";

// ARTES PRONTAS DA DEU SEDE! (combos): a foto já traz o texto e o preço, então
// aparecem inteiras na vitrine (a do meio em destaque). Arquivos em public/promocoes/.
export const ARTES_DEU_SEDE: ArteVitrine[] = [
  // posts do Instagram @distr.deusede (mesmas artes publicadas)
  { id: "promocao-monster-r11", rotulo: "Promoção Monster R$ 11", src: "/promocoes/promocao-monster-r11.webp", alt: "Promoção: Monster Energy 473 ml por R$ 11" },
  { id: "copao-r10", rotulo: "Copão a partir de R$ 10", src: "/promocoes/copao-r10.webp", alt: "Copão a partir de R$ 10,00 na Deu Sede" },
  { id: "combo-dreher", rotulo: "Combo Dreher", src: "/promocoes/combo-dreher.webp", alt: "Combo Dreher: 1 Dreher 900 ml + 1 Baly 2 L + 3 gelos de sabor" },
  { id: "combo-busca-brisa", rotulo: "Combo Busca Brisa", src: "/promocoes/combo-busca-brisa.webp", alt: "Combo Busca Brisa: 1 Busca Brisa 1 L + 1 Baly Tadaly 2 L + gelo azul" },
  { id: "vodka-classica", rotulo: "Combos Vodka linha clássica", src: "/promocoes/combos-vodka-classica.webp", alt: "Combos vodka linha clássica: Rustoff ou Eternity + Baly 2 L + 3 gelos de sabor" },
  { id: "vodka-especial", rotulo: "Combos Vodka linha especial", src: "/promocoes/combos-vodka-especial.webp", alt: "Combos vodka linha especial: Smirnoff + Baly, Monster ou Red Bull + 3 gelos de sabor" },
  { id: "vodka-absolut", rotulo: "Combos Vodka Absolut", src: "/promocoes/combos-vodka-absolut.webp", alt: "Combos vodka linha premium: Absolut + 2 Monster ou 3 Red Bull + 3 gelos de sabor" },
];
// Usadas no Início do app e no site para os clientes (/contato): trocar aqui muda nos dois.
