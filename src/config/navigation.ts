import { Flame, House, ScanBarcode, ShoppingCart } from "lucide-react";
import type { ItemMenu } from "@/components/layout/Shell";

// Menu do app (lateral no computador, barra inferior no celular — ver
// components/layout/Shell). O assistente continua como balão flutuante
// (AssistantWidget), não como aba.
export const NAV_ITEMS: ItemMenu[] = [
  // Página inicial: promoções do BRASEIRO e da DEU SEDE! (o Calendário saiu do app).
  { key: "inicio", to: "/", label: "Início", shortLabel: "Início", icon: House, end: true, noCelular: true },
  // Abre a administração (compras, estoque, financeiro...), que tem menu próprio.
  { key: "deu-sede", to: "/deu-sede", label: "ADM - DEU SEDE!", shortLabel: "ADM", icon: ShoppingCart, noCelular: true },
  { key: "pdv", to: "/pdv", label: "PDV", shortLabel: "PDV", icon: ScanBarcode, noCelular: true },
  // Espetinhos: aba própria, preto e vermelho (ver modules/braseiro).
  { key: "braseiro", to: "/braseiro", label: "BRASEIRO", shortLabel: "Braseiro", icon: Flame, noCelular: true },
];
