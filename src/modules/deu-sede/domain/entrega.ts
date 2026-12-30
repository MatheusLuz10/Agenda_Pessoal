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
  /** id do produto; num combo, o id do combo; numa promoção, o id da promoção */
  produto_id: string;
  /** 0094: o carrinho também leva combo e promoção (sem tipo = produto) */
  tipo?: "produto" | "combo" | "promocao";
  nome: string;
  /** true = caixa/fardo; false = unidade */
  embalagem: boolean;
  /** "Caixa c/ 12" (só quando embalagem) */
  rotuloEmbalagem?: string;
  /** null = preço escondido no site ("a confirmar") */
  preco: number | null;
  quantidade: number;
  /** cerveja 600ml: só para consumo no local, sem entrega (pedido de 20/12) */
  consumoNoLocal?: boolean;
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
  /** 0092: quem levou (o motoboy pega pela tela dele) e quando marcou entregue */
  motoboy?: string | null;
  motoboy_telefone?: string | null;
  entregue_em?: string | null;
  /** 0114: pedido agendado, pago antes no Pix (comprovante = caminho no Storage privado) */
  agendado_para?: string | null;
  pix_valor?: number | null;
  comprovante?: string | null;
  comprovante_em?: string | null;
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
export const chaveItem = (i: Pick<ItemPedidoSite, "produto_id" | "embalagem" | "tipo">) =>
  `${i.tipo && i.tipo !== "produto" ? `${i.tipo}:` : ""}${i.produto_id}|${i.embalagem ? "e" : "u"}`;

/** O que aparece embaixo do nome no carrinho: "Unidade", "Caixa c/ 12", "Combo"... */
export function rotuloItemSite(i: Pick<ItemPedidoSite, "tipo" | "embalagem" | "rotuloEmbalagem">): string {
  if (i.tipo === "combo") return "Combo";
  if (i.tipo === "promocao") return "Promoção";
  return i.embalagem ? (i.rotuloEmbalagem ?? "Caixa") : "Unidade";
}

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

/** Rota até o cliente, saindo de onde o motoboy está. */
export const linkRota = (destino: string) => `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(destino)}`;

/** Código do pedido como o cliente vê: 14 → "0014". */
export const codigoPedido = (numero: number | string) => String(numero).padStart(4, "0");

export interface DadosCheckout {
  nome: string;
  telefone: string;
  tipo: "entrega" | "retirada";
  /** rua e número */
  endereco: string;
  bairro: string;
  referencia: string;
  local: { lat: number; lng: number } | null;
  km: number | null;
  taxa: number | null;
  forma: FormaPagamentoSite;
  troco: string;
  observacao: string;
}

/** "Rua A, 10 — Centro" */
export const enderecoCompleto = (d: Pick<DadosCheckout, "endereco" | "bairro">) => [d.endereco.trim(), d.bairro.trim()].filter(Boolean).join(" — ");

/** "(93) 99999-1234" */
export function telefoneBR(t: string): string {
  const d = t.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return t.trim();
}

/**
 * O que falta para o pedido sair certo (null = tudo certo). O site só
 * manda o pedido com nome, WhatsApp e, na entrega, rua com número, bairro
 * e ponto de referência.
 */
export function faltaNoPedido(d: DadosCheckout, qtdItens: number, foraDaArea: boolean): string | null {
  if (qtdItens === 0) return "Seu pedido está vazio.";
  if (d.nome.trim().length < 2) return "Escreva seu nome.";
  const tel = d.telefone.replace(/\D/g, "");
  if (tel.length < 10 || tel.length > 13) return "Escreva seu WhatsApp com DDD (ex.: 93 99999-1234).";
  if (d.tipo === "entrega") {
    if (d.endereco.trim().length < 5) return "Escreva a rua da entrega.";
    if (!/\d|s\/?n/i.test(d.endereco)) return "Coloque o número da casa (ou s/n).";
    if (d.bairro.trim().length < 3) return "Escreva o bairro.";
    if (d.referencia.trim().length < 3) return "Escreva um ponto de referência (ex.: perto da escola, casa azul).";
    if (foraDaArea) return "Esse endereço fica fora da nossa área de entrega. Escolha retirar na loja.";
  }
  return null;
}

/** Mensagem pronta do pedido para o WhatsApp. */
export function mensagemPedidoWhatsapp(carrinho: ItemPedidoSite[], d: DadosCheckout, numero?: number): string {
  const t = totaisPedido(carrinho, d.tipo === "entrega" ? d.taxa : 0);
  const l: string[] = [numero ? `*Pedido nº ${numero} pelo site*` : "*Novo pedido pelo site*", ""];
  l.push(`👤 Nome: ${d.nome.trim()}`);
  if (d.telefone.trim()) l.push(`📱 WhatsApp: ${telefoneBR(d.telefone)}`);
  l.push("", "*Itens:*");
  for (const i of carrinho) {
    const nome = i.tipo === "combo" || i.tipo === "promocao" ? i.nome : i.embalagem ? `${i.nome} (${i.rotuloEmbalagem ?? "caixa"})` : i.nome;
    l.push(`• ${i.quantidade}x ${nome}${i.consumoNoLocal ? " (consumo no local)" : ""}${i.preco !== null ? ` — ${moeda(i.preco * i.quantidade)}` : ""}`);
  }
  l.push("");
  if (!t.semPreco) l.push(`Produtos: ${moeda(t.subtotal)}`);
  if (d.tipo === "entrega") {
    l.push(d.taxa !== null ? `Entrega${d.km !== null ? ` (${kmTexto(d.km)})` : ""}: ${d.taxa > 0 ? moeda(d.taxa) : "grátis"}` : "Entrega: taxa a combinar");
    if (!t.semPreco && d.taxa !== null) l.push(`*Total: ${moeda(t.total)}*`);
    l.push("", "*🛵 Entrega*", `📍 Endereço: ${enderecoCompleto(d)}`);
    if (d.referencia.trim()) l.push(`Referência: ${d.referencia.trim()}`);
    if (d.local) l.push(`Localização: ${linkLocalizacao(d.local.lat, d.local.lng)}`);
  } else {
    if (!t.semPreco) l.push(`*Total: ${moeda(t.subtotal)}*`);
    l.push("", carrinho.some((i) => i.consumoNoLocal) ? "*🍺 Na loja: cerveja 600ml é consumo no local*" : "*🏪 Vou retirar na loja*");
  }
  l.push("", `💳 Pagamento: ${ROTULO_PAGAMENTO_SITE[d.forma]}${d.forma === "dinheiro" && d.troco.trim() ? ` (troco para R$ ${d.troco.trim()})` : ""}`);
  if (d.observacao.trim()) l.push(`📝 Obs.: ${d.observacao.trim()}`);
  return l.join("\n");
}
