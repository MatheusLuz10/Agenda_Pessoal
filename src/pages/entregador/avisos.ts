import { supabase } from "@/lib/supabaseClient";

// AVISO NA BARRA DE NOTIFICAÇÃO DO MOTOBOY (0092, Web Push, grátis).
// Chave PÚBLICA do servidor de avisos (a privada fica só no banco).
export const VAPID_PUBLICA = "BEDh4s6ADvPoqqoO55kHYmLWiVC3Ysn094au2mva4dsiBY5lzYYhZLAdhTvwpwaDGmXTgx6gmXhg0blx5wDQE3E";

export type EstadoAvisos = "sem_suporte" | "bloqueado" | "desligado" | "ligado";

export const temSuporteAvisos = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** iPhone só recebe aviso com o site instalado na Tela de Início. */
export const ehIphoneSemInstalar = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) && !(window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone);

function chaveParaBytes(base64: string): Uint8Array<ArrayBuffer> {
  const b = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** A assinatura foi feita com a chave atual? (a chave foi trocada em dez/2026) */
function mesmaChave(sub: PushSubscription): boolean {
  const k = sub.options?.applicationServerKey;
  if (!k) return true;
  const a = new Uint8Array(k);
  const b = chaveParaBytes(VAPID_PUBLICA);
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

export async function estadoAvisos(): Promise<EstadoAvisos> {
  if (!temSuporteAvisos()) return "sem_suporte";
  if (Notification.permission === "denied") return "bloqueado";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && mesmaChave(sub) && Notification.permission === "granted" ? "ligado" : "desligado";
}

/** Pede permissão, assina os avisos e guarda no banco (pelo link pessoal). */
export async function ligarAvisos(acesso: string): Promise<EstadoAvisos> {
  if (!temSuporteAvisos()) return "sem_suporte";
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return perm === "denied" ? "bloqueado" : "desligado";
  const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
  await navigator.serviceWorker.ready;
  let antiga = await reg.pushManager.getSubscription();
  if (antiga && !mesmaChave(antiga)) {
    await antiga.unsubscribe();
    antiga = null;
  }
  const sub = antiga ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chaveParaBytes(VAPID_PUBLICA) }));
  if (!supabase) throw new Error("Sem conexão.");
  const { error } = await supabase.rpc("deusede_motoboy_push_salvar", { p_acesso: acesso, p_assinatura: sub.toJSON() });
  if (error) throw new Error(error.message);
  return "ligado";
}

/** PDV: depois de confirmar um pedido de entrega, avisa os motoboys (não trava se falhar). */
export function avisarMotoboys(pedidoId: string) {
  void supabase?.functions.invoke("avisar-motoboys", { body: { pedido_id: pedidoId } }).catch(() => undefined);
}
