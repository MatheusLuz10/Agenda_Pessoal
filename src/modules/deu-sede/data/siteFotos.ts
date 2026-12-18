import { supabase } from "@/lib/supabaseClient";
import { encaixarNoQuadrado, limitesDoProduto } from "@/modules/deu-sede/domain/fotoPadrao";

// FOTOS DOS PRODUTOS NO SITE (0087): pasta PÚBLICA "deusede-site" no
// Supabase Storage. Antes de subir, o app diminui a foto (até 800 px, WebP)
// para o site abrir rápido no celular, e deixa no tamanho padrão (quadrada,
// produto do mesmo tamanho em toda foto).

const BUCKET = "deusede-site";
const LADO_MAX = 800;

/** Lado (px) da imagem pequena usada só para achar onde o produto está. */
const LADO_ANALISE = 200;

/**
 * Desenha a foto num quadrado branco de `lado` px com o produto do mesmo
 * tamanho em toda foto (corta o fundo branco/transparente em volta e deixa
 * a mesma margem). Se não achar o produto, só centraliza a foto inteira.
 */
function quadradoPadrao(img: CanvasImageSource, largura: number, altura: number, lado: number): HTMLCanvasElement {
  const esc = Math.min(1, LADO_ANALISE / Math.max(largura, altura));
  const aw = Math.max(1, Math.round(largura * esc));
  const ah = Math.max(1, Math.round(altura * esc));
  const analise = document.createElement("canvas");
  analise.width = aw;
  analise.height = ah;
  const actx = analise.getContext("2d", { willReadFrequently: true });
  if (!actx) throw new Error("Não foi possível preparar a foto.");
  actx.drawImage(img, 0, 0, aw, ah);
  const achado = limitesDoProduto(actx.getImageData(0, 0, aw, ah).data, aw, ah);
  // volta para a medida da foto original, com 1 px de folga da imagem pequena
  const origem = achado
    ? {
        x: Math.max(0, (achado.x - 1) / esc),
        y: Math.max(0, (achado.y - 1) / esc),
        w: Math.min(largura, (achado.w + 2) / esc),
        h: Math.min(altura, (achado.h + 2) / esc),
      }
    : { x: 0, y: 0, w: largura, h: altura };
  origem.w = Math.min(origem.w, largura - origem.x);
  origem.h = Math.min(origem.h, altura - origem.y);
  const destino = encaixarNoQuadrado(origem, lado);
  const canvas = document.createElement("canvas");
  canvas.width = lado;
  canvas.height = lado;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Não foi possível preparar a foto.");
  ctx.fillStyle = "#ffffff"; // PNG transparente fica com fundo branco
  ctx.fillRect(0, 0, lado, lado);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, origem.x, origem.y, origem.w, origem.h, destino.x, destino.y, destino.w, destino.h);
  return canvas;
}

/** Canvas → WebP (ou JPEG, se o navegador não fizer WebP). */
async function emArquivo(canvas: HTMLCanvasElement): Promise<Blob> {
  const tipo = (t: string) => new Promise<Blob | null>((ok) => canvas.toBlob(ok, t, 0.82));
  const webp = await tipo("image/webp");
  if (webp && webp.type === "image/webp") return webp;
  const jpg = await tipo("image/jpeg");
  if (!jpg) throw new Error("Não foi possível preparar a foto.");
  return jpg;
}

/** Diminui a imagem e já deixa no tamanho padrão do site (quadrada, até 800 px). */
async function diminuir(arquivo: File): Promise<Blob> {
  const img = await createImageBitmap(arquivo);
  try {
    return await emArquivo(quadradoPadrao(img, img.width, img.height, Math.min(LADO_MAX, Math.max(img.width, img.height))));
  } finally {
    img.close();
  }
}

/**
 * Para a página do cliente: pega a foto que já está salva e devolve um link
 * local (blob:) dela no tamanho padrão. As fotos antigas, enviadas antes da
 * padronização, ficam iguais às novas sem precisar enviar de novo.
 */
export async function fotoPadronizada(url: string, lado = 600): Promise<string> {
  const img = new Image();
  img.crossOrigin = "anonymous"; // sem isso o canvas não deixa ler a foto do Storage
  img.decoding = "async";
  img.src = url;
  await img.decode();
  const blob = await emArquivo(quadradoPadrao(img, img.naturalWidth, img.naturalHeight, lado));
  return URL.createObjectURL(blob);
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
