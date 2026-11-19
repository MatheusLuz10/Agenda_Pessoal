import { useState } from "react";
import type { PedidoDetalhe } from "@/modules/deu-sede/data/tipos";
import { listaPedido, mensagemPedido, type OpcoesLista } from "@/modules/deu-sede/domain/whatsapp";

// Mensagem do pedido para copiar/mandar no WhatsApp: a completa ou só a
// lista (o usuário escolhe o que vai). A escolha fica lembrada no aparelho.
export type ModoMensagem = "completa" | "lista";
export interface PreferenciaMensagem extends OpcoesLista {
  modo: ModoMensagem;
}

const CHAVE = "deusede:mensagem-pedido";
const PADRAO: PreferenciaMensagem = { modo: "completa", embalagem: true, valor: true, total: true };

function ler(): PreferenciaMensagem {
  try {
    return { ...PADRAO, ...(JSON.parse(localStorage.getItem(CHAVE) ?? "{}") as Partial<PreferenciaMensagem>) };
  } catch {
    return PADRAO;
  }
}

/** Preferência do que copiar (lembrada no aparelho). */
export function usePreferenciaMensagem() {
  const [pref, setPref] = useState<PreferenciaMensagem>(ler);
  function mudar(c: Partial<PreferenciaMensagem>) {
    const novo = { ...pref, ...c };
    setPref(novo);
    try {
      localStorage.setItem(CHAVE, JSON.stringify(novo));
    } catch {
      /* sem armazenamento: vale só agora */
    }
  }
  return { pref, mudar };
}

export function montarMensagem(pedido: PedidoDetalhe, pref: PreferenciaMensagem): string {
  return pref.modo === "lista" ? listaPedido(pedido, pref) : mensagemPedido(pedido);
}
