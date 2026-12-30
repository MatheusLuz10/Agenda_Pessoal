import { useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { Download, ExternalLink, FileText, FolderOpen, Lock, Paperclip, Trash2, Upload } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { AnexarFotoNota, ListaFotosNotas } from "@/modules/deu-sede/components/FotosNotas";
import { Segmentado } from "@/modules/deu-sede/components/ui/filtros";
import { Aviso, Carregando, Vazio } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { Confirmar } from "@/modules/deu-sede/components/ui/dialogo";
import { Campo, Input } from "@/modules/deu-sede/components/ui/input";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { apagarArquivo, enviarArquivo, LIMITE_BYTES, linkDoArquivo } from "@/modules/deu-sede/data/documentosArquivos";
import { dataBR, FUSO_LOJA } from "@/modules/deu-sede/domain/formatos";
import { useSenha } from "@/modules/deu-sede/senha";

// DOCUMENTOS (migração 0048): só administrador. Duas abas:
// - "Documentos": anexar arquivo e dar um nome; a lista abre, baixa e apaga.
// - "Guardar nota" (0095): as notas de compra, em PDF com o texto da nota
//   (antes era o item "Fotos das notas" do menu).
// - "Contratos" (0119): contratos (comodato, aluguel, fornecedor…), igual à
//   aba Documentos, mas numa lista só deles.

type Aba = "documentos" | "notas" | "contratos";
type Categoria = "documento" | "contrato";

interface EntradaResumo {
  id: string;
  numero_formatado: string;
  data_entrada: string;
  fornecedor_nome: string | null;
  observacoes: string | null;
}

interface Documento {
  id: string;
  nome: string;
  arquivo_nome: string;
  caminho: string;
  tipo: string | null;
  tamanho: number;
  enviado_por: string | null;
  criado_em: string;
}

const tamanho = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: FUSO_LOJA });
const semExtensao = (n: string) => n.replace(/\.[^.]{1,6}$/, "").replace(/[_-]+/g, " ").trim();

export function DocumentosPage() {
  const { operador, autorizador, pedirSenha } = useSenha();
  const admin = autorizador ?? (operador?.papel === "admin" ? operador : null);
  const [busca, setBusca] = useSearchParams();
  const pedida = busca.get("aba");
  const aba: Aba = pedida === "notas" || pedida === "contratos" ? pedida : "documentos";
  return (
    <>
      <PageHeader title="Documentos" description="Guarde contratos, alvarás, boletos e as notas de compra. Só os administradores veem." />
      {admin ? (
        <>
          <div className="mb-4">
            <Segmentado<Aba>
              rotulo="Aba"
              valor={aba}
              aoMudar={(v) => setBusca(v === "documentos" ? {} : { aba: v }, { replace: true })}
              opcoes={[
                { valor: "documentos", rotulo: "Documentos" },
                { valor: "notas", rotulo: "Guardar nota" },
                { valor: "contratos", rotulo: "Contratos" },
              ]}
            />
          </div>
          {aba === "documentos" && <Documentos key="documento" quem={admin.nome} categoria="documento" />}
          {aba === "contratos" && <Documentos key="contrato" quem={admin.nome} categoria="contrato" />}
          {aba === "notas" && <GuardarNota />}
        </>
      ) : (
        <Card className="mx-auto flex max-w-md flex-col items-center gap-3 p-8 text-center">
          <Lock className="size-8 text-amarelo" />
          <p className="text-verde">Os documentos são só para administrador.</p>
          <Button onClick={() => void pedirSenha("configuracoes")}>Digitar a senha de administrador</Button>
        </Card>
      )}
    </>
  );
}

const TEXTOS: Record<Categoria, { titulo: string; botao: string; exemplo: string; um: string; varios: string; vazio: string; dica: string }> = {
  documento: {
    titulo: "Enviar documento",
    botao: "Guardar documento",
    exemplo: "Ex.: Alvará 2026",
    um: "documento",
    varios: "documentos",
    vazio: "Nenhum documento guardado",
    dica: "Anexe um arquivo acima e dê um nome para ele.",
  },
  contrato: {
    titulo: "Enviar contrato",
    botao: "Guardar contrato",
    exemplo: "Ex.: Comodato expositores JR 29-12-2026",
    um: "contrato",
    varios: "contratos",
    vazio: "Nenhum contrato guardado",
    dica: "Anexe o PDF ou a foto do contrato e dê um nome para ele.",
  },
};

function Documentos({ quem, categoria }: { quem: string; categoria: Categoria }) {
  const t = TEXTOS[categoria];
  const { dados, erro: erroLista } = useConsulta<Documento[]>("documentos_listar", { categoria });
  const [nome, setNome] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [apagando, setApagando] = useState<Documento | null>(null);
  const campoArquivo = useRef<HTMLInputElement>(null);

  function escolher(f: File | null) {
    setErro(null);
    if (f && f.size > LIMITE_BYTES) {
      setArquivo(null);
      if (campoArquivo.current) campoArquivo.current.value = "";
      return setErro("O arquivo passa de 20 MB. Escolha um menor.");
    }
    setArquivo(f);
    if (f && !nome.trim()) setNome(semExtensao(f.name).slice(0, 120));
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setAviso(null);
    if (!arquivo) return setErro("Anexe o arquivo.");
    if (!nome.trim()) return setErro("Informe o nome do arquivo.");
    setEnviando(true);
    let caminho: string | null = null;
    try {
      caminho = await enviarArquivo(arquivo);
      await executar("documento_registrar", { nome: nome.trim(), arquivo_nome: arquivo.name, caminho, tipo: arquivo.type || null, tamanho: arquivo.size, enviado_por: quem, categoria });
      setAviso(`“${nome.trim()}” guardado.`);
      setNome("");
      setArquivo(null);
      if (campoArquivo.current) campoArquivo.current.value = "";
    } catch (e) {
      // não deixa arquivo solto no Storage se o registro falhou
      if (caminho) await apagarArquivo(caminho).catch(() => undefined);
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  async function abrir(d: Documento, baixar: boolean) {
    setErro(null);
    // abre a aba já no clique (o navegador bloqueia se abrir depois)
    const janela = baixar ? null : window.open("", "_blank");
    try {
      const url = await linkDoArquivo(d.caminho, baixar ? d.arquivo_nome : undefined);
      if (baixar) {
        const a = document.createElement("a");
        a.href = url;
        a.download = d.arquivo_nome;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else if (janela) janela.location.href = url;
      else window.location.assign(url);
    } catch (e) {
      janela?.close();
      setErro((e as Error).message);
    }
  }

  async function confirmarApagar() {
    if (!apagando) return;
    const r = await executar<{ caminho: string }>("documento_excluir", { id: apagando.id });
    await apagarArquivo(r.caminho).catch(() => undefined);
    setAviso(`“${apagando.nome}” apagado.`);
    setApagando(null);
  }

  return (
    <div className="grid gap-5">
      <Card className="max-w-3xl">
        <form onSubmit={enviar} className="flex flex-col gap-4 p-4 sm:p-5" noValidate>
          <h2 className="flex items-center gap-2 font-semibold text-verde">
            <Upload className="size-4" /> {t.titulo}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Anexar arquivo" obrigatorio ajuda="PDF, foto, planilha, Word… até 20 MB.">
              {(id) => (
                <label
                  htmlFor={id}
                  className="flex h-11 cursor-pointer items-center gap-2 overflow-hidden rounded-xl border border-dashed border-linha bg-superficie px-3 text-sm text-verde hover:border-amarelo"
                >
                  <Paperclip className="size-4 shrink-0" />
                  <span className="truncate">{arquivo ? `${arquivo.name} (${tamanho(arquivo.size)})` : "Escolher arquivo"}</span>
                  <input id={id} ref={campoArquivo} type="file" className="sr-only" onChange={(e) => escolher(e.target.files?.[0] ?? null)} />
                </label>
              )}
            </Campo>
            <Campo rotulo="Nome do arquivo" obrigatorio ajuda={`Como vai aparecer na lista. ${t.exemplo}`}>
              {(id) => <Input id={id} maxLength={120} value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Contrato do ponto" />}
            </Campo>
          </div>
          {erro && <Aviso tom="erro">{erro}</Aviso>}
          {aviso && <Aviso tom="sucesso">{aviso}</Aviso>}
          <div className="flex justify-end">
            <Button type="submit" disabled={enviando}>
              <Upload className="size-4" /> {enviando ? "Enviando…" : t.botao}
            </Button>
          </div>
        </form>
      </Card>

      {erroLista && <Aviso tom="erro">{erroLista}</Aviso>}
      {!dados && !erroLista && <Carregando />}
      {dados && dados.length === 0 && (
        <Vazio icone={FolderOpen} titulo={t.vazio}>
          {t.dica}
        </Vazio>
      )}
      {dados && dados.length > 0 && (
        <Card>
          <p className="border-b border-linha px-4 py-2 text-sm text-texto-suave">
            {dados.length} {dados.length === 1 ? t.um : t.varios}
          </p>
          <ul className="divide-y divide-linha">
            {dados.map((d) => (
              <li key={d.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <FileText className="mt-0.5 size-5 shrink-0 text-amarelo" />
                  <div className="min-w-0">
                    <p className="font-semibold break-words text-verde">{d.nome}</p>
                    <p className="text-xs break-all text-texto-suave">
                      {d.arquivo_nome} · {tamanho(Number(d.tamanho))} · {quando(d.criado_em)}
                      {d.enviado_por ? ` · ${d.enviado_por}` : ""}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 gap-2 pl-8 sm:pl-0">
                  <Button variant="contorno" size="sm" onClick={() => void abrir(d, false)}>
                    <ExternalLink className="size-4" /> Abrir
                  </Button>
                  <Button variant="contorno" size="sm" onClick={() => void abrir(d, true)}>
                    <Download className="size-4" /> Baixar
                  </Button>
                  <Button variant="fantasma" size="sm" aria-label={`Apagar ${d.nome}`} onClick={() => setApagando(d)}>
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Confirmar
        aberto={apagando !== null}
        titulo="Apagar documento?"
        mensagem={apagando ? `“${apagando.nome}” e o arquivo dele serão apagados de vez.` : ""}
        textoConfirmar="Apagar"
        aoFechar={() => setApagando(null)}
        aoConfirmar={confirmarApagar}
      />
    </div>
  );
}

// Aba "Guardar nota": guarda a nota de compra em PDF (com o texto da nota) e,
// se quiser, liga à entrada no estoque.
function GuardarNota() {
  const { dados: entradas } = useConsulta<EntradaResumo[]>("listar_entradas_nota", {});
  const [notaId, setNotaId] = useState("");
  const recentes = (entradas ?? []).slice(0, 40);
  const escolhida = recentes.find((n) => n.id === notaId);
  return (
    <div className="grid gap-4">
      <Card className="grid max-w-3xl gap-3 p-4">
        <Campo rotulo="De qual entrada é essa nota? (opcional)" ajuda="Ligada a uma entrada, o PDF já leva os produtos e o total dela em texto.">
          {(id) => (
            <select id={id} value={notaId} onChange={(e) => setNotaId(e.target.value)} className="h-11 rounded-xl border border-linha bg-superficie px-3 text-verde">
              <option value="">Sem entrada ligada</option>
              {recentes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.numero_formatado} · {dataBR(n.data_entrada)} · {n.fornecedor_nome ?? (n.observacoes ?? "sem fornecedor").slice(0, 40)}
                </option>
              ))}
            </select>
          )}
        </Campo>
        <AnexarFotoNota
          notaId={notaId || null}
          nome={escolhida ? `Nota ${escolhida.numero_formatado}${escolhida.fornecedor_nome ? ` · ${escolhida.fornecedor_nome}` : ""}` : undefined}
        />
      </Card>
      <section className="grid gap-2">
        <h2 className="font-semibold text-verde">Notas guardadas</h2>
        <ListaFotosNotas />
      </section>
    </div>
  );
}
