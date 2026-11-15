import type { ReactNode } from "react";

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
