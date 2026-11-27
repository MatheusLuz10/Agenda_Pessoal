import { supabase } from "@/lib/supabaseClient";

// ENTREGAS DO BRASEIRO (migração 0074): pedido do cliente pelo app e a
// lista de corridas dos motoboys. As páginas do cliente (/pedir) e do
// motoboy (/entregador) não têm login: falam com o banco só pelas funções
// públicas da 0074. Aqui ficam essas chamadas e as contas (sem tela).

export type FormaEntrega = "pix" | "dinheiro" | "debito" | "credito";
export type StatusPedido = "recebido" | "aceito" | "em_entrega" | "entregue" | "recusado" | "cancelado";
export type Formato = "adicional" | "simples" | "jantinha" | "coberto_alho" | "coberto_verde" | "coberto_crocante";

export const ROTULO_FORMA: Record<FormaEntrega, string> = { pix: "PIX", dinheiro: "Dinheiro", debito: "Débito", credito: "Crédito" };
export const ROTULO_STATUS: Record<StatusPedido, string> = {
  recebido: "Pedido recebido",
  aceito: "Aceito — preparando",
  em_entrega: "Saiu para entrega",
  entregue: "Entregue",
  recusado: "Recusado",
  cancelado: "Cancelado",
};

export interface Local {
  endereco?: string;
  lat: number | null;
  lng: number | null;
}

export interface ItemPedidoCardapio {
  id: string;
  nome: string;
  descricao: string;
  categoria: "espetinhos" | "acompanhamentos";
  desenho: string;
  esgotado: boolean;
  preco: number;
  formatos: boolean;
  preco_simples: number | null;
  preco_jantinha: number | null;
  preco_coberto: number | null;
}

export interface CardapioPedido {
  aceitando: boolean;
  taxa_entrega: number;
  acrescimo_debito_pct: number;
  acrescimo_credito_pct: number;
  retirada: Local;
  whatsapp: string | null;
  itens: ItemPedidoCardapio[];
}

export interface ItemPedido {
  item_id: string;
  nome: string;
  formato: Formato | null;
  quantidade: number;
  preco_unitario: number;
  subtotal: number;
}

export interface PedidoCliente {
  id: string;
  numero: number;
  status: StatusPedido;
  motivo: string | null;
  itens: ItemPedido[];
  subtotal: number;
  taxa_entrega: number;
  acrescimo: number;
  total: number;
  pagamento: "antecipado" | "entrega";
  forma: FormaEntrega;
  pago: boolean;
  troco_para: number | null;
  criado_em: string;
  aceito_em: string | null;
  saiu_em: string | null;
  entregue_em: string | null;
  motoboy: { nome: string; placa: string; whatsapp: string } | null;
}

/** Corrida como o motoboy vê (os dados do cliente só depois de aceitar). */
export interface Corrida {
  id: string;
  numero: number;
  status: StatusPedido;
  criado_em: string;
  aceito_em: string | null;
  saiu_em: string | null;
  destino_texto: string;
  destino_lat: number;
  destino_lng: number;
  qtd_itens: number;
  taxa_motoboy: number;
  horario_combinado: string | null;
  pagamento: "antecipado" | "entrega";
  forma: FormaEntrega;
  pago: boolean;
  troco_para: number | null;
  cobrar: number;
  total: number;
  cliente_nome?: string;
  cliente_whatsapp?: string;
  itens?: ItemPedido[];
  observacoes?: string;
  minha_proposta?: { valor: number; horario: string; status: "aberta" | "aceita" | "recusada" } | null;
}

export interface PainelMotoboy {
  eu: { nome: string; placa: string; status: "pendente" | "aprovado" | "bloqueado" };
  retirada: Local;
  minha: Corrida | null;
  abertas: Corrida[];
  feitas_hoje: number;
  ganho_hoje: number;
}

const MIGRACAO = "supabase/deu-sede/0074_braseiro_entregas.sql";

/** Chama uma função pública da 0074 (sem login). */
export async function chamarPublico<T>(fn: string, payload: object = {}): Promise<T> {
  if (supabase) {
    const { data, error } = await supabase.rpc(fn, { p: payload });
    if (error) {
      if (/Could not find the function|does not exist/i.test(error.message)) throw new Error(`As entregas ainda não estão ligadas: rode o arquivo ${MIGRACAO} no SQL Editor.`);
      if (/fetch|network/i.test(error.message)) throw new Error("Sem internet. Tente de novo.");
      throw new Error(error.message);
    }
    return data as T;
  }
  // teste local (sem Supabase): banco do navegador
  const { bancoLocal } = await import("@/modules/deu-sede/data/bancoLocal");
  const db = await bancoLocal();
  const r = await db.query<{ r: T }>(`select public.${fn}($1::jsonb) as r`, [JSON.stringify(payload)]);
  return r.rows[0].r;
}

export const moeda = (v: number | null | undefined) => Number(v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const soDigitos = (t: string) => t.replace(/\D/g, "");

/** Preço do item no formato (igual ao banco: braseiro_preco_formato). */
export function precoItem(i: Pick<ItemPedidoCardapio, "formatos" | "preco" | "preco_simples" | "preco_jantinha" | "preco_coberto">, f: Formato | null): number | null {
  const n = (v: number | null | undefined) => (v === null || v === undefined ? null : Number(v));
  if (!i.formatos || !f || f === "adicional") return Number(i.preco);
  if (f === "simples") return n(i.preco_simples);
  if (f === "jantinha") return n(i.preco_jantinha);
  return n(i.preco_coberto);
}

/** Contas do pedido (as mesmas do banco; o banco confere de novo). */
export function totaisPedido(subtotal: number, c: Pick<CardapioPedido, "taxa_entrega" | "acrescimo_debito_pct" | "acrescimo_credito_pct">, forma: FormaEntrega | null) {
  const taxa = Number(c.taxa_entrega) || 0;
  const pct = forma === "debito" ? Number(c.acrescimo_debito_pct) : forma === "credito" ? Number(c.acrescimo_credito_pct) : 0;
  const acrescimo = Math.round((subtotal + taxa) * (pct || 0)) / 100;
  return { subtotal, taxa, pct: pct || 0, acrescimo, total: Math.round((subtotal + taxa + acrescimo) * 100) / 100 };
}

/** Distância em linha reta (km) — só para o motoboy ter uma ideia. */
export function distanciaKm(a: { lat: number | null; lng: number | null }, b: { lat: number | null; lng: number | null }): number | null {
  if (a.lat === null || a.lng === null || b.lat === null || b.lng === null) return null;
  const rad = (g: number) => (Number(g) * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

export const linkMapa = (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
export function linkRota(origem: { lat: number | null; lng: number | null }, destino: { lat: number; lng: number }) {
  const o = origem.lat !== null && origem.lng !== null ? `&origin=${origem.lat},${origem.lng}` : "";
  return `https://www.google.com/maps/dir/?api=1${o}&destination=${destino.lat},${destino.lng}&travelmode=driving`;
}
export const linkWhats = (numero: string, texto = "") => `https://wa.me/${soDigitos(numero).length <= 11 ? "55" : ""}${soDigitos(numero)}${texto ? `?text=${encodeURIComponent(texto)}` : ""}`;

/** Pega a localização do aparelho (o navegador pede permissão). */
export function pegarLocalizacao(): Promise<{ lat: number; lng: number; precisao: number }> {
  return new Promise((ok, falha) => {
    if (!("geolocation" in navigator)) return falha(new Error("Este aparelho não informa a localização."));
    navigator.geolocation.getCurrentPosition(
      (p) => ok({ lat: Math.round(p.coords.latitude * 1e7) / 1e7, lng: Math.round(p.coords.longitude * 1e7) / 1e7, precisao: Math.round(p.coords.accuracy) }),
      (e) =>
        falha(
          new Error(
            e.code === e.PERMISSION_DENIED
              ? "A localização está bloqueada. Libere a localização para este site nas configurações do navegador e toque de novo."
              : "Não deu para pegar a localização. Ligue o GPS e tente de novo.",
          ),
        ),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  });
}
