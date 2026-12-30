import {
  Activity,
  Banknote,
  Bike,
  ChartColumn,
  CreditCard,
  FolderOpen,
  HeartPulse,
  ListChecks,
  Globe,
  LayoutDashboard,
  MonitorPlay,
  Scale,
  Megaphone,
  Package,
  PiggyBank,
  Receipt,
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

/**
 * "Avisos ADM" em standby: fora do menu e a rota volta para o Painel.
 * O código (pages/AvisosAdmPage.tsx) e os dados no banco continuam guardados.
 * Para ligar de novo, troque para true.
 */
export const AVISOS_ADM_ATIVO = false;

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
  /** fora do menu (a tela continua existindo pelos links); o login "só pedidos" ainda vê Compras */
  oculto?: boolean;
}

export const MODULES: ModuleInfo[] = [
  { key: "produtos", to: rota("produtos"), label: "Produtos", shortLabel: "Produtos", icon: Package, noCelular: true },
  { key: "estoque", to: rota("estoque"), label: "Estoque", shortLabel: "Estoque", icon: Warehouse, noCelular: true },
  { key: "pdv", to: "/pdv", label: "PDV", shortLabel: "PDV", icon: CreditCard, noCelular: true },
  { key: "painel", to: DEU_SEDE_BASE, label: "Painel inicial", shortLabel: "Painel", icon: LayoutDashboard, noCelular: false },
  { key: "pedidos", to: rota("pedidos"), label: "Compras", shortLabel: "Compras", icon: ShoppingCart, noCelular: true, activePaths: [rota("recebimentos")], oculto: true },
  // checklist do dia (0111)
  { key: "rotinas", to: rota("rotinas"), label: "Rotinas", shortLabel: "Rotinas", icon: ListChecks, noCelular: false },
  // saldo, movimentação manual (entrou / saiu) e extrato do caixa
  { key: "caixa", to: rota("caixa"), label: "Caixa", shortLabel: "Caixa", icon: Banknote, noCelular: false },
  { key: "contas", to: rota("contas"), label: "Contas a pagar", shortLabel: "Contas", icon: Wallet, noCelular: false },
  { key: "saude", to: rota("saude-financeira"), label: "Saúde financeira", shortLabel: "Saúde", icon: HeartPulse, noCelular: false },
  // quanto tirar do caixa e guardar (0108). Só no login do Matheus Luz: o menu esconde dos outros
  { key: "caixinha", to: rota("caixinha"), label: "Caixinhas", shortLabel: "Caixinhas", icon: PiggyBank, noCelular: false },
  { key: "fornecedores", to: rota("fornecedores"), label: "Fornecedores", shortLabel: "Fornec.", icon: Store, noCelular: false },
  { key: "vendas", to: rota("vendas"), label: "Gestão de vendas", shortLabel: "Vendas", icon: Receipt, noCelular: false },
  { key: "relatorios", to: rota("relatorios"), label: "Relatórios", shortLabel: "Relatórios", icon: ChartColumn, noCelular: false },
  { key: "comparar", to: rota("comparar-precos"), label: "Comparar preços", shortLabel: "Comparar", icon: Scale, noCelular: false, oculto: true },
  { key: "avisos", to: rota("avisos"), label: "Avisos ADM", shortLabel: "Avisos", icon: Megaphone, noCelular: false, oculto: !AVISOS_ADM_ATIVO },
  // aba Play (24/12): cervejas com preço em tela cheia, para a TV da loja
  { key: "tv", to: rota("tv"), label: "Play na TV", shortLabel: "Play", icon: MonitorPlay, noCelular: false },
  { key: "site", to: rota("site"), label: "Site para clientes", shortLabel: "Site", icon: Globe, noCelular: false },
  // quem acessa o site, clientes, horários e a pesquisa de satisfação (0125). Só no login do Matheus Luz
  { key: "acessos", to: rota("acessos"), label: "Acessos e clientes", shortLabel: "Acessos", icon: Activity, noCelular: false },
  { key: "motoboys", to: rota("motoboys"), label: "Motoboys", shortLabel: "Motoboys", icon: Bike, noCelular: false },
  // particular do Matheus Luz (o menu só mostra para ele)
  { key: "documentos", to: rota("documentos"), label: "Documentos", shortLabel: "Docs", icon: FolderOpen, noCelular: false },
  { key: "configuracoes", to: rota("configuracoes"), label: "Configurações", shortLabel: "Config.", icon: Settings, noCelular: false },
];
