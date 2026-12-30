import { supabase } from "@/lib/supabaseClient";

// Acessos do site e pesquisa de satisfação (0123).
// Cada aparelho ganha um código aleatório guardado nele mesmo: sem nome,
// telefone, IP ou modelo. O banco guarda só esse código e a hora da visita.
// O nome só aparece na aba do Matheus quando o aparelho faz um pedido.

const CHAVE_VISITANTE = "deusede-site-visitante";
const CHAVE_VISITA = "deusede-site-visita-em";
const CHAVE_PESQUISA = "deusede-site-pesquisa";
const MEIA_HORA = 30 * 60 * 1000;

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

/** Conta a visita (no máximo uma a cada 30 min por aparelho). */
export function registrarVisita() {
  const v = codigoVisitante();
  if (!v || !supabase) return;
  try {
    const ultima = Number(localStorage.getItem(CHAVE_VISITA) ?? 0);
    if (Date.now() - ultima < MEIA_HORA) return;
    localStorage.setItem(CHAVE_VISITA, String(Date.now()));
  } catch {
    return;
  }
  void supabase.rpc("deusede_site_registrar_acesso", { p_visitante: v }).then(
    () => undefined,
    () => undefined,
  );
}

/** Liga este aparelho ao pedido que ele acabou de fazer (para a aba mostrar o nome). */
export function ligarPedido(pedidoId: string) {
  const v = codigoVisitante();
  if (!v || !supabase || !pedidoId) return;
  void supabase.rpc("deusede_site_ligar_pedido", { p_visitante: v, p_pedido: pedidoId }).then(
    () => undefined,
    () => undefined,
  );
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
  const { data, error } = await supabase.rpc("deusede_site_avaliar", { p_visitante: v, p_estrelas: estrelas });
  if (error) throw new Error(error.message);
  return !!(data as { ok?: boolean } | null)?.ok;
}
