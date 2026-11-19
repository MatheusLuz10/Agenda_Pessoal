import {
  ChartColumn,
  CreditCard,
  FolderOpen,
  LayoutDashboard,
  PiggyBank,
  Scale,
  Megaphone,
  ScrollText,
  Package,
  Warehouse,
  Settings,
  ShoppingCart,
  ShieldAlert,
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
  /** caminhos que continuam pertencendo a esta aba compartilhada */
  activePaths?: string[];
}

export const MODULES: ModuleInfo[] = [
  { key: "produtos", to: rota("produtos"), label: "Produtos", shortLabel: "Produtos", icon: Package, noCelular: true },
  { key: "estoque", to: rota("estoque"), label: "Estoque", shortLabel: "Estoque", icon: Warehouse, noCelular: true },
  { key: "pdv", to: "/pdv", label: "PDV", shortLabel: "PDV", icon: CreditCard, noCelular: true },
  { key: "painel", to: DEU_SEDE_BASE, label: "Painel inicial", shortLabel: "Painel", icon: LayoutDashboard, noCelular: false },
  { key: "pedidos", to: rota("pedidos"), label: "Compras", shortLabel: "Compras", icon: ShoppingCart, noCelular: true, activePaths: [rota("recebimentos")] },
  { key: "contas", to: rota("contas"), label: "Contas a pagar", shortLabel: "Contas", icon: Wallet, noCelular: false },
  { key: "risco", to: rota("risco"), label: "Sistema de risco", shortLabel: "Risco", icon: ShieldAlert, noCelular: false },
  { key: "fornecedores", to: rota("fornecedores"), label: "Fornecedores", shortLabel: "Fornec.", icon: Store, noCelular: false },
  { key: "relatorios", to: rota("relatorios"), label: "Relatórios", shortLabel: "Relatórios", icon: ChartColumn, noCelular: false },
  { key: "comparar", to: rota("comparar-precos"), label: "Comparar preços", shortLabel: "Comparar", icon: Scale, noCelular: false },
  { key: "avisos", to: rota("avisos"), label: "Avisos ADM", shortLabel: "Avisos", icon: Megaphone, noCelular: false },
  { key: "registros", to: rota("registros"), label: "Registros", shortLabel: "Registros", icon: ScrollText, noCelular: false },
  // particular do Matheus Luz (o menu só mostra para ele)
  { key: "documentos", to: rota("documentos"), label: "Documentos", shortLabel: "Docs", icon: FolderOpen, noCelular: false },
  { key: "contas_pessoais", to: rota("contas-pessoais"), label: "Contas pessoais", shortLabel: "Pessoal", icon: PiggyBank, noCelular: false },
  { key: "configuracoes", to: rota("configuracoes"), label: "Configurações", shortLabel: "Config.", icon: Settings, noCelular: false },
];
