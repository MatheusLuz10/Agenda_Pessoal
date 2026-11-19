import {
  ChartColumn,
  ShoppingBasket,
  LayoutDashboard,
  Scale,
  Megaphone,
  Package,
  PackageCheck,
  Warehouse,
  Settings,
  ShoppingCart,
  Store,
  Wallet,
  type LucideIcon,
} from "lucide-react";

// Base de todas as rotas da distribuidora.
export const DEU_SEDE_BASE = "/deu-sede";

/** Caminho dentro do DEU SEDE! (ex.: rota("pedidos", id)). */
export function rota(...partes: (string | number)[]): string {
  return [DEU_SEDE_BASE, ...partes].join("/");
}

// Fonte única do menu (lateral no computador, barra inferior no celular).
export interface ModuleInfo {
  key: string;
  to: string;
  label: string;
  /** Rótulo curto para a barra inferior do celular. */
  shortLabel: string;
  icon: LucideIcon;
  /** Aparece direto na barra inferior do celular (o resto fica em "Mais"). */
  noCelular: boolean;
  /** Posição na barra inferior do celular (menor primeiro). */
  ordemCelular?: number;
}

export const MODULES: ModuleInfo[] = [
  { key: "painel", to: DEU_SEDE_BASE, label: "Painel inicial", shortLabel: "Painel", icon: LayoutDashboard, noCelular: false },
  // PDV (vender): abre a tela do caixa; no celular fica na barra de baixo
  { key: "pdv", to: "/pdv", label: "PDV", shortLabel: "PDV", icon: ShoppingBasket, noCelular: true, ordemCelular: 3 },
  { key: "pedidos", to: rota("pedidos"), label: "Pedidos de compra", shortLabel: "Pedidos", icon: ShoppingCart, noCelular: false },
  { key: "contas", to: rota("contas"), label: "Contas a pagar", shortLabel: "Contas", icon: Wallet, noCelular: false },
  { key: "recebimentos", to: rota("recebimentos"), label: "Recebimentos", shortLabel: "Receber", icon: PackageCheck, noCelular: false },
  { key: "estoque", to: rota("estoque"), label: "Estoque", shortLabel: "Estoque", icon: Warehouse, noCelular: true, ordemCelular: 2 },
  { key: "produtos", to: rota("produtos"), label: "Produtos", shortLabel: "Produtos", icon: Package, noCelular: true, ordemCelular: 1 },
  { key: "fornecedores", to: rota("fornecedores"), label: "Fornecedores", shortLabel: "Fornec.", icon: Store, noCelular: false },
  { key: "relatorios", to: rota("relatorios"), label: "Relatórios", shortLabel: "Relatórios", icon: ChartColumn, noCelular: false },
  { key: "comparar", to: rota("comparar-precos"), label: "Comparar preços", shortLabel: "Comparar", icon: Scale, noCelular: false },
  { key: "avisos", to: rota("avisos"), label: "Avisos ADM", shortLabel: "Avisos", icon: Megaphone, noCelular: false },
  { key: "configuracoes", to: rota("configuracoes"), label: "Configurações", shortLabel: "Config.", icon: Settings, noCelular: false },
];
