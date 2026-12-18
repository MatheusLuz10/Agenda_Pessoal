import { supabase } from "@/lib/supabaseClient";

// FOTOS DOS PRODUTOS NO SITE (0087): pasta PÚBLICA "deusede-site" no
// Supabase Storage. Antes de subir, o app diminui a foto (até 800 px, WebP)
// para o site abrir rápido no celular.

const BUCKET = "deusede-site";
const LADO_MAX = 800;

/** Diminui a imagem e devolve em WebP (ou JPEG, se o navegador não fizer WebP). */
async function diminuir(arquivo: File): Promise<Blob> {
  const img = await createImageBitmap(arquivo);
  const escala = Math.min(1, LADO_MAX / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * escala));
  const h = Math.max(1, Math.round(img.height * escala));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Não foi possível preparar a foto.");
  ctx.fillStyle = "#ffffff"; // PNG transparente fica com fundo branco
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  img.close();
  const tipo = (t: string) => new Promise<Blob | null>((ok) => canvas.toBlob(ok, t, 0.82));
  const webp = await tipo("image/webp");
  if (webp && webp.type === "image/webp") return webp;
  const jpg = await tipo("image/jpeg");
  if (!jpg) throw new Error("Não foi possível preparar a foto.");
  return jpg;
}

/** Envia a foto e devolve o caminho dela (para guardar no produto). */
export async function enviarFotoSite(arquivo: File): Promise<string> {
  if (!/^image\//.test(arquivo.type)) throw new Error("Escolha uma imagem (foto).");
  if (arquivo.size > 25 * 1024 * 1024) throw new Error("A imagem é grande demais (mais de 25 MB).");
  if (!supabase) throw new Error("As fotos do site só funcionam com o banco on-line.");
  const blob = await diminuir(arquivo);
  const ext = blob.type === "image/webp" ? "webp" : "jpg";
  const caminho = `${crypto.randomUUID()}/foto.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(caminho, blob, { contentType: blob.type, upsert: false, cacheControl: "31536000" });
  if (error) {
    if (/bucket not found/i.test(error.message)) throw new Error("Falta atualizar o banco: rode o arquivo supabase/deu-sede/0087_site_fotos_produtos.sql no SQL Editor do Supabase.");
    if (/row-level security|unauthorized|403/i.test(error.message)) throw new Error("Seu usuário não pode enviar fotos do site.");
    throw new Error("Não foi possível enviar a foto. Confira a internet e tente de novo.");
  }
  return caminho;
}

/** Link público da foto (vazio se não tem). */
export function urlFotoSite(caminho?: string | null): string {
  // "app/arquivo.webp" = foto que vem junto com o app (public/site-produtos),
  // ex.: as garrafas recortadas pelo Claude
  if (caminho?.startsWith("app/")) return `/site-produtos/${caminho.slice(4)}`;
  if (!caminho || !supabase) return "";
  return supabase.storage.from(BUCKET).getPublicUrl(caminho).data.publicUrl;
}

/** Apaga o arquivo antigo (se falhar, só sobra um arquivo sem uso). */
export async function apagarFotoSite(caminho?: string | null): Promise<void> {
  if (!caminho || !supabase || caminho.startsWith("app/")) return;
  try {
    await supabase.storage.from(BUCKET).remove([caminho]);
  } catch {
    /* sem problema: o produto já não aponta para ele */
  }
}
