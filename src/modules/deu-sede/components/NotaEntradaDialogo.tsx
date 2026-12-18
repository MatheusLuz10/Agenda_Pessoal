import { useState } from "react";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Trash2 } from "lucide-react";
import { Interruptor } from "@/modules/deu-sede/components/ui/input";
import { chamar, executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { useSenha } from "@/modules/deu-sede/senha";
import type { Acesso, EntradaNota } from "@/modules/deu-sede/data/tipos";
import { dataBR, dataHoraBR, descreverEmbalagem, moeda, numero } from "@/modules/deu-sede/domain/formatos";
import { cn } from "@/lib/utils";
import { AnexarFotoNota, ListaFotosNotas } from "@/modules/deu-sede/components/FotosNotas";

// "Compra avulsa": a nota só conta no Total comprado (painel, relatórios e
// fornecedor) quando alguém liga esta opção. Ligar cria um pedido avulso
// recebido com os itens e preços da nota; desligar tira esse pedido. O
// estoque não muda (a nota já deu a entrada). Só admin e comprador mudam.
function CompraAvulsa({ nota }: { nota: EntradaNota }) {
  const { dados: acesso } = useConsulta<Acesso | null>("meu_acesso");
  const podeMudar = acesso?.papel === "admin" || acesso?.papel === "comprador";
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const compra = nota.compra_avulsa ?? null;

  async function mudar(avulsa: boolean) {
    if (enviando) return;
    setEnviando(true);
    setErro(null);
    try {
      await executar("definir_compra_avulsa", { id: nota.id, avulsa });
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section aria-label="Compra avulsa" className={cn("flex flex-col gap-1 rounded-xl border p-3", compra ? "border-verde/40 bg-verde/5" : "border-linha")}>
      {podeMudar ? (
        <Interruptor ligado={!!compra} aoMudar={mudar} rotulo={enviando ? "Compra avulsa (salvando…)" : "Compra avulsa"} />
      ) : (
        <p className="text-sm font-medium text-verde">Compra avulsa: {compra ? "sim" : "não"}</p>
      )}
      <p className="text-sm text-texto-suave">
        {compra ? (
          <>
            Conta no <strong className="text-verde">Total comprado</strong> como {compra.numero_formatado} ({moeda(compra.valor_total)}).
            {podeMudar && " Desligue para tirar."}
          </>
        ) : (
          <>
            Não conta no Total comprado.{podeMudar && ` Ligue para somar o valor desta nota (${moeda(nota.total)}).`} O estoque não muda.
          </>
        )}
      </p>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
    </section>
  );
}

interface PreviaExclusao {
  numero_formatado: string;
  itens: number;
  unidades: number;
  produtos_criados: { id: string; nome: string }[];
  ficam_negativos: { nome: string; saldo_depois: number }[];
}

// Excluir a entrada (0058): tira do estoque o que ela colocou e, se marcado,
// apaga os produtos cadastrados por ela. Mostra antes o que vai acontecer
// e pede a senha de um administrador.
function ExcluirEntrada({ nota, aoExcluir }: { nota: EntradaNota; aoExcluir: (texto: string) => void }) {
  const { dados: acesso } = useConsulta<Acesso | null>("meu_acesso");
  const { confirmarComSenha } = useSenha();
  const pode = acesso?.papel === "admin" || acesso?.papel === "comprador";
  const [previa, setPrevia] = useState<PreviaExclusao | null>(null);
  const [apagarProdutos, setApagarProdutos] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  if (!pode) return null;

  async function abrir() {
    setErro(null);
    try {
      setPrevia(await chamar<PreviaExclusao>("excluir_entrada_nota", { id: nota.id, simular: true, apagar_produtos: true }));
    } catch (e) {
      setErro((e as Error).message);
    }
  }
  async function excluir() {
    if (!previa || enviando) return;
    if (!(await confirmarComSenha(`Excluir a entrada ${previa.numero_formatado}`))) return;
    setEnviando(true);
    setErro(null);
    try {
      const r = await executar<{ produtos?: { excluidos: string[]; bloqueados: { nome: string; motivo: string }[] } }>("excluir_entrada_nota", {
        id: nota.id,
        apagar_produtos: apagarProdutos && previa.produtos_criados.length > 0,
      });
      const partes = [`Entrada ${previa.numero_formatado} excluída: ${numero(previa.unidades)} un saíram do estoque.`];
      if (r.produtos?.excluidos.length) partes.push(`Produtos apagados: ${r.produtos.excluidos.join(", ")}.`);
      if (r.produtos?.bloqueados.length) partes.push(`Não apagados: ${r.produtos.bloqueados.map((b) => `${b.nome} (${b.motivo})`).join("; ")}.`);
      aoExcluir(partes.join(" "));
    } catch (e) {
      setErro((e as Error).message);
      setEnviando(false);
    }
  }

  return (
    <section aria-label="Excluir esta entrada" className="flex flex-col gap-2 rounded-xl border border-perigo/40 p-3">
      {!previa ? (
        <Button variant="perigo" size="sm" className="self-start" onClick={() => void abrir()}>
          <Trash2 className="size-4" /> Excluir esta entrada
        </Button>
      ) : (
        <>
          <p className="font-semibold text-perigo">Excluir a entrada {previa.numero_formatado} do banco de dados?</p>
          <p className="text-sm text-texto">
            Saem do estoque <strong>{numero(previa.unidades)} un</strong> ({previa.itens} {previa.itens === 1 ? "produto" : "produtos"} da nota). A nota é apagada. Não dá para desfazer.
          </p>
          {previa.produtos_criados.length > 0 ? (
            <label className="flex cursor-pointer gap-2 text-sm text-texto">
              <input type="checkbox" className="mt-0.5 size-4 accent-verde" checked={apagarProdutos} onChange={(e) => setApagarProdutos(e.target.checked)} />
              <span>
                Apagar também {previa.produtos_criados.length === 1 ? "o produto cadastrado" : `os ${previa.produtos_criados.length} produtos cadastrados`} por esta nota:{" "}
                <strong className="text-verde">{previa.produtos_criados.map((x) => x.nome).join(", ")}</strong>
              </span>
            </label>
          ) : (
            <p className="text-sm text-texto-suave">Nenhum produto foi cadastrado por esta nota (todos já existiam e continuam).</p>
          )}
          {previa.ficam_negativos.length > 0 && (
            <Aviso tom="atencao">
              Já venderam parte do que esta nota trouxe; o estoque fica negativo em: {previa.ficam_negativos.map((x) => `${x.nome} (${numero(x.saldo_depois)} un)`).join(", ")}.
            </Aviso>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="perigo" size="sm" disabled={enviando} onClick={() => void excluir()}>
              <Trash2 className="size-4" /> {enviando ? "Excluindo…" : "Excluir de vez"}
            </Button>
            <Button variant="contorno" size="sm" onClick={() => setPrevia(null)}>
              Cancelar
            </Button>
          </div>
        </>
      )}
      {erro && <Aviso tom="erro">{erro}</Aviso>}
    </section>
  );
}

// Uma entrada por nota já gravada: o que entrou de cada produto, os preços
// e a lista colada como veio (para conferir com a nota em papel).
// 0095: fotos da nota desta entrada (só administrador vê e anexa)
function FotosDaEntrada({ nota }: { nota: EntradaNota }) {
  const { operador, autorizador } = useSenha();
  if (!(autorizador || operador?.papel === "admin")) return null;
  return (
    <section aria-label="Fotos da nota" className="flex flex-col gap-2 rounded-xl border border-linha p-3">
      <h3 className="text-sm font-semibold text-verde">Fotos da nota</h3>
      <ListaFotosNotas notaId={nota.id} vazio="Nenhuma foto desta nota." />
      <AnexarFotoNota notaId={nota.id} nome={`Nota ${nota.numero_formatado}${nota.fornecedor_nome ? ` · ${nota.fornecedor_nome}` : ""}`} rotulo="Anexar foto desta nota" />
    </section>
  );
}

export function NotaEntradaDialogo({ id, aoFechar, aoExcluir }: { id: string | null; aoFechar: () => void; aoExcluir?: (texto: string) => void }) {
  // mensagem da exclusão, só para a nota que foi excluída
  const [exclusao, setExclusao] = useState<{ id: string; texto: string } | null>(null);
  const excluida = exclusao && exclusao.id === id ? exclusao.texto : null;
  const { dados: nota, erro } = useConsulta<EntradaNota>("obter_entrada_nota", id && !excluida ? { id } : null);
  return (
    <Dialogo
      aberto={!!id}
      titulo={nota ? `Entrada ${nota.numero_formatado}` : "Entrada por nota"}
      aoFechar={aoFechar}
      rodape={
        <Button variant="contorno" onClick={aoFechar}>
          Fechar
        </Button>
      }
    >
      {excluida ? (
        <Aviso tom="sucesso">{excluida}</Aviso>
      ) : erro ? (
        <Aviso tom="erro">{erro}</Aviso>
      ) : !nota ? (
        <Carregando />
      ) : (
        <div className="flex flex-col gap-4">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <div>
              <dt className="text-texto-suave">Data da entrada</dt>
              <dd className="font-medium text-verde">{dataBR(nota.data_entrada)}</dd>
            </div>
            <div>
              <dt className="text-texto-suave">Nº da nota fiscal</dt>
              <dd className="font-medium text-verde">{nota.numero_nota || "—"}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-texto-suave">Fornecedor</dt>
              <dd className="truncate font-medium text-verde">{nota.fornecedor_nome ?? "Sem fornecedor"}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-texto-suave">Registrada</dt>
              <dd className="font-medium text-verde">
                {dataHoraBR(nota.created_at)}
                {nota.criado_por_nome ? ` · ${nota.criado_por_nome}` : ""}
              </dd>
            </div>
          </dl>

          <section aria-label="Produtos da nota">
            <h3 className="mb-2 text-sm font-semibold text-verde">
              {nota.itens.length} {nota.itens.length === 1 ? "produto" : "produtos"}
            </h3>
            <ul className="flex flex-col divide-y divide-linha rounded-xl border border-linha">
              {nota.itens.map((i) => {
                const q = Number(i.quantidade_embalagens);
                const un = Number(i.unidades_por_embalagem);
                return (
                  <li key={i.id} className="px-3 py-2">
                    <p className="font-medium break-words text-verde">
                      {i.produto_nome}
                      {i.codigo && <span className="text-xs font-normal text-texto-suave"> · cód. {i.codigo}</span>}
                      {i.produto_ativo === false && <span className="text-xs font-semibold text-marrom"> · produto desativado</span>}
                    </p>
                    <p className="text-sm text-texto-suave">
                      {numero(q)} × {descreverEmbalagem(i.tipo_embalagem, un)} ·{" "}
                      {i.no_estoque === undefined ? (
                        <strong className="text-verde">entrou {numero(q * un)} un</strong>
                      ) : Number(i.no_estoque) > 0 ? (
                        <strong className="text-verde">entrou {numero(i.no_estoque)} un no estoque</strong>
                      ) : (
                        <strong className="text-perigo">não entrou no estoque</strong>
                      )}
                      {i.saldo_atual !== undefined && i.saldo_atual !== null && <> · saldo hoje {numero(i.saldo_atual)} un</>}
                    </p>
                    <p className="text-sm text-texto-suave">
                      {i.preco_embalagem === null ? "sem preço" : `${moeda(i.preco_embalagem)} por embalagem`} ·{" "}
                      <span className="tabular-nums">{moeda(i.subtotal)}</span>
                    </p>
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-right font-semibold text-verde">Total {moeda(nota.total)}</p>
          </section>

          <CompraAvulsa nota={nota} />

          <FotosDaEntrada nota={nota} />

          {nota.observacoes && (
            <p className="text-sm text-texto-suave">
              <span className="font-medium text-verde">Observações:</span> {nota.observacoes}
            </p>
          )}

          {nota.lista_colada ? (
            <details className="rounded-xl border border-linha">
              <summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-verde">Lista colada (como veio)</summary>
              <pre className="max-h-64 overflow-y-auto border-t border-linha px-3 py-2 font-sans text-sm break-words whitespace-pre-wrap text-texto">
                {nota.lista_colada}
              </pre>
            </details>
          ) : null}

          <ExcluirEntrada
            nota={nota}
            aoExcluir={(texto) => {
              setExclusao({ id: nota.id, texto });
              aoExcluir?.(texto);
            }}
          />
        </div>
      )}
    </Dialogo>
  );
}
