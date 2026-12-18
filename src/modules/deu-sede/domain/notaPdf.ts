import type { EntradaNota } from "@/modules/deu-sede/data/tipos";
import { dataBR, dataHoraBR, descreverEmbalagem, moeda, numero } from "@/modules/deu-sede/domain/formatos";

// GUARDAR NOTA (Documentos → aba "Guardar nota"): as fotos de uma nota de
// compra viram UM PDF. As primeiras páginas são as fotos; depois vem uma
// página só de texto (pesquisável e dá para copiar) com os dados da entrada
// ligada (fornecedor, NF, produtos, total) e o texto lido da foto.

const VERDE: [number, number, number] = [30, 42, 36];
const AMARELO: [number, number, number] = [226, 163, 26];
const MARROM: [number, number, number] = [139, 90, 43];

/** As fontes padrão do PDF só têm letras latinas: troca/tira o resto. */
export function textoParaPdf(t: string): string {
  return t
    .replace(/[“”„]/g, '"')
    .replace(/[‘’‚]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/\r/g, "")
    .replace(/[^\n\t\x20-\x7e\u00a0-\u00ff]/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Resumo da entrada ligada, em linhas de texto (vai no PDF). */
export function linhasDaEntrada(e: EntradaNota): string[] {
  const linhas = [
    `Entrada no estoque: ${e.numero_formatado} de ${dataBR(e.data_entrada)}`,
    `Fornecedor: ${e.fornecedor_nome ?? "não informado"}`,
  ];
  if (e.numero_nota) linhas.push(`Número da nota (NF): ${e.numero_nota}`);
  linhas.push(`Total: ${moeda(e.total)} (${e.itens.length} ${e.itens.length === 1 ? "produto" : "produtos"})`);
  if (e.observacoes) linhas.push(`Observações: ${e.observacoes}`);
  return linhas;
}

export function linhasDosItens(e: EntradaNota): string[][] {
  return e.itens.map((i) => [
    i.produto_nome,
    `${numero(i.quantidade_embalagens)} ${descreverEmbalagem(i.tipo_embalagem, i.unidades_por_embalagem)}`,
    i.preco_embalagem == null ? "-" : moeda(i.preco_embalagem),
    moeda(i.subtotal),
  ]);
}

/** Foto -> JPEG (no máximo 1800 px), para o PDF não ficar pesado. */
async function fotoParaJpeg(f: File): Promise<{ dados: string; largura: number; altura: number }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(f);
  } catch {
    throw new Error(`Não consegui abrir a foto “${f.name}”. Tire a foto de novo em JPG ou PNG.`);
  }
  const escala = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * escala);
  canvas.height = Math.round(bitmap.height * escala);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Este aparelho não conseguiu preparar a foto.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return { dados: canvas.toDataURL("image/jpeg", 0.82), largura: canvas.width, altura: canvas.height };
}

export interface DadosPdfNota {
  titulo: string;
  fotos: File[];
  /** texto lido de cada foto (mesma ordem); vazio se não deu para ler */
  textosLidos: string[];
  entrada?: EntradaNota | null;
  enviadoPor?: string | null;
}

export async function montarPdfNota(d: DadosPdfNota): Promise<Blob> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const larg = doc.internal.pageSize.getWidth();
  const alt = doc.internal.pageSize.getHeight();
  const margem = 12;
  doc.setProperties({ title: textoParaPdf(d.titulo), subject: "Nota de compra - DEU SEDE!", creator: "DEU SEDE!" });

  // 1) as fotos, uma por página
  for (let n = 0; n < d.fotos.length; n++) {
    if (n > 0) doc.addPage();
    const foto = await fotoParaJpeg(d.fotos[n]);
    doc.setTextColor(...VERDE);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(textoParaPdf(`${d.titulo}${d.fotos.length > 1 ? ` - foto ${n + 1} de ${d.fotos.length}` : ""}`), margem, 9);
    const caixaL = larg - margem * 2;
    const caixaA = alt - 14 - margem;
    const k = Math.min(caixaL / foto.largura, caixaA / foto.altura);
    const w = foto.largura * k;
    const h = foto.altura * k;
    doc.addImage(foto.dados, "JPEG", (larg - w) / 2, 14, w, h);
  }

  // 2) a página de texto
  doc.addPage();
  doc.setFillColor(...VERDE);
  doc.rect(0, 0, larg, 20, "F");
  doc.setFillColor(...AMARELO);
  doc.rect(0, 20, larg, 1, "F");
  doc.setTextColor(245, 240, 230);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("DEU SEDE! - Nota de compra (texto)", margem, 12.5);

  let y = 30;
  const escrever = (t: string, tam = 10, negrito = false, cor = VERDE) => {
    doc.setFont("helvetica", negrito ? "bold" : "normal");
    doc.setFontSize(tam);
    doc.setTextColor(...cor);
    const linhas: string[] = doc.splitTextToSize(textoParaPdf(t), larg - margem * 2);
    for (const l of linhas) {
      if (y > alt - margem) {
        doc.addPage();
        y = margem + 4;
      }
      doc.text(l, margem, y);
      y += tam * 0.45;
    }
  };

  escrever(d.titulo, 13, true);
  escrever(`Guardada em ${dataHoraBR(new Date().toISOString())}${d.enviadoPor ? ` por ${d.enviadoPor}` : ""}`, 9, false, MARROM);
  y += 3;

  if (d.entrada) {
    escrever("Dados da entrada no estoque", 11, true);
    for (const l of linhasDaEntrada(d.entrada)) escrever(l);
    if (d.entrada.itens.length) {
      autoTable(doc, {
        startY: y + 1,
        head: [["Produto", "Quantidade", "Preço", "Subtotal"]],
        body: linhasDosItens(d.entrada).map((r) => r.map(textoParaPdf)),
        foot: [["", "", "Total", textoParaPdf(moeda(d.entrada.total))]],
        theme: "grid",
        styles: { fontSize: 9, cellPadding: 1.6, textColor: VERDE },
        headStyles: { fillColor: VERDE, textColor: [245, 240, 230] },
        footStyles: { fillColor: [242, 232, 213], textColor: VERDE, fontStyle: "bold" },
        columnStyles: { 2: { halign: "right" }, 3: { halign: "right" } },
        margin: { left: margem, right: margem },
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
    }
  } else {
    escrever("Esta nota não está ligada a uma entrada no estoque.", 10, false, MARROM);
    y += 2;
  }

  escrever("Texto lido da foto", 11, true);
  escrever("Lido automaticamente; pode ter erros. Na dúvida, confira na foto.", 8, false, MARROM);
  y += 1;
  d.fotos.forEach((_, n) => {
    if (d.fotos.length > 1) escrever(`Foto ${n + 1}`, 10, true);
    const t = textoParaPdf(d.textosLidos[n] ?? "");
    escrever(t || "(não deu para ler o texto desta foto)", 9);
    y += 2;
  });

  return doc.output("blob");
}
