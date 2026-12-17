import { useEffect, useRef, useState } from "react";
import { Camera, ExternalLink, FileText, LoaderCircle, Trash2 } from "lucide-react";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Confirmar } from "@/modules/deu-sede/components/ui/dialogo";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { apagarArquivo, enviarArquivo, LIMITE_BYTES, linkDoArquivo } from "@/modules/deu-sede/data/documentosArquivos";
import { dataBR } from "@/modules/deu-sede/domain/formatos";
import { useSenha } from "@/modules/deu-sede/senha";

// FOTOS DAS NOTAS DE COMPRA (0095): a foto de cada nota/recibo de compra,
// guardada com os Documentos (bucket privado) e, quando dá, ligada à
// entrada no estoque (ENT-..). Usada na página "Fotos das notas" e dentro
// da entrada por nota.

export interface FotoNota {
  id: string;
  nome: string;
  arquivo_nome: string;
  caminho: string;
  tipo: string | null;
  tamanho: number;
  enviado_por: string | null;
  criado_em: string;
  nota_id: string | null;
  nota_numero: string | null;
  nota_fornecedor: string | null;
  nota_data: string | null;
}

const ehImagem = (f: Pick<FotoNota, "tipo" | "arquivo_nome">) => (f.tipo ?? "").startsWith("image/") || /\.(jpe?g|png|webp|heic)$/i.test(f.arquivo_nome);

/** Botão "Anexar foto da nota" (câmera ou galeria; pode escolher várias). */
export function AnexarFotoNota({ notaId, nome, rotulo = "Anexar foto da nota" }: { notaId?: string | null; nome?: string; rotulo?: string }) {
  const { operador, autorizador } = useSenha();
  const campo = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function enviar(arquivos: FileList | null) {
    setErro(null);
    setOk(null);
    const lista = Array.from(arquivos ?? []);
    if (!lista.length) return;
    if (lista.some((f) => f.size > LIMITE_BYTES)) return setErro("Uma foto passa de 20 MB. Escolha uma menor.");
    setEnviando(true);
    let enviados = 0;
    try {
      for (const f of lista) {
        const caminho = await enviarArquivo(f);
        try {
          await executar("documento_registrar", {
            nome: (nome || `Nota de compra ${dataBR(new Date().toISOString().slice(0, 10))}`).slice(0, 120),
            arquivo_nome: f.name,
            caminho,
            tipo: f.type || null,
            tamanho: f.size,
            enviado_por: (autorizador ?? operador)?.nome ?? null,
            categoria: "nota_compra",
            nota_id: notaId ?? null,
          });
          enviados++;
        } catch (e) {
          await apagarArquivo(caminho).catch(() => undefined);
          throw e;
        }
      }
      setOk(enviados === 1 ? "Foto guardada." : `${enviados} fotos guardadas.`);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
      if (campo.current) campo.current.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <input ref={campo} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => void enviar(e.target.files)} />
      <Button onClick={() => campo.current?.click()} disabled={enviando}>
        {enviando ? <LoaderCircle className="size-4 animate-spin" /> : <Camera className="size-4" />} {enviando ? "Guardando…" : rotulo}
      </Button>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {ok && <Aviso tom="sucesso">{ok}</Aviso>}
    </div>
  );
}

/** Fotos guardadas (todas, ou só as de uma entrada). */
export function ListaFotosNotas({ notaId, vazio }: { notaId?: string | null; vazio?: string }) {
  const { dados, erro } = useConsulta<FotoNota[]>("documentos_listar", notaId ? { categoria: "nota_compra", nota_id: notaId } : { categoria: "nota_compra" });
  const [apagando, setApagando] = useState<FotoNota | null>(null);
  const [erroApagar, setErroApagar] = useState<string | null>(null);
  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (!dados) return <Carregando />;
  if (!dados.length) return <p className="text-sm text-texto-suave">{vazio ?? "Nenhuma foto guardada ainda."}</p>;

  async function apagar(f: FotoNota) {
    setErroApagar(null);
    try {
      await executar("documento_excluir", { id: f.id });
      await apagarArquivo(f.caminho).catch(() => undefined);
    } catch (e) {
      setErroApagar((e as Error).message);
    }
  }

  return (
    <>
      {erroApagar && <Aviso tom="erro">{erroApagar}</Aviso>}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {dados.map((f) => (
          <li key={f.id} className="flex flex-col overflow-hidden rounded-xl border border-linha bg-superficie">
            <Miniatura f={f} />
            <div className="flex flex-col gap-0.5 p-2 text-xs">
              <p className="truncate font-semibold text-verde" title={f.nome}>{f.nome}</p>
              <p className="text-texto-suave">
                {f.nota_numero ? `${f.nota_numero}${f.nota_fornecedor ? ` · ${f.nota_fornecedor}` : ""}` : "Sem entrada ligada"}
              </p>
              <p className="text-texto-suave">
                {dataBR(f.criado_em.slice(0, 10))}
                {f.enviado_por ? ` · ${f.enviado_por}` : ""}
              </p>
              <button type="button" onClick={() => setApagando(f)} className="mt-1 inline-flex items-center gap-1 self-start text-perigo underline">
                <Trash2 className="size-3.5" /> Apagar
              </button>
            </div>
          </li>
        ))}
      </ul>
      <Confirmar
        aberto={!!apagando}
        titulo="Apagar foto"
        mensagem={apagando ? `“${apagando.nome}” e a foto serão apagados de vez.` : ""}
        textoConfirmar="Apagar"
        perigo
        aoFechar={() => setApagando(null)}
        aoConfirmar={async () => {
          if (apagando) await apagar(apagando);
          setApagando(null);
        }}
      />
    </>
  );
}

function Miniatura({ f }: { f: FotoNota }) {
  const [url, setUrl] = useState<string | null>(null);
  const imagem = ehImagem(f);
  useEffect(() => {
    if (!imagem) return;
    let vivo = true;
    linkDoArquivo(f.caminho).then((u) => vivo && setUrl(u), () => undefined);
    return () => {
      vivo = false;
    };
  }, [f.caminho, imagem]);
  async function abrir() {
    try {
      window.open(await linkDoArquivo(f.caminho), "_blank", "noopener");
    } catch {
      /* sem conexão */
    }
  }
  return (
    <button type="button" onClick={() => void abrir()} className="relative flex aspect-[3/4] items-center justify-center bg-offwhite" aria-label={`Abrir ${f.nome}`}>
      {imagem && url ? <img src={url} alt={f.nome} className="size-full object-cover" loading="lazy" /> : <FileText className="size-10 text-texto-suave" />}
      <ExternalLink className="absolute top-1.5 right-1.5 size-4 rounded bg-white/80 p-0.5 text-verde" />
    </button>
  );
}
