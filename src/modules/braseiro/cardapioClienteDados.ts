import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import type { Desenho } from "@/modules/braseiro/ilustracoes";
import { FORMATOS, descreverComposicao, precoNoFormato, type Categoria, type ItemCardapio, type ParteCombo } from "@/modules/braseiro/cardapio";
import { descreverEmbalagem } from "@/modules/deu-sede/domain/formatos";
import type { Embalagem } from "@/modules/deu-sede/data/tipos";

// Dados do CARDÁPIO DO CLIENTE (migração 0045): leitura pública (sem login)
// e as contas de preço usadas na tela e na folha impressa.

export interface InfoCardapio {
  slogan: string;
  horario: string;
  endereco: string;
  whatsapp: string;
  recado: string;
}
export interface ItemPublico {
  id: string;
  nome: string;
  descricao: string;
  categoria: Exclude<Categoria, "bebidas">;
  desenho: Desenho;
  esgotado: boolean;
  ordem: number;
  preco: number;
  formatos: boolean;
  preco_simples: number | null;
  preco_jantinha: number | null;
  preco_coberto: number | null;
  composicao: ParteCombo[];
}
export interface BebidaPublica {
  id: string;
  nome: string;
  categoria: string | null;
  preco: number | null;
  preco_embalagem: number | null;
  tipo_embalagem: Embalagem;
  unidades_por_embalagem: number;
  esgotado: boolean;
}
export interface CardapioPublico {
  info: InfoCardapio;
  itens: ItemPublico[];
  bebidas: BebidaPublica[];
}

/** Lê o cardápio público (no site: Supabase sem login; no teste local: banco do navegador). */
async function lerCardapio(): Promise<CardapioPublico> {
  if (supabase) {
    const { data, error } = await supabase.rpc("braseiro_cardapio_cliente");
    if (error) {
      if (/Could not find the function|does not exist/i.test(error.message))
        throw new Error("O cardápio ainda não está ligado: rode o arquivo supabase/deu-sede/0045_braseiro_cardapio_cliente.sql no SQL Editor.");
      throw new Error("Não foi possível abrir o cardápio agora. Tente de novo em instantes.");
    }
    return data as CardapioPublico;
  }
  const { bancoLocal } = await import("@/modules/deu-sede/data/bancoLocal");
  const db = await bancoLocal();
  const r = await db.query<{ r: CardapioPublico }>("select public.braseiro_cardapio_cliente() as r");
  return r.rows[0].r;
}

export function useCardapioPublico() {
  const [dados, setDados] = useState<CardapioPublico | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const recarregar = useCallback(async () => {
    try {
      const d = await lerCardapio();
      setDados(d);
      setErro(null);
    } catch (e) {
      setErro((e as Error).message);
    }
  }, []);
  useEffect(() => {
    let vivo = true;
    lerCardapio()
      .then((d) => vivo && setDados(d))
      .catch((e: Error) => vivo && setErro(e.message));
    return () => {
      vivo = false;
    };
  }, []);
  return { dados, erro, recarregar };
}

export const moedaBR = (v: number | null | undefined) => (v === null || v === undefined ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
export const precoCurto = (v: number | null | undefined) => (v === null || v === undefined ? "—" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

/** Colunas de preço dos espetinhos (os 3 cobertos têm o mesmo preço). */
export const COLUNAS_ESPETO = [
  { formato: "adicional", rotulo: "Só o espeto", descricao: "sem acompanhamento" },
  { formato: "simples", rotulo: "Simples", descricao: FORMATOS.find((f) => f.valor === "simples")!.descricao.toLowerCase() },
  { formato: "jantinha", rotulo: "Jantinha", descricao: FORMATOS.find((f) => f.valor === "jantinha")!.descricao.toLowerCase() },
  { formato: "coberto_alho", rotulo: "Coberto", descricao: "alho, verde ou crocante, com batata palha ou farofa fina" },
] as const;

const comoItem = (i: ItemPublico) => i as unknown as ItemCardapio;
export const precoEspeto = (i: ItemPublico, formato: (typeof COLUNAS_ESPETO)[number]["formato"]) => precoNoFormato(comoItem(i), formato);
export const composicaoCombo = (i: ItemPublico, itens: ItemPublico[]) => descreverComposicao(i.composicao, itens.map(comoItem));

/** Preço da bebida para o cliente: a unidade; se só vende fechada, a embalagem. */
export function precoBebida(b: BebidaPublica): { valor: number | null; detalhe: string } {
  if (b.preco !== null) return { valor: Number(b.preco), detalhe: "" };
  return { valor: b.preco_embalagem === null ? null : Number(b.preco_embalagem), detalhe: descreverEmbalagem(b.tipo_embalagem, b.unidades_por_embalagem) };
}

export function agruparBebidas(bebidas: BebidaPublica[]) {
  const grupos = new Map<string, BebidaPublica[]>();
  for (const b of bebidas) {
    const g = b.categoria || "Bebidas";
    grupos.set(g, [...(grupos.get(g) ?? []), b]);
  }
  return [...grupos.entries()];
}

