import { useEffect, useRef, type ReactNode } from "react";
import { Search, X } from "lucide-react";
import { ATALHOS_PERIODO, periodoBraseiro, type PeriodoBr } from "@/modules/braseiro/vendasRelatorio";

// Caixas e mensagens das telas do Gerenciar do Braseiro.

export function Cartao({ titulo, subtitulo, children, className = "", acao }: { titulo?: ReactNode; subtitulo?: ReactNode; children: ReactNode; className?: string; acao?: ReactNode }) {
  return (
    <section className={`rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4 ${className}`}>
      {(titulo || acao) && (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            {titulo && <h3 className="font-bold text-white">{titulo}</h3>}
            {subtitulo && <p className="text-xs text-[var(--brs-suave)]">{subtitulo}</p>}
          </div>
          {acao}
        </div>
      )}
      {children}
    </section>
  );
}

export function Mensagens({ erro, aviso }: { erro: string | null; aviso: string | null }) {
  return (
    <>
      {erro && <p role="alert" className="mb-3 rounded-xl border border-[var(--brs-vermelho)]/60 bg-[var(--brs-vermelho)]/10 px-4 py-3 text-sm font-semibold text-white">{erro}</p>}
      {aviso && <p role="status" className="mb-3 rounded-xl border border-[var(--brs-brasa)]/50 bg-[var(--brs-brasa)]/10 px-4 py-3 text-sm font-semibold text-[var(--brs-chama)]">{aviso}</p>}
    </>
  );
}

/** Número de destaque (vendido, comandas, lucro...). */
export function Indicador({ titulo, valor, detalhe, destaque, alerta }: { titulo: string; valor: string; detalhe?: string; destaque?: boolean; alerta?: boolean }) {
  return (
    <article className={`min-w-0 rounded-xl border p-3 ${destaque ? "border-[var(--brs-brasa)]/60 bg-[var(--brs-brasa)]/10" : "border-[var(--brs-linha)] bg-[var(--brs-carvao)]"}`}>
      <p className="text-xs text-[var(--brs-suave)]">{titulo}</p>
      <p className={`mt-1 text-lg font-black break-words ${alerta ? "text-[var(--brs-vermelho)]" : destaque ? "text-[var(--brs-chama)]" : "text-white"}`}>{valor}</p>
      {detalhe && <p className="text-xs text-[var(--brs-suave)]">{detalhe}</p>}
    </article>
  );
}

/** Atalhos (hoje, ontem, 7 dias, mês...) e, em "Outro", as duas datas. */
export function FiltroPeriodoBr({ valor, aoMudar }: { valor: PeriodoBr; aoMudar: (p: PeriodoBr) => void }) {
  const data =
    "h-10 w-full min-w-0 rounded-lg border border-[var(--brs-linha)] bg-[var(--brs-preto)] px-2 text-sm text-white [color-scheme:dark] focus:border-[var(--brs-vermelho)] focus:outline-none sm:w-40";
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      <div role="group" aria-label="Período" className="flex gap-1 overflow-x-auto pb-1 sm:pb-0">
        {ATALHOS_PERIODO.map((a) => (
          <button
            key={a.valor}
            type="button"
            aria-pressed={valor.atalho === a.valor}
            onClick={() => aoMudar(periodoBraseiro(a.valor, valor))}
            className={`h-9 shrink-0 rounded-lg px-3 text-sm font-semibold ${
              valor.atalho === a.valor ? "bg-[var(--brs-vermelho)] text-white" : "border border-[var(--brs-linha)] text-[var(--brs-suave)] hover:text-white"
            }`}
          >
            {a.rotulo}
          </button>
        ))}
      </div>
      {valor.atalho === "personalizado" && (
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:flex">
          <input type="date" aria-label="Data inicial" className={data} value={valor.de} max={valor.ate} onChange={(e) => e.target.value && aoMudar({ ...valor, de: e.target.value })} />
          <span className="text-sm text-[var(--brs-suave)]">até</span>
          <input type="date" aria-label="Data final" className={data} value={valor.ate} min={valor.de} onChange={(e) => e.target.value && aoMudar({ ...valor, ate: e.target.value })} />
        </div>
      )}
    </div>
  );
}

/** Janela no visual do BRASEIRO (no celular abre de baixo). */
export function JanelaBr({ titulo, aoFechar, children, largura = "sm:max-w-lg" }: { titulo: string; aoFechar: () => void; children: ReactNode; largura?: string }) {
  const aoFecharRef = useRef(aoFechar);
  useEffect(() => {
    aoFecharRef.current = aoFechar;
  });
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => e.key === "Escape" && aoFecharRef.current();
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={titulo}>
      <button type="button" className="absolute inset-0 bg-black/75" aria-label="Fechar" onClick={aoFechar} />
      <div className={`relative flex max-h-[90dvh] w-full flex-col rounded-t-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] sm:rounded-2xl ${largura}`}>
        <div className="flex items-center justify-between gap-3 border-b border-[var(--brs-linha)] px-5 py-3">
          <h2 className="text-base font-black text-white">{titulo}</h2>
          <button type="button" onClick={aoFechar} aria-label="Fechar" className="flex size-10 items-center justify-center rounded-xl text-[var(--brs-suave)] hover:bg-[var(--brs-carvao-2)] hover:text-white">
            <X className="size-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </div>
  );
}

/** Barra de pesquisa no visual do BRASEIRO (sem diferença de acento e maiúscula: use contemBusca). */
export function BuscaBr({ valor, aoMudar, placeholder = "Pesquisar", className = "" }: { valor: string; aoMudar: (v: string) => void; placeholder?: string; className?: string }) {
  return (
    <div className={`relative min-w-0 ${className}`}>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--brs-suave)]" />
      <input
        type="search"
        maxLength={80}
        value={valor}
        onChange={(e) => aoMudar(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-10 w-full rounded-lg border border-[var(--brs-linha)] bg-[var(--brs-preto)] pr-10 pl-9 text-sm text-white placeholder:text-[var(--brs-suave)] focus:border-[var(--brs-brasa)] focus:outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      {valor && (
        <button type="button" onClick={() => aoMudar("")} aria-label="Limpar busca" className="absolute top-1/2 right-1 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--brs-suave)] hover:text-white">
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}

/** Aviso de "nada encontrado" da busca. */
export function NadaEncontrado({ busca }: { busca: string }) {
  return <p className="py-3 text-sm text-[var(--brs-suave)]">Nada encontrado com “{busca.trim()}”.</p>;
}
