import { useState } from "react";
import { passoDoEixo, topoDoEixo } from "@/modules/braseiro/vendasRelatorio";
import { ComBusca } from "@/modules/deu-sede/components/ui/buscaTabela";

// Gráfico de colunas do BRASEIRO (uma série só): colunas finas que crescem da
// base, cantos de 4px em cima, 2px de folga entre elas, linhas de grade bem
// discretas, o maior valor escrito em cima da coluna e o resto no toque/passar
// o mouse. Logo abaixo, "Ver os números" mostra a mesma coisa em tabela.

export interface Coluna {
  chave: string;
  /** nome completo (dica e tabela): "Sábado, 15/11" */
  rotulo: string;
  /** texto curto no eixo: "15/11" */
  eixo: string;
  valor: number;
  /** linha extra na dica: "8 comandas" */
  detalhe?: string;
}

const COR = "var(--brs-grafico, #e8451a)";

export function GraficoColunas({
  colunas,
  formatar,
  formatarEixo,
  rotuloValor,
}: {
  colunas: Coluna[];
  formatar: (v: number) => string;
  formatarEixo: (v: number) => string;
  /** cabeçalho da coluna de valores na tabela: "Vendido" */
  rotuloValor: string;
}) {
  const [ativa, setAtiva] = useState<number | null>(null);
  const n = colunas.length;
  const max = Math.max(0, ...colunas.map((c) => c.valor));
  const topo = topoDoEixo(max);
  const iMax = max > 0 ? colunas.findIndex((c) => c.valor === max) : -1;
  const passo = passoDoEixo(n);
  const lado = (i: number) => (i < n * 0.2 ? "esquerda" : i > n * 0.8 ? "direita" : "meio");

  if (n === 0) return <p className="text-sm text-[var(--brs-suave)]">Sem vendas no período.</p>;

  return (
    <div>
      <div className="relative h-48 pl-14">
        {/* área das colunas (com folga em cima para o valor do maior) */}
        <div className="absolute inset-x-0 top-6 bottom-0">
          {[0, topo / 2, topo].map((t) => (
            <div key={t} className="absolute right-0 left-14 border-t border-[var(--brs-linha)]" style={{ bottom: `${(t / topo) * 100}%` }}>
              <span className="absolute right-full -translate-y-1/2 pr-2 text-[10px] whitespace-nowrap text-[var(--brs-suave)] tabular-nums">{formatarEixo(t)}</span>
            </div>
          ))}
          <div className="absolute inset-y-0 right-0 left-14 flex items-end" onMouseLeave={() => setAtiva(null)}>
            {colunas.map((c, i) => {
              const altura = (c.valor / topo) * 100;
              return (
                <button
                  key={c.chave}
                  type="button"
                  aria-label={`${c.rotulo}: ${formatar(c.valor)}${c.detalhe ? `, ${c.detalhe}` : ""}`}
                  onMouseEnter={() => setAtiva(i)}
                  onFocus={() => setAtiva(i)}
                  onBlur={() => setAtiva(null)}
                  className={`relative flex h-full min-w-0 flex-1 items-end justify-center px-px outline-none ${ativa === i ? "bg-white/5" : ""} focus-visible:ring-2 focus-visible:ring-[var(--brs-chama)]`}
                >
                  {i === iMax && (
                    <span className="pointer-events-none absolute left-1/2 -translate-x-1/2 text-[10px] font-semibold whitespace-nowrap text-[var(--brs-texto)]" style={{ bottom: `calc(${altura}% + 4px)` }}>
                      {formatarEixo(c.valor)}
                    </span>
                  )}
                  <span
                    className="block w-full max-w-6 rounded-t transition-opacity"
                    style={{ height: `${altura}%`, minHeight: c.valor > 0 ? 2 : 0, background: COR, opacity: ativa === null || ativa === i ? 1 : 0.55 }}
                  />
                </button>
              );
            })}
          </div>
        </div>
        {ativa !== null && colunas[ativa] && (
          <div
            role="status"
            className="pointer-events-none absolute top-0 z-10 rounded-lg border border-[var(--brs-linha)] bg-[var(--brs-preto)] px-3 py-2 text-xs shadow-lg"
            style={{
              left: `calc(3.5rem + (100% - 3.5rem) * ${(ativa + 0.5) / n})`,
              transform: lado(ativa) === "esquerda" ? "translateX(-12px)" : lado(ativa) === "direita" ? "translateX(calc(-100% + 12px))" : "translateX(-50%)",
            }}
          >
            <p className="font-semibold whitespace-nowrap text-white">{colunas[ativa].rotulo}</p>
            <p className="whitespace-nowrap text-[var(--brs-texto)] tabular-nums">{formatar(colunas[ativa].valor)}</p>
            {colunas[ativa].detalhe && <p className="whitespace-nowrap text-[var(--brs-suave)]">{colunas[ativa].detalhe}</p>}
          </div>
        )}
      </div>
      {/* nomes do eixo */}
      <div className="flex pl-14" aria-hidden="true">
        {colunas.map((c, i) => (
          <div key={c.chave} className="relative h-5 min-w-0 flex-1">
            {i % passo === 0 && (
              <span
                className={`absolute top-1 text-[10px] whitespace-nowrap text-[var(--brs-suave)] ${
                  i === 0 && n > 1 ? "left-0" : i === n - 1 && n > 1 ? "right-0" : "left-1/2 -translate-x-1/2"
                }`}
              >
                {c.eixo}
              </span>
            )}
          </div>
        ))}
      </div>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-xs font-semibold text-[var(--brs-suave)] hover:text-white">Ver os números</summary>
        <ComBusca tom="escuro" minimo={1} recuo={false} className="mt-2">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="text-xs text-[var(--brs-suave)]">
              <th className="py-1 font-semibold">Quando</th>
              <th className="py-1 text-right font-semibold">{rotuloValor}</th>
              <th className="py-1 text-right font-semibold">Detalhe</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--brs-linha)]">
            {colunas.map((c) => (
              <tr key={c.chave}>
                <td className="py-1 text-white">{c.rotulo}</td>
                <td className="py-1 text-right text-white tabular-nums">{formatar(c.valor)}</td>
                <td className="py-1 text-right text-[var(--brs-suave)] tabular-nums">{c.detalhe ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </ComBusca>
      </details>
    </div>
  );
}

/** Barra fina de participação (parte do total) ao lado de uma linha de tabela. */
export function BarraParte({ parte, total, rotulo }: { parte: number; total: number; rotulo: string }) {
  const pct = total > 0 ? Math.max(0, Math.min(100, (parte / total) * 100)) : 0;
  return (
    <span className="flex items-center gap-2" title={rotulo}>
      <span className="block h-2 w-16 shrink-0" aria-hidden="true">
        <span className="block h-2 rounded-r" style={{ width: `${pct}%`, minWidth: parte > 0 ? 2 : 0, background: COR }} />
      </span>
      <span className="w-11 shrink-0 text-right text-xs text-[var(--brs-suave)] tabular-nums">{pct.toLocaleString("pt-BR", { maximumFractionDigits: pct < 10 ? 1 : 0 })}%</span>
    </span>
  );
}
