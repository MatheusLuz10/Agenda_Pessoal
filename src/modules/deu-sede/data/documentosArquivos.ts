import { supabase } from "@/lib/supabaseClient";

// Arquivos da aba DOCUMENTOS (migração 0048).
// No site: Supabase Storage, bucket PRIVADO "deusede-documentos" (abre por
// um link que vale 5 minutos). No modo de teste local: guardados neste
// navegador (IndexedDB).

const BUCKET = "deusede-documentos";
export const LIMITE_BYTES = 20 * 1024 * 1024;

/** nome do arquivo sem acento, espaço ou símbolo (o Storage não aceita alguns) */
function nomeSeguro(nome: string): string {
  const limpo = nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return (limpo || "arquivo").slice(-120);
}

// ---------- modo de teste local (IndexedDB)
function abrirBanco(): Promise<IDBDatabase> {
  return new Promise((ok, falha) => {
    const r = indexedDB.open("deu-sede-documentos", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("arquivos");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => falha(r.error);
  });
}
async function local<T>(modo: IDBTransactionMode, fazer: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await abrirBanco();
  return new Promise((ok, falha) => {
    const r = fazer(db.transaction("arquivos", modo).objectStore("arquivos"));
    r.onsuccess = () => ok(r.result);
    r.onerror = () => falha(r.error);
  });
}

/** Envia o arquivo e devolve o caminho dele. */
export async function enviarArquivo(arquivo: File): Promise<string> {
  if (arquivo.size > LIMITE_BYTES) throw new Error("O arquivo passa de 20 MB.");
  const caminho = `${crypto.randomUUID()}/${nomeSeguro(arquivo.name)}`;
  if (supabase) {
    const { error } = await supabase.storage.from(BUCKET).upload(caminho, arquivo, { contentType: arquivo.type || undefined, upsert: false });
    if (error) {
      if (/bucket not found/i.test(error.message)) throw new Error("Falta atualizar o banco do DEU SEDE! no Supabase: rode o arquivo supabase/deu-sede/0048_documentos.sql no SQL Editor.");
      if (/row-level security|unauthorized|403/i.test(error.message)) throw new Error("Seu usuário não pode enviar documentos.");
      throw new Error("Não foi possível enviar o arquivo. Confira a internet e tente de novo.");
    }
  } else {
    await local("readwrite", (s) => s.put(arquivo, caminho));
  }
  return caminho;
}

/** Link para abrir/baixar o arquivo. */
export async function linkDoArquivo(caminho: string, baixarComo?: string): Promise<string> {
  if (supabase) {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(caminho, 300, baixarComo ? { download: baixarComo } : undefined);
    if (error || !data) throw new Error("Não foi possível abrir o arquivo.");
    return data.signedUrl;
  }
  const blob = await local<Blob | undefined>("readonly", (s) => s.get(caminho) as IDBRequest<Blob | undefined>);
  if (!blob) throw new Error("Arquivo não encontrado neste navegador.");
  return URL.createObjectURL(blob);
}

export async function apagarArquivo(caminho: string): Promise<void> {
  if (supabase) {
    await supabase.storage.from(BUCKET).remove([caminho]);
    return;
  }
  await local("readwrite", (s) => s.delete(caminho));
}
