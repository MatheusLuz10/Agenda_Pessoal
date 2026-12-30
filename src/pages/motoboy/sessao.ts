import { supabase } from "@/lib/supabaseClient";
import { compressImage } from "@/lib/imageCompression";

// MOTOBOY (0096): o que fica guardado no celular dele.
//  - ACESSO: o "link pessoal" da tela de entregas (/entregador). Vem do link
//    que a loja manda, da senha criada ou do login com WhatsApp e senha.
//  - CÓDIGO: o código do cadastro, para a consulta já abrir preenchida.

export const CHAVE_ACESSO = "deusede.motoboy.acesso";
const CHAVE_CODIGO = "deusede.motoboy.codigo";

function ler(chave: string): string | null {
  try {
    return localStorage.getItem(chave);
  } catch {
    return null;
  }
}
function gravar(chave: string, valor: string | null) {
  try {
    if (valor) localStorage.setItem(chave, valor);
    else localStorage.removeItem(chave);
  } catch {
    /* navegador sem armazenamento: segue sem guardar */
  }
}

export const lerAcessoGuardado = () => ler(CHAVE_ACESSO);
export const guardarAcesso = (acesso: string | null) => gravar(CHAVE_ACESSO, acesso);
export const lerCodigoGuardado = () => ler(CHAVE_CODIGO);
export const guardarCodigo = (codigo: string | null) => gravar(CHAVE_CODIGO, codigo);

/** Envia a foto do motoboy para o lugar que o cadastro reservou e confirma. */
export async function enviarFotoMotoboy(codigo: string, caminho: string, arquivo: File): Promise<void> {
  if (!supabase) throw new Error("Sem conexão agora. Tente mais tarde.");
  if (!/^image\//.test(arquivo.type)) throw new Error("Escolha uma foto.");
  if (arquivo.size > 25 * 1024 * 1024) throw new Error("A foto é grande demais.");
  const blob = await compressImage(arquivo);
  if (blob.size > 3 * 1024 * 1024) throw new Error("A foto ficou grande demais. Tire outra.");
  const { error } = await supabase.storage.from("deusede-motoboys").upload(caminho, blob, { contentType: "image/jpeg", upsert: false });
  if (error) throw new Error("A foto não foi enviada. Tente de novo.");
  const r = await supabase.rpc("deusede_motoboy_foto_confirmar", {
    p_codigo: codigo,
  });
  if (r.error) throw new Error(r.error.message);
}

export function mensagemErro(e: unknown): string {
  const m = (e as Error)?.message ?? String(e);
  return /fetch|network|load failed/i.test(m) ? "Sem internet agora. Tente de novo." : m;
}

/** A tela de entregas tem a própria página (entregador.html, com o manifesto
 *  das entregas). Indo para lá por dentro do app, a página não recarrega e o
 *  iPhone guardava o manifesto da loja: o ícone da Tela de Início abria no
 *  login do app (com e-mail). Então quem vai para /entregador recarrega. */
export const abreEntregas = (para: string) => para.startsWith("/entregador");
