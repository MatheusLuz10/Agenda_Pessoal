import { somenteDigitos } from "@/modules/deu-sede/domain/formatos";
import { linkWhatsapp, numeroWhatsapp } from "@/modules/deu-sede/domain/whatsapp";

// CLIENTE FIEL (0102): pontos por compra que viram prêmio (ex.: 1 latinha).
// O cliente é identificado pelo WhatsApp. As contas de verdade ficam no
// banco; aqui só o que as telas precisam para mostrar e montar mensagens.

/** Pontos do cliente (fidelidade_cliente / deusede_site_pontos). */
export interface PontosCliente {
  ativo: boolean;
  saldo: number;
  vence_em?: string | null;
  a_vencer?: number;
  telefone?: string | null;
  nome?: string | null;
  pontos_premio?: number;
  premios?: number;
  falta?: number;
  premio?: { produto_id: string; nome: string; ativo: boolean; custo: number | null; estoque: number } | null;
  pode_trocar?: boolean;
  trocou?: string;
}

export interface ConfigFidelidade {
  ativo: boolean;
  pontos_por_real: number;
  pontos_premio: number;
  premio_produto_id: string | null;
  validade_dias: number;
  balcao_ativo: boolean;
  atualizado_em: string | null;
  atualizado_por: string | null;
}

export interface DadosFidelidade {
  config: ConfigFidelidade;
  premio: PontosCliente["premio"];
  sugestao: { produto_id: string; nome: string; custo: number } | null;
  clientes: { telefone: string; nome: string | null; saldo: number; vence_em: string | null; a_vencer: number; ultima_compra: string | null }[];
  trocas: { id: number; quando: string; telefone: string; pontos: number; produto: string | null; custo: number | null; quem: string | null }[];
  totais: { pontos_dados: number; trocas: number; clientes: number };
}

/** WhatsApp como o banco guarda: só números, sem o 55 do Brasil. */
export function foneFidelidade(texto: string | null | undefined): string | null {
  const d = somenteDigitos(texto).replace(/^0+/, "");
  if (d.length < 10) return null;
  return (d.length === 12 || d.length === 13) && d.startsWith("55") ? d.slice(2) : d;
}

/** (93) 98888-1020 */
export function foneBonito(tel: string | null | undefined): string {
  const d = foneFidelidade(tel);
  if (!d) return tel ?? "";
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return d;
}

/** Quantos prêmios cabem no saldo. */
export function premiosDoSaldo(saldo: number, pontosPremio: number): number {
  return pontosPremio > 0 ? Math.floor(Math.max(saldo, 0) / pontosPremio) : 0;
}

/** Mensagem pronta para o atendente mandar ao cliente (ele revisa e envia). */
export function mensagemPremio(p: { nome?: string | null; saldo: number; premio?: string | null; premios: number; loja?: string }): string {
  const primeiro = (p.nome ?? "").trim().split(/\s+/)[0];
  const loja = p.loja?.trim() || "Deu Sede";
  const oi = primeiro ? `Oi, ${primeiro}!` : "Oi!";
  const premio = p.premio?.trim() ? `${p.premios > 1 ? `${p.premios} unidades de ` : "1 "}${p.premio.trim()}` : `${p.premios > 1 ? `${p.premios} prêmios` : "1 prêmio"}`;
  return `${oi} Aqui é da ${loja} 🍻\nVocê juntou ${p.saldo} pontos e ganhou ${premio}! É só pedir para trocar na sua próxima compra.`;
}

/** Link do WhatsApp do cliente com a mensagem pronta (nada é enviado sozinho). */
export function linkPremioWhatsapp(tel: string | null | undefined, mensagem: string): string | null {
  const n = numeroWhatsapp(foneFidelidade(tel));
  return n ? linkWhatsapp(n, mensagem) : null;
}
