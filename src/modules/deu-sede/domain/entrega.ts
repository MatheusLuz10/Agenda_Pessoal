// ENTREGA E PEDIDOS PELO SITE (0091): carrinho do cliente, taxa pela
// distância (linha reta até a loja, em faixas de km) e a mensagem do
// WhatsApp. O banco confere tudo de novo quando o pedido vai pelo app.
import { moeda } from "@/modules/deu-sede/domain/formatos";

export interface FaixaEntrega {
  ate_km: number;
  taxa: number;
}

export interface ConfigEntregaSite {
  ativo: boolean;
  pedido_app: boolean;
  pedido_whatsapp: boolean;
  loja: { lat: number; lng: number } | null;
  faixas: FaixaEntrega[];
  aviso: string;
}

export const ENTREGA_PADRAO: ConfigEntregaSite = { ativo: false, pedido_app: false, pedido_whatsapp: true, loja: null, faixas: [], aviso: "" };

export interface ItemPedidoSite {
  produto_id: string;
  nome: string;
  /** true = caixa/fardo; false = unidade */
  embalagem: boolean;
  /** "Caixa c/ 12" (só quando embalagem) */
  rotuloEmbalagem?: string;
  /** null = preço escondido no site ("a confirmar") */
  preco: number | null;
  quantidade: number;
}

export type FormaPagamentoSite = "pix" | "dinheiro" | "cartao";
export const ROTULO_PAGAMENTO_SITE: Record<FormaPagamentoSite, string> = { pix: "Pix", dinheiro: "Dinheiro", cartao: "Cartão (maquininha)" };

export type StatusPedidoSite = "novo" | "aceito" | "saiu" | "concluido" | "cancelado";
export const ROTULO_STATUS_SITE: Record<StatusPedidoSite, string> = {
  novo: "Recebido, aguardando a loja",
  aceito: "Aceito, separando",
  saiu: "Saiu para entrega",
  concluido: "Concluído",
  cancelado: "Cancelado",
};

/** Pedido como o PDV recebe (linha de deusede.site_pedidos). */
export interface PedidoSite {
  id: string;
  numero: number;
  criado_em: string;
  nome: string;
  telefone: string;
  tipo: "entrega" | "retirada";
  endereco: string;
  referencia: string;
  lat: number | null;
  lng: number | null;
  distancia_km: number | null;
  taxa_entrega: number | null;
  forma_pagamento: FormaPagamentoSite;
  troco_para: number | null;
  observacao: string;
  itens: { produto_id: string; nome: string; quantidade: number; unidade_venda: "unidade" | "embalagem"; preco: number; embalagem: string | null }[];
  subtotal: number;
  status: StatusPedidoSite;
  motivo: string | null;
  atualizado_em: string;
  atualizado_por: string | null;
}

const num = (v: unknown): number | null => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? null : Number(v));

/** Arruma o que vem do banco (números como texto, faixas fora de ordem). */
export function lerConfigEntrega(v: unknown): ConfigEntregaSite {
  const c = (v ?? {}) as Partial<ConfigEntregaSite>;
  const faixas = (Array.isArray(c.faixas) ? c.faixas : [])
    .map((f) => ({ ate_km: num(f?.ate_km), taxa: num(f?.taxa) }))
    .filter((f): f is FaixaEntrega => f.ate_km !== null && f.taxa !== null)
    .sort((a, b) => a.ate_km - b.ate_km);
  const lat = num(c.loja?.lat);
  const lng = num(c.loja?.lng);
  return {
    ativo: !!c.ativo,
    pedido_app: !!c.pedido_app,
    pedido_whatsapp: c.pedido_whatsapp !== false,
    loja: lat !== null && lng !== null ? { lat, lng } : null,
    faixas,
    aviso: c.aviso ?? "",
  };
}

/** Distância em linha reta (km, 2 casas), igual à do banco. */
export function distanciaKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(h)) * 100) / 100;
}

/** Taxa da primeira faixa que cobre a distância; null = fora da área. */
export function taxaPorDistancia(faixas: FaixaEntrega[], km: number): number | null {
  const f = [...faixas].sort((a, b) => a.ate_km - b.ate_km).find((x) => km <= x.ate_km);
  return f ? f.taxa : null;
}

/** "Até 3 km: R$ 5,00 · Até 5 km: R$ 8,00" */
export function descreverFaixas(faixas: FaixaEntrega[]): string {
  return faixas.map((f) => `até ${String(f.ate_km).replace(".", ",")} km: ${f.taxa > 0 ? moeda(f.taxa) : "grátis"}`).join(" · ");
}

export const kmTexto = (km: number) => `${km.toFixed(1).replace(".", ",")} km`;

// ---------- carrinho
export const chaveItem = (i: Pick<ItemPedidoSite, "produto_id" | "embalagem">) => `${i.produto_id}|${i.embalagem ? "e" : "u"}`;

export function somarItem(carrinho: ItemPedidoSite[], item: ItemPedidoSite, delta: number): ItemPedidoSite[] {
  const k = chaveItem(item);
  const ja = carrinho.find((x) => chaveItem(x) === k);
  if (!ja) return delta > 0 ? [...carrinho, { ...item, quantidade: Math.min(999, delta) }] : carrinho;
  const q = Math.min(999, ja.quantidade + delta);
  return q <= 0 ? carrinho.filter((x) => chaveItem(x) !== k) : carrinho.map((x) => (chaveItem(x) === k ? { ...x, quantidade: q } : x));
}

export function totaisPedido(carrinho: ItemPedidoSite[], taxa: number | null) {
  const qtd = carrinho.reduce((s, i) => s + i.quantidade, 0);
  const semPreco = carrinho.some((i) => i.preco === null);
  const subtotal = Math.round(carrinho.reduce((s, i) => s + (i.preco ?? 0) * i.quantidade, 0) * 100) / 100;
  return { qtd, semPreco, subtotal, total: Math.round((subtotal + (taxa ?? 0)) * 100) / 100 };
}

/** Link do mapa com a localização do cliente. */
export const linkLocalizacao = (lat: number, lng: number) => `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`;

export interface DadosCheckout {
  nome: string;
  telefone: string;
  tipo: "entrega" | "retirada";
  endereco: string;
  referencia: string;
  local: { lat: number; lng: number } | null;
  km: number | null;
  taxa: number | null;
  forma: FormaPagamentoSite;
  troco: string;
  observacao: string;
}

/** Mensagem pronta do pedido para o WhatsApp. */
export function mensagemPedidoWhatsapp(carrinho: ItemPedidoSite[], d: DadosCheckout, numero?: number): string {
  const t = totaisPedido(carrinho, d.tipo === "entrega" ? d.taxa : 0);
  const l: string[] = [numero ? `Olá! Fiz o pedido nº ${numero} pelo site:` : "Olá! Quero fazer um pedido pelo site:", ""];
  for (const i of carrinho) {
    const nome = i.embalagem ? `${i.nome} (${i.rotuloEmbalagem ?? "caixa"})` : i.nome;
    l.push(`• ${i.quantidade}x ${nome}${i.preco !== null ? ` — ${moeda(i.preco * i.quantidade)}` : ""}`);
  }
  l.push("");
  if (!t.semPreco) l.push(`Produtos: ${moeda(t.subtotal)}`);
  if (d.tipo === "entrega") {
    l.push(d.taxa !== null ? `Entrega${d.km !== null ? ` (${kmTexto(d.km)})` : ""}: ${d.taxa > 0 ? moeda(d.taxa) : "grátis"}` : "Entrega: taxa a combinar");
    if (!t.semPreco && d.taxa !== null) l.push(`*Total: ${moeda(t.total)}*`);
    l.push("", `📍 Endereço: ${d.endereco.trim()}`);
    if (d.referencia.trim()) l.push(`Referência: ${d.referencia.trim()}`);
    if (d.local) l.push(`Localização: ${linkLocalizacao(d.local.lat, d.local.lng)}`);
  } else {
    if (!t.semPreco) l.push(`*Total: ${moeda(t.subtotal)}*`);
    l.push("", "🏪 Vou retirar na loja.");
  }
  l.push(`Pagamento: ${ROTULO_PAGAMENTO_SITE[d.forma]}${d.forma === "dinheiro" && d.troco.trim() ? ` (troco para R$ ${d.troco.trim()})` : ""}`);
  if (d.nome.trim()) l.push(`Nome: ${d.nome.trim()}`);
  if (d.observacao.trim()) l.push(`Obs.: ${d.observacao.trim()}`);
  return l.join("\n");
}
