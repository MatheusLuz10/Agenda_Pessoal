import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, FileUp, LoaderCircle } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { compressImage } from "@/lib/imageCompression";
import { textoAgendado, type ConfigAgendamento } from "@/modules/deu-sede/domain/agendamento";
import { moeda } from "@/modules/deu-sede/domain/formatos";
import { pixCopiaECola } from "@/modules/deu-sede/domain/pix";
import { linkWhatsapp, type InfoSite } from "@/modules/deu-sede/domain/site";
import { C } from "@/pages/contato/cores";
import { IconeWhatsapp } from "@/pages/contato/estilo";

// PEDIDO AGENDADO (0107): QR Code e Pix copia e cola com o valor exato do
// pedido; o cliente paga no banco dele e manda o comprovante (foto ou PDF)
// para uma pasta privada. A loja confere e confirma o pedido.

const BUCKET = "deusede-comprovantes";

export interface PedidoPix {
  id: string;
  numero: number;
  valor: number;
  txid: string;
  agendado_para: string;
  /** lugar já reservado para o comprovante (se não tiver, pede um novo) */
  caminho?: string | null;
}

async function reservarLugar(id: string): Promise<string> {
  const { data, error } = await supabase!.rpc("deusede_site_comprovante_vaga", { p_id: id });
  if (error) throw new Error(error.message);
  return (data as { comprovante_caminho: string }).comprovante_caminho;
}

async function enviarComprovante(pedido: PedidoPix, arquivo: File): Promise<void> {
  if (!supabase) throw new Error("Sem conexão agora. Tente mais tarde.");
  const ehPdf = arquivo.type === "application/pdf";
  if (!ehPdf && !/^image\//.test(arquivo.type)) throw new Error("Escolha a foto (print) ou o PDF do comprovante.");
  if (arquivo.size > 25 * 1024 * 1024) throw new Error("O arquivo é grande demais.");
  const corpo: Blob = ehPdf ? arquivo : await compressImage(arquivo);
  if (corpo.size > 5 * 1024 * 1024) throw new Error("O arquivo ficou grande demais (até 5 MB). Mande um print da tela.");
  const tipo = ehPdf ? "application/pdf" : "image/jpeg";
  let caminho = pedido.caminho || (await reservarLugar(pedido.id));
  let r = await supabase.storage.from(BUCKET).upload(caminho, corpo, { contentType: tipo, upsert: false });
  if (r.error) {
    // o lugar reservado vence em 2 horas: pede outro e tenta mais uma vez
    caminho = await reservarLugar(pedido.id);
    r = await supabase.storage.from(BUCKET).upload(caminho, corpo, { contentType: tipo, upsert: false });
    if (r.error) throw new Error("O comprovante não foi enviado. Tente de novo.");
  }
  const c = await supabase.rpc("deusede_site_comprovante_confirmar", { p_id: pedido.id });
  if (c.error) throw new Error(c.error.message);
}

const mensagemErro = (e: unknown) => {
  const m = (e as Error)?.message ?? String(e);
  return /fetch|network|load failed/i.test(m) ? "Sem internet agora. Tente de novo." : m;
};

export function PagarPixAgendado({ pedido, agendamento, info, aoFechar }: { pedido: PedidoPix; agendamento: ConfigAgendamento; info: InfoSite; aoFechar: () => void }) {
  const codigo = pixCopiaECola({ chave: agendamento.chave, nome: agendamento.nome, cidade: agendamento.cidade, valor: pedido.valor, txid: pedido.txid });
  const [qr, setQr] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const quando = textoAgendado(pedido.agendado_para);

  useEffect(() => {
    let vivo = true;
    QRCode.toDataURL(codigo, { margin: 1, width: 280, errorCorrectionLevel: "M" }).then((u) => vivo && setQr(u), () => undefined);
    return () => {
      vivo = false;
    };
  }, [codigo]);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(codigo);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2500);
    } catch {
      window.prompt("Copie o código do Pix:", codigo);
    }
  }

  async function escolher(arquivo: File | undefined) {
    if (!arquivo) return;
    setErro(null);
    setEnviando(true);
    try {
      await enviarComprovante(pedido, arquivo);
      setEnviado(true);
      window.dispatchEvent(new Event("deusede-site-pedido"));
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setEnviando(false);
    }
  }

  const zap = linkWhatsapp(info.whatsapp, `Olá! Agendei o pedido nº ${pedido.numero} pelo site para ${quando} e mandei o comprovante do Pix de ${moeda(pedido.valor)}.`);

  if (enviado) {
    return (
      <div className="flex flex-col items-center gap-4 text-center">
        <span className="flex size-20 items-center justify-center rounded-full" style={{ background: "#e8f6ec", color: "#0f6b34" }}>
          <Check className="size-10" strokeWidth={3} />
        </span>
        <p className="text-2xl font-black">Comprovante enviado!</p>
        <p className="text-[15px]" style={{ color: C.suave }}>
          A loja confere o Pix e confirma o seu pedido nº {pedido.numero} para <strong style={{ color: C.tinta }}>{quando}</strong>. Você acompanha aqui no site.
        </p>
        {zap && (
          <a href={zap} target="_blank" rel="noopener noreferrer" className="flex h-12 w-full items-center justify-center gap-2 rounded-full text-[15px] font-bold" style={{ background: "#1faa59", color: "#fff" }}>
            <IconeWhatsapp className="size-5" /> Avisar a loja no WhatsApp
          </a>
        )}
        <button type="button" onClick={aoFechar} className="h-12 w-full rounded-full text-[15px] font-extrabold" style={{ background: C.escuro, color: C.amarelo }}>
          Voltar para o site
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <p className="text-[13px] font-bold tracking-wider uppercase" style={{ color: C.dourado }}>Pedido nº {pedido.numero} · {quando}</p>
      <p className="text-[15px]" style={{ color: C.suave }}>
        Para confirmar o agendamento, pague <strong style={{ color: C.tinta }}>{moeda(pedido.valor)}</strong> no Pix e mande o comprovante aqui.
      </p>
      <div className="rounded-2xl bg-white p-2 ring-1" style={{ ["--tw-ring-color" as string]: C.linha }}>
        {qr ? <img src={qr} alt={`QR Code do Pix de ${moeda(pedido.valor)}`} width={240} height={240} className="size-60" /> : <div className="flex size-60 items-center justify-center"><LoaderCircle className="size-8 animate-spin" /></div>}
      </div>
      <p className="text-[13px]" style={{ color: C.suave }}>Recebedor: {agendamento.nome}</p>
      <button type="button" onClick={() => void copiar()} className="flex h-12 w-full items-center justify-center gap-2 rounded-full text-[15px] font-bold ring-2" style={{ background: "#fff", color: C.verde, ["--tw-ring-color" as string]: C.verde }}>
        {copiado ? <Check className="size-5" /> : <Copy className="size-5" />} {copiado ? "Código copiado!" : "Copiar Pix copia e cola"}
      </button>
      <p className="w-full truncate rounded-xl px-3 py-2 text-left font-mono text-[11px]" style={{ background: C.papel, color: C.suave }} aria-hidden>
        {codigo}
      </p>
      {erro && (
        <p role="alert" className="w-full rounded-xl px-3 py-2 text-[13.5px] font-semibold" style={{ background: "#fde7e5", color: C.erro }}>
          {erro}
        </p>
      )}
      <label className={`flex h-14 w-full cursor-pointer items-center justify-center gap-2 rounded-full text-[16px] font-extrabold ${enviando ? "opacity-70" : ""}`} style={{ background: C.escuro, color: C.amarelo }}>
        {enviando ? <LoaderCircle className="size-5 animate-spin" /> : <FileUp className="size-5" />}
        {enviando ? "Enviando o comprovante…" : "Já paguei: anexar comprovante"}
        <input type="file" accept="image/*,application/pdf" className="sr-only" disabled={enviando} onChange={(e) => void escolher(e.target.files?.[0])} />
      </label>
      <p className="text-[12px]" style={{ color: C.suave }}>
        Pode ser o print da tela do banco ou o PDF. Sem o comprovante, o pedido não é confirmado. Se a loja não puder atender, devolve o Pix.
      </p>
    </div>
  );
}
