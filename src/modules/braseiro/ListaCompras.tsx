import { useEffect, useMemo, useState } from "react";
import { Check, ClipboardCopy, MessageCircle, RotateCcw } from "lucide-react";
import { LISTA_COMPRAS, textoDaLista } from "@/modules/braseiro/itensListaCompras";

// Aba "Lista de compras" do Braseiro: marcar o que já foi comprado/pedido.
// O que foi marcado fica guardado neste aparelho (não usa o banco).

const CHAVE = "braseiro.lista-compras.marcados";

function lerMarcados(): Set<string> {
  try {
    const t = localStorage.getItem(CHAVE);
    return new Set(t ? (JSON.parse(t) as string[]) : []);
  } catch {
    return new Set();
  }
}

export function ListaCompras() {
  const [marcados, setMarcados] = useState<Set<string>>(lerMarcados);
  const [soFaltando, setSoFaltando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const total = useMemo(() => LISTA_COMPRAS.reduce((s, g) => s + g.itens.length, 0), []);

  useEffect(() => {
    try {
      localStorage.setItem(CHAVE, JSON.stringify([...marcados]));
    } catch {
      /* sem armazenamento: vale só enquanto a tela está aberta */
    }
  }, [marcados]);

  const alternar = (id: string) =>
    setMarcados((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const marcarGrupo = (ids: string[], marcar: boolean) =>
    setMarcados((m) => {
      const n = new Set(m);
      for (const id of ids) {
        if (marcar) n.add(id);
        else n.delete(id);
      }
      return n;
    });

  async function copiar() {
    const texto = textoDaLista(marcados, true);
    try {
      await navigator.clipboard.writeText(texto);
      setAviso("Lista do que falta copiada.");
    } catch {
      setAviso("Não deu para copiar neste aparelho.");
    }
    setTimeout(() => setAviso(null), 3000);
  }

  const faltam = total - marcados.size;
  const pct = Math.round((marcados.size / total) * 100);

  return (
    <section className="mx-auto max-w-4xl">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-white">Lista de compras</h2>
          <p className="text-sm text-[var(--brs-suave)]">Toque no item para marcar. Fica guardado neste aparelho.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void copiar()} className="flex h-10 items-center gap-2 rounded-lg border border-[var(--brs-linha)] px-3 text-sm font-semibold text-white hover:border-[var(--brs-brasa)]">
            <ClipboardCopy className="size-4" /> Copiar o que falta
          </button>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(textoDaLista(marcados, true))}`}
            target="_blank"
            rel="noreferrer"
            className="flex h-10 items-center gap-2 rounded-lg border border-[var(--brs-linha)] px-3 text-sm font-semibold text-white hover:border-[var(--brs-brasa)]"
          >
            <MessageCircle className="size-4" /> WhatsApp
          </a>
          <button
            type="button"
            onClick={() => {
              if (marcados.size && window.confirm("Desmarcar todos os itens da lista?")) setMarcados(new Set());
            }}
            className="flex h-10 items-center gap-2 rounded-lg border border-[var(--brs-linha)] px-3 text-sm font-semibold text-[var(--brs-suave)] hover:text-white"
          >
            <RotateCcw className="size-4" /> Desmarcar tudo
          </button>
        </div>
      </div>

      <div className="mb-4 rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="font-semibold text-white">
            {marcados.size} de {total} marcados {faltam > 0 ? `· faltam ${faltam}` : "· lista completa!"}
          </span>
          <label className="flex items-center gap-2 text-[var(--brs-suave)]">
            <input type="checkbox" checked={soFaltando} onChange={(e) => setSoFaltando(e.target.checked)} /> Mostrar só o que falta
          </label>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--brs-carvao-2)]" aria-hidden>
          <div className="h-full rounded-full bg-[var(--brs-brasa)] transition-all" style={{ width: `${pct}%` }} />
        </div>
      </div>
      {aviso && <p role="status" className="mb-3 rounded-xl border border-[var(--brs-brasa)]/50 bg-[var(--brs-brasa)]/10 p-3 text-sm text-[var(--brs-chama)]">{aviso}</p>}

      <div className="grid gap-4">
        {LISTA_COMPRAS.map((g) => {
          const itens = g.itens.filter((i) => !soFaltando || !marcados.has(i.id));
          if (!itens.length) return null;
          const ids = g.itens.map((i) => i.id);
          const todos = ids.every((id) => marcados.has(id));
          const feitos = ids.filter((id) => marcados.has(id)).length;
          return (
            <div key={g.id} className="overflow-hidden rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)]">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--brs-linha)] px-4 py-2.5">
                <h3 className="font-bold text-white">
                  {g.titulo} <span className="text-sm font-normal text-[var(--brs-suave)]">({feitos}/{ids.length})</span>
                </h3>
                <button type="button" onClick={() => marcarGrupo(ids, !todos)} className="shrink-0 text-xs font-semibold text-[var(--brs-chama)] underline">
                  {todos ? "Desmarcar grupo" : "Marcar grupo"}
                </button>
              </div>
              <ul className="divide-y divide-[var(--brs-linha)]">
                {itens.map((i) => {
                  const ok = marcados.has(i.id);
                  return (
                    <li key={i.id}>
                      <label className="flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2 hover:bg-[var(--brs-carvao-2)]">
                        <input type="checkbox" className="sr-only" checked={ok} onChange={() => alternar(i.id)} />
                        <span
                          aria-hidden
                          className={`flex size-6 shrink-0 items-center justify-center rounded-md border-2 ${ok ? "border-[var(--brs-brasa)] bg-[var(--brs-brasa)] text-black" : "border-[var(--brs-linha)]"}`}
                        >
                          {ok && <Check className="size-4" strokeWidth={3} />}
                        </span>
                        <span className={`min-w-0 flex-1 ${ok ? "text-[var(--brs-suave)] line-through" : "text-white"}`}>{i.nome}</span>
                        <span className={`shrink-0 text-sm font-semibold tabular-nums ${ok ? "text-[var(--brs-suave)]" : "text-[var(--brs-chama)]"}`}>{i.quantidade}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
        {soFaltando && faltam === 0 && <p className="rounded-xl border border-[var(--brs-linha)] p-6 text-center text-white">Tudo marcado! 🎉</p>}
      </div>
    </section>
  );
}
