import { useEffect, useMemo, useState } from "react";
import { Check, ClipboardCopy, MessageCircle, RotateCcw, Send, X } from "lucide-react";
import { LISTA_COMPRAS, textoPedido } from "@/modules/braseiro/itensListaCompras";
import { contemBusca } from "@/modules/deu-sede/domain/formatos";
import { BuscaBr, NadaEncontrado } from "@/modules/braseiro/gerenciarUi";

// Aba "Lista de compras" do Braseiro: selecionar o que vai pedir e tocar em
// "Realizar pedido" — sai um texto simples (quantidade e produto) para o
// WhatsApp. A seleção fica guardada neste aparelho (não usa o banco).

const CHAVE = "braseiro.lista-compras.marcados";

function lerSelecionados(): Set<string> {
  try {
    const t = localStorage.getItem(CHAVE);
    return new Set(t ? (JSON.parse(t) as string[]) : []);
  } catch {
    return new Set();
  }
}

export function ListaCompras() {
  const [sel, setSel] = useState<Set<string>>(lerSelecionados);
  const [soSelecionados, setSoSelecionados] = useState(false);
  const [busca, setBusca] = useState("");
  const [pedido, setPedido] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const total = useMemo(() => LISTA_COMPRAS.reduce((s, g) => s + g.itens.length, 0), []);

  useEffect(() => {
    try {
      localStorage.setItem(CHAVE, JSON.stringify([...sel]));
    } catch {
      /* sem armazenamento: vale só enquanto a tela está aberta */
    }
  }, [sel]);

  const alternar = (id: string) =>
    setSel((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const marcarGrupo = (ids: string[], marcar: boolean) =>
    setSel((m) => {
      const n = new Set(m);
      for (const id of ids) {
        if (marcar) n.add(id);
        else n.delete(id);
      }
      return n;
    });

  async function copiar() {
    if (!pedido) return;
    try {
      await navigator.clipboard.writeText(pedido);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      /* sem permissão: o texto continua na tela para copiar à mão */
    }
  }

  const botaoContorno = "flex h-10 items-center gap-2 rounded-lg border border-[var(--brs-linha)] px-3 text-sm font-semibold text-white hover:border-[var(--brs-brasa)]";

  return (
    <section className="mx-auto max-w-4xl pb-20">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-white">Lista de compras</h2>
          <p className="text-sm text-[var(--brs-suave)]">Toque nos itens que vai pedir e depois em “Realizar pedido”.</p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (sel.size && window.confirm("Limpar a seleção?")) setSel(new Set());
          }}
          className="flex h-10 items-center gap-2 rounded-lg border border-[var(--brs-linha)] px-3 text-sm font-semibold text-[var(--brs-suave)] hover:text-white"
        >
          <RotateCcw className="size-4" /> Limpar seleção
        </button>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-3 text-sm">
        <span className="font-semibold text-white">
          {sel.size} de {total} selecionados
        </span>
        <BuscaBr valor={busca} aoMudar={setBusca} placeholder="Pesquisar item" className="order-last w-full sm:order-none sm:w-64" />
        <label className="flex items-center gap-2 text-[var(--brs-suave)]">
          <input type="checkbox" checked={soSelecionados} onChange={(e) => setSoSelecionados(e.target.checked)} /> Mostrar só os selecionados
        </label>
      </div>

      <div className="grid gap-4">
        {busca.trim() && !LISTA_COMPRAS.some((g) => g.itens.some((i) => (!soSelecionados || sel.has(i.id)) && contemBusca(busca, i.nome, g.titulo))) && <NadaEncontrado busca={busca} />}
        {LISTA_COMPRAS.map((g) => {
          const itens = g.itens.filter((i) => (!soSelecionados || sel.has(i.id)) && contemBusca(busca, i.nome, g.titulo));
          if (!itens.length) return null;
          const ids = g.itens.map((i) => i.id);
          const todos = ids.every((id) => sel.has(id));
          const feitos = ids.filter((id) => sel.has(id)).length;
          return (
            <div key={g.id} className="overflow-hidden rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)]">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--brs-linha)] px-4 py-2.5">
                <h3 className="font-bold text-white">
                  {g.titulo} <span className="text-sm font-normal text-[var(--brs-suave)]">({feitos}/{ids.length})</span>
                </h3>
                <button type="button" onClick={() => marcarGrupo(ids, !todos)} className="shrink-0 text-xs font-semibold text-[var(--brs-chama)] underline">
                  {todos ? "Tirar o grupo" : "Selecionar grupo"}
                </button>
              </div>
              <ul className="divide-y divide-[var(--brs-linha)]">
                {itens.map((i) => {
                  const ok = sel.has(i.id);
                  return (
                    <li key={i.id}>
                      <label className={`flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2 hover:bg-[var(--brs-carvao-2)] ${ok ? "bg-[var(--brs-brasa)]/10" : ""}`}>
                        <input type="checkbox" className="sr-only" checked={ok} onChange={() => alternar(i.id)} />
                        <span
                          aria-hidden
                          className={`flex size-6 shrink-0 items-center justify-center rounded-md border-2 ${ok ? "border-[var(--brs-brasa)] bg-[var(--brs-brasa)] text-black" : "border-[var(--brs-linha)]"}`}
                        >
                          {ok && <Check className="size-4" strokeWidth={3} />}
                        </span>
                        <span className={`min-w-0 flex-1 ${ok ? "font-semibold text-white" : "text-[var(--brs-suave)]"}`}>{i.nome}</span>
                        <span className={`shrink-0 text-sm font-semibold tabular-nums ${ok ? "text-[var(--brs-chama)]" : "text-[var(--brs-suave)]"}`}>{i.quantidade}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
        {soSelecionados && sel.size === 0 && <p className="rounded-xl border border-[var(--brs-linha)] p-6 text-center text-white">Nenhum item selecionado.</p>}
      </div>

      {/* botão fixo embaixo */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--brs-linha)] bg-[var(--brs-preto)]/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
          <span className="text-sm text-[var(--brs-suave)]">{sel.size ? `${sel.size} ${sel.size === 1 ? "item" : "itens"} no pedido` : "Selecione os itens"}</span>
          <button
            type="button"
            disabled={sel.size === 0}
            onClick={() => {
              setCopiado(false);
              setPedido(textoPedido(sel));
            }}
            className="flex h-11 items-center gap-2 rounded-xl bg-[var(--brs-vermelho)] px-5 text-sm font-bold text-white disabled:opacity-40"
          >
            <Send className="size-4" /> Realizar pedido
          </button>
        </div>
      </div>

      {pedido && (
        <div role="dialog" aria-modal="true" aria-label="Pedido" className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4" onClick={() => setPedido(null)}>
          <div className="flex max-h-[90dvh] w-full max-w-lg flex-col rounded-t-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-[var(--brs-linha)] px-4 py-3">
              <h3 className="font-bold text-white">Pedido ({sel.size} {sel.size === 1 ? "item" : "itens"})</h3>
              <button type="button" aria-label="Fechar" onClick={() => setPedido(null)} className="flex size-9 items-center justify-center rounded-lg text-[var(--brs-suave)] hover:text-white">
                <X className="size-5" />
              </button>
            </div>
            <pre className="min-h-0 flex-1 overflow-y-auto px-4 py-3 font-sans text-sm whitespace-pre-wrap text-white">{pedido}</pre>
            <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--brs-linha)] px-4 py-3">
              <button type="button" onClick={() => void copiar()} className={botaoContorno}>
                <ClipboardCopy className="size-4" /> {copiado ? "Copiado!" : "Copiar"}
              </button>
              <a href={`https://wa.me/?text=${encodeURIComponent(pedido)}`} target="_blank" rel="noreferrer" className="flex h-10 items-center gap-2 rounded-lg bg-[#25d366] px-4 text-sm font-bold text-black">
                <MessageCircle className="size-4" /> Enviar no WhatsApp
              </a>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
