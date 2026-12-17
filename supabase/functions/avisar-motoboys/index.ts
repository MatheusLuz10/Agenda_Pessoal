// AVISAR MOTOBOYS (0092): manda o aviso na barra de notificação do
// celular de todos os motoboys ativos quando a loja confirma um pedido de
// entrega. Chamada pelo PDV (usuário logado) com { pedido_id }.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const moeda = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    // quem chamou precisa poder ver os pedidos do site (o banco confere)
    const usuario = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const permissao = await usuario.schema("deusede").rpc("site_pedidos_listar", { p: { abertos: true } });
    if (permissao.error) return resposta({ erro: "sem permissão" }, 403);

    const { pedido_id } = await req.json();
    const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { db: { schema: "deusede" } });
    const { data: pedido } = await db.from("site_pedidos").select("numero, endereco, distancia_km, taxa_entrega, status, tipo, motoboy_id").eq("id", pedido_id).maybeSingle();
    if (!pedido || pedido.status !== "aceito" || pedido.tipo !== "entrega" || pedido.motoboy_id) return resposta({ enviados: 0 });

    const { data: cfg } = await db.from("push_config").select("*").eq("id", 1).maybeSingle();
    if (!cfg) return resposta({ erro: "chaves de aviso não configuradas" }, 500);
    webpush.setVapidDetails(cfg.contato, cfg.vapid_publica, cfg.vapid_privada);

    const { data: ativos } = await db.from("motoboys").select("id").eq("status", "ativo");
    const ids = (ativos ?? []).map((m) => m.id);
    if (!ids.length) return resposta({ enviados: 0 });
    const { data: assinaturas } = await db.from("motoboy_push").select("id, assinatura").in("motoboy_id", ids);

    const aviso = JSON.stringify({
      title: `🛵 Nova entrega${pedido.taxa_entrega !== null ? `: ${moeda(Number(pedido.taxa_entrega))}` : ""}`,
      body: `Pedido nº ${pedido.numero} · ${pedido.endereco}${pedido.distancia_km !== null ? ` · ${String(pedido.distancia_km).replace(".", ",")} km` : ""}. Toque para pegar.`,
      url: "/entregador",
      tag: `pedido-${pedido.numero}`,
    });
    let enviados = 0;
    await Promise.all(
      (assinaturas ?? []).map(async (a) => {
        try {
          await webpush.sendNotification(a.assinatura, aviso, { TTL: 600, urgency: "high" });
          enviados++;
        } catch (e) {
          // celular que desligou os avisos: apaga a assinatura
          const st = (e as { statusCode?: number }).statusCode;
          if (st === 404 || st === 410) await db.from("motoboy_push").delete().eq("id", a.id);
        }
      }),
    );
    return resposta({ enviados });
  } catch (e) {
    return resposta({ erro: (e as Error).message }, 500);
  }
});
