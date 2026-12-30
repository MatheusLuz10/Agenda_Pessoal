import { supabase } from "@/lib/supabaseClient";
import { acessoDoCliente } from "@/pages/contato/sessaoCliente";

// Pesquisa de satisfação do site (0126).
// Cada aparelho ganha um código aleatório guardado nele mesmo (sem nome,
// telefone, IP ou modelo): é ele que garante uma nota só por aparelho. Se o
// cliente entrou com a senha, a nota vai com a chave de acesso dele (0125).

const CHAVE_VISITANTE = "deusede-site-visitante";
const CHAVE_PESQUISA = "deusede-site-pesquisa";

function novoCodigo(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  // navegador antigo: monta um código no mesmo formato
  const b = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Código deste aparelho (cria na primeira visita). */
export function codigoVisitante(): string | null {
  try {
    let v = localStorage.getItem(CHAVE_VISITANTE);
    if (!v || !/^[0-9a-f-]{36}$/i.test(v)) {
      v = novoCodigo();
      localStorage.setItem(CHAVE_VISITANTE, v);
    }
    return v;
  } catch {
    return null; // navegação privada sem armazenamento: não conta
  }
}

/** A pesquisa aparece uma vez só por aparelho (mostrada, respondida ou dispensada). */
export function pesquisaJaFeita(): boolean {
  try {
    return !!localStorage.getItem(CHAVE_PESQUISA);
  } catch {
    return true; // sem armazenamento não dá para garantir "1x só": não mostra
  }
}

export function marcarPesquisa(situacao: "mostrada" | "respondida" | "dispensada") {
  try {
    // "mostrada" não apaga uma resposta que já existe
    if (situacao !== "mostrada" || !localStorage.getItem(CHAVE_PESQUISA)) localStorage.setItem(CHAVE_PESQUISA, situacao);
  } catch {
    /* sem armazenamento */
  }
}

/** Manda as estrelas (1 a 5). O banco também só aceita uma por aparelho. */
export async function enviarAvaliacao(estrelas: number): Promise<boolean> {
  const v = codigoVisitante();
  if (!v || !supabase) return false;
  const { data, error } = await supabase.rpc("deusede_site_avaliar", { p_visitante: v, p_estrelas: estrelas, p_acesso: acessoDoCliente() });
  if (error) throw new Error(error.message);
  return !!(data as { ok?: boolean } | null)?.ok;
}
