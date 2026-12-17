import { useEffect, useRef } from "react";
import { useAoVivo, useConsulta } from "@/modules/deu-sede/data/cliente";
import type { PedidoSite } from "@/modules/deu-sede/domain/entrega";

// PEDIDOS DO SITE (0091) no PDV: confere a cada 15 s e, quando chega
// pedido novo, toca um aviso curto (o PDV costuma ficar aberto no balcão).

export interface ListaPedidosSite {
  novos: number;
  pedidos: PedidoSite[];
}

function bip() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [0, 0.25].forEach((t) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.2);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.22);
    });
    setTimeout(() => void ctx.close(), 1000);
  } catch {
    /* sem som */
  }
}

/** Quantos pedidos novos (sem aceitar) há; toca o aviso quando aumenta. */
export function useNovosPedidosSite(): number {
  useAoVivo("pedidos_site", 15);
  const { dados } = useConsulta<ListaPedidosSite>("site_pedidos_listar", { abertos: true });
  const novos = Number(dados?.novos ?? 0);
  const antes = useRef<number | null>(null);
  useEffect(() => {
    if (antes.current !== null && novos > antes.current) bip();
    antes.current = novos;
  }, [novos]);
  return novos;
}
