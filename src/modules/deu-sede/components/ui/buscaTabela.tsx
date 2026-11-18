import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Search, X } from "lucide-react";
import { CampoBusca } from "@/modules/deu-sede/components/ui/filtros";
import { normalizarBusca } from "@/modules/deu-sede/domain/formatos";
import { cn } from "@/lib/utils";

// Pesquisa em qualquer tabela: esconde as linhas (tbody) que não têm todas
// as palavras digitadas (sem diferença de acento e maiúscula). Vale para
// tabelas que mudam depois (observa a tabela). Linha com data-sempre não
// some (ex.: linha de total dentro do corpo). Tabelas pequenas (menos de
// `minimo` linhas) não mostram o campo.

/** Quantas linhas a tabela precisa ter para aparecer a pesquisa. */
export const MINIMO_LINHAS_BUSCA = 6;

/** Linha bate com a pesquisa? (todas as palavras, sem acento) */
export function linhaBate(texto: string | null | undefined, busca: string): boolean {
  const termos = normalizarBusca(busca).split(/\s+/).filter(Boolean);
  if (!termos.length) return true;
  const t = normalizarBusca(texto);
  return termos.every((p) => t.includes(p));
}

export function ComBusca({
  children,
  placeholder = "Pesquisar na tabela",
  minimo = MINIMO_LINHAS_BUSCA,
  tom = "claro",
  recuo = true,
  className,
}: {
  children: ReactNode;
  placeholder?: string;
  minimo?: number;
  /** escuro: telas do BRASEIRO */
  tom?: "claro" | "escuro";
  /** espaço dos lados do campo (seções sem espaço interno) */
  recuo?: boolean;
  className?: string;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const [busca, setBusca] = useState("");
  const [conta, setConta] = useState({ total: 0, visiveis: 0, rodape: false });

  const aplicar = useCallback(() => {
    const el = caixa.current;
    if (!el) return;
    let total = 0;
    let visiveis = 0;
    for (const tr of el.querySelectorAll<HTMLTableRowElement>("tbody > tr")) {
      // tabela dentro de outra tabela: quem decide é a linha de fora
      const tabela = tr.closest("table");
      const tabelaDeFora = tabela?.parentElement?.closest("table");
      if (tabelaDeFora && el.contains(tabelaDeFora)) continue;
      total++;
      const mostra = tr.dataset.sempre !== undefined || linhaBate(tr.textContent, busca);
      if (tr.hidden === mostra) tr.hidden = !mostra;
      if (mostra) visiveis++;
    }
    const rodape = !!el.querySelector("tfoot");
    setConta((c) => (c.total === total && c.visiveis === visiveis && c.rodape === rodape ? c : { total, visiveis, rodape }));
  }, [busca]);

  useLayoutEffect(() => {
    aplicar();
    const el = caixa.current;
    if (!el) return;
    // linhas novas ou texto que muda depois (carregou, abriu, editou)
    const obs = new MutationObserver(aplicar);
    obs.observe(el, { childList: true, subtree: true, characterData: true });
    return () => obs.disconnect();
  }, [aplicar]);

  const ativa = busca.trim() !== "";
  const mostrarCampo = ativa || conta.total >= minimo;
  const escuro = tom === "escuro";
  const suave = escuro ? "text-[var(--brs-suave)]" : "text-texto-suave";

  return (
    <div className={cn("flex min-w-0 flex-col", className)}>
      {mostrarCampo && (
        <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 pb-3", recuo && "px-4 sm:px-5")}>
          {escuro ? (
            <div className="relative min-w-0 flex-1 basis-56">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--brs-suave)]" />
              <input
                type="search"
                maxLength={80}
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder={placeholder}
                aria-label={placeholder}
                className="h-10 w-full rounded-lg border border-[var(--brs-linha)] bg-[var(--brs-preto)] pr-10 pl-9 text-sm text-white placeholder:text-[var(--brs-suave)] focus:border-[var(--brs-brasa)] focus:outline-none [&::-webkit-search-cancel-button]:hidden"
              />
              {busca && (
                <button
                  type="button"
                  onClick={() => setBusca("")}
                  className="absolute top-1/2 right-1 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--brs-suave)] hover:text-white"
                  aria-label="Limpar busca"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
          ) : (
            <CampoBusca valor={busca} aoMudar={setBusca} placeholder={placeholder} className="flex-1 basis-56" />
          )}
          {ativa && (
            <span className={cn("text-xs tabular-nums", suave)} role="status">
              {conta.visiveis} de {conta.total} {conta.total === 1 ? "linha" : "linhas"}
              {conta.rodape && " · o total no fim soma todas"}
            </span>
          )}
        </div>
      )}
      <div ref={caixa} className="min-w-0">
        {children}
      </div>
      {ativa && conta.visiveis === 0 && (
        <p className={cn("py-3 text-sm", suave, recuo && "px-4 sm:px-5")}>Nenhuma linha com “{busca.trim()}”.</p>
      )}
    </div>
  );
}
