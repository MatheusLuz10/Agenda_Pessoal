import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { aindaCabem, type EstoqueSite } from "@/modules/deu-sede/domain/estoqueSite";
import { lojaAberta } from "@/modules/deu-sede/domain/horarioPedidos";
import { AGENDAMENTO_DESLIGADO, lerConfigAgendamento, type ConfigAgendamento } from "@/modules/deu-sede/domain/agendamento";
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

export function useCarrinho(estoque: EstoqueSite) {
  const [itens, setItens] = useState<ItemPedidoSite[]>(() => {
    const v = ler<ItemPedidoSite[]>(CHAVE_CARRINHO, []);
    return Array.isArray(v) ? v.filter((i) => i && i.produto_id && i.quantidade > 0) : [];
  });
  useEffect(() => guardar(CHAVE_CARRINHO, itens.length ? itens : null), [itens]);
  // com a loja fechada não entra nada novo: abre o aviso
  // (0114: se a loja liga o agendamento, o cliente escolhe "Agendar" e segue)
  const [avisoHorario, setAvisoHorario] = useState(false);
  const [agendar, setAgendar] = useState(false);
  const pendente = useRef<ItemPedidoSite | null>(null);
  const somar = useCallback(
    (item: ItemPedidoSite, delta: number) => {
      if (delta > 0 && !lojaAberta() && !agendar) {
        pendente.current = item;
        return setAvisoHorario(true);
      }
      // 0117: só entra o que tem no estoque
      setItens((c) => (delta > 0 && aindaCabem(estoque, c, item) < delta ? c : somarItem(c, item, delta)));
    },
    [agendar, estoque],
  );
  const fecharAvisoHorario = useCallback(() => {
    pendente.current = null;
    setAvisoHorario(false);
  }, []);
  /** O cliente topou agendar: libera o carrinho e põe o produto que ele tinha tocado. */
  const liberarAgendamento = useCallback(() => {
    setAgendar(true);
    setAvisoHorario(false);
    const item = pendente.current;
    pendente.current = null;
    if (item) setItens((c) => somarItem(c, item, 1));
  }, []);
  const limpar = useCallback(() => setItens([]), []);
  const qtdDe = useCallback((item: Pick<ItemPedidoSite, "produto_id" | "embalagem" | "tipo">) => itens.find((x) => chaveItem(x) === chaveItem(item))?.quantidade ?? 0, [itens]);
  const cabeMais = useCallback((item: Pick<ItemPedidoSite, "produto_id" | "embalagem" | "tipo">) => aindaCabem(estoque, itens, item) > 0, [estoque, itens]);
  return { itens, somar, limpar, qtdDe, cabeMais, avisoHorario, fecharAvisoHorario, agendar, liberarAgendamento };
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


/** 0114: dá para agendar pedido (Pix pago antes)? Sem a migração, fica desligado. */
export function useAgendamento(): ConfigAgendamento {
  const [c, setC] = useState<ConfigAgendamento>(AGENDAMENTO_DESLIGADO);
  useEffect(() => {
    let vivo = true;
    supabase
      ?.rpc("deusede_site_agendamento")
      .then(({ data, error }) => {
        if (vivo && !error && data) setC(lerConfigAgendamento(data));
      }, () => undefined);
    return () => {
      vivo = false;
    };
  }, []);
  return c;
}

/** O último pedido feito neste aparelho (para acompanhar). */
export interface UltimoPedido {
  id: string;
  numero: number;
  /** 0126: código para acompanhar sem cadastro */
  rastreio?: string;
  /** 0114: pedido agendado, pago antes no Pix */
  agendado?: { pix_valor: number; txid: string; agendado_para: string };
}
