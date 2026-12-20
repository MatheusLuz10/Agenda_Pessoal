import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { aceitaPedidoAgora } from "@/modules/deu-sede/domain/horarioPedidos";
import { chaveItem, ENTREGA_PADRAO, lerConfigEntrega, somarItem, type ConfigEntregaSite, type ItemPedidoSite } from "@/modules/deu-sede/domain/entrega";

// PEDIDO E ENTREGA PELO SITE (0091). O carrinho e os dados do cliente
// ficam só neste aparelho (para não perder ao fechar a página).

export const CHAVE_CARRINHO = "deusede.site.carrinho";
export const CHAVE_CLIENTE = "deusede.site.cliente";
export const CHAVE_ULTIMO = "deusede.site.ultimo-pedido";

export function ler<T>(chave: string, padrao: T): T {
  try {
    const t = localStorage.getItem(chave);
    return t ? (JSON.parse(t) as T) : padrao;
  } catch {
    return padrao;
  }
}
export function guardar(chave: string, v: unknown) {
  try {
    if (v === null) localStorage.removeItem(chave);
    else localStorage.setItem(chave, JSON.stringify(v));
  } catch {
    /* sem armazenamento: vale enquanto a página está aberta */
  }
}

export function useCarrinho() {
  const [itens, setItens] = useState<ItemPedidoSite[]>(() => {
    const v = ler<ItemPedidoSite[]>(CHAVE_CARRINHO, []);
    return Array.isArray(v) ? v.filter((i) => i && i.produto_id && i.quantidade > 0) : [];
  });
  useEffect(() => guardar(CHAVE_CARRINHO, itens.length ? itens : null), [itens]);
  // fora do horário de pedidos (18h às 23h) não entra nada novo: abre o aviso
  const [avisoHorario, setAvisoHorario] = useState(false);
  const somar = useCallback((item: ItemPedidoSite, delta: number) => {
    if (delta > 0 && !aceitaPedidoAgora()) return setAvisoHorario(true);
    setItens((c) => somarItem(c, item, delta));
  }, []);
  const fecharAvisoHorario = useCallback(() => setAvisoHorario(false), []);
  const limpar = useCallback(() => setItens([]), []);
  const qtdDe = useCallback((item: Pick<ItemPedidoSite, "produto_id" | "embalagem">) => itens.find((x) => chaveItem(x) === chaveItem(item))?.quantidade ?? 0, [itens]);
  return { itens, somar, limpar, qtdDe, avisoHorario, fecharAvisoHorario };
}
export type Carrinho = ReturnType<typeof useCarrinho>;

/** Como funciona a entrega (se a 0091 ainda não rodou, só WhatsApp e retirada). */
export function useEntrega(): ConfigEntregaSite {
  const [c, setC] = useState<ConfigEntregaSite>(ENTREGA_PADRAO);
  useEffect(() => {
    let vivo = true;
    supabase
      ?.rpc("deusede_site_entrega")
      .then(({ data, error }) => {
        if (vivo && !error && data) setC(lerConfigEntrega(data));
      }, () => undefined);
    return () => {
      vivo = false;
    };
  }, []);
  return c;
}

