import { useState } from "react";
import { useConsulta } from "@/modules/deu-sede/data/cliente";
import { FiltroPeriodoBr, Mensagens } from "@/modules/braseiro/gerenciarUi";
import { periodoBraseiro, type PeriodoBr } from "@/modules/braseiro/vendasRelatorio";

// VENDAS BRASEIRO (0077): quantos churrasquinhos foram vendidos — só a
// quantidade. Lê as vendas do PDV da DEU SEDE!: o produto especial
// "Churrasquinho · Sabor · Tipo" e também os lançamentos antigos como
// "Outro" com o nome do espetinho (espetinho, espeto, churrasquinho).

interface Dados {
  de: string;
  ate: string;
  total: number;
  antigos: number;
  por_dia: { dia: string; qtd: number }[];
  por_tipo: { tipo: string; qtd: number }[];
  por_sabor: { sabor: string; qtd: number }[];
  itens: { quando: string; nome: string; qtd: number; antigo: boolean }[];
}

const n = (v: number) => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const dataBR = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const semana = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");

export function VendasBraseiro() {
  const [periodo, setPeriodo] = useState<PeriodoBr>(() => periodoBraseiro("7dias"));
  const { dados, erro } = useConsulta<Dados>("braseiro_vendas_churrasquinho", { de: periodo.de, ate: periodo.ate });
  const maiorDia = Math.max(1, ...(dados?.por_dia ?? []).map((d) => Number(d.qtd)));

  return (
    // grid-cols-1 (minmax(0,1fr)): os atalhos do período rolam dentro da faixa deles em vez de alargar a página no celular
    <section className="mx-auto grid max-w-4xl grid-cols-1 gap-4">
      <div>
        <h2 className="text-xl font-black text-white">Vendas Braseiro</h2>
        <p className="text-sm text-[var(--brs-suave)]">Quantos churrasquinhos foram vendidos no PDV. Só a quantidade.</p>
      </div>
      <FiltroPeriodoBr valor={periodo} aoMudar={setPeriodo} />
      <Mensagens erro={erro ?? null} aviso={null} />
      {!dados ? (
        !erro && <p className="py-8 text-center text-[var(--brs-suave)]">Carregando…</p>
      ) : (
        <>
          <div className="rounded-2xl border border-[var(--brs-brasa)]/60 bg-[var(--brs-brasa)]/10 p-5 text-center">
            <p className="text-sm text-[var(--brs-suave)]">Churrasquinhos vendidos</p>
            <p className="text-5xl font-black text-[var(--brs-chama)] tabular-nums">{n(dados.total)}</p>
            <p className="text-xs text-[var(--brs-suave)]">
              {dataBR(dados.de)} a {dataBR(dados.ate)}
              {Number(dados.antigos) > 0 && ` · ${n(dados.antigos)} lançados do jeito antigo (como "Outro")`}
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Bloco titulo="Por tipo" linhas={dados.por_tipo.map((x) => [x.tipo, x.qtd])} />
            <Bloco titulo="Por sabor" linhas={dados.por_sabor.map((x) => [x.sabor, x.qtd])} />
          </div>

          <section className="rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4">
            <h3 className="mb-2 font-bold text-white">Por dia</h3>
            {!dados.por_dia.length ? (
              <p className="text-sm text-[var(--brs-suave)]">Nenhum churrasquinho vendido no período.</p>
            ) : (
              <ul className="grid gap-1.5">
                {dados.por_dia.map((d) => (
                  <li key={d.dia} className="grid grid-cols-[6.5rem_minmax(0,1fr)_3rem] items-center gap-2 text-sm">
                    <span className="text-[var(--brs-suave)]">
                      {dataBR(d.dia).slice(0, 5)} <span className="text-xs">{semana(d.dia)}</span>
                    </span>
                    <span className="h-3 overflow-hidden rounded-full bg-[var(--brs-preto)]">
                      <span className="block h-full rounded-full bg-[var(--brs-brasa)]" style={{ width: `${(Number(d.qtd) / maiorDia) * 100}%` }} />
                    </span>
                    <strong className="text-right text-white tabular-nums">{n(d.qtd)}</strong>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {dados.itens.length > 0 && (
            <details className="rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4">
              <summary className="cursor-pointer font-bold text-white">Cada venda ({dados.itens.length})</summary>
              <ul className="mt-2 divide-y divide-[var(--brs-linha)] text-sm">
                {dados.itens.map((x, k) => (
                  <li key={k} className="flex justify-between gap-2 py-1.5">
                    <span className="text-white">
                      {x.nome}
                      <span className="block text-xs text-[var(--brs-suave)]">
                        {new Date(x.quando).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                        {x.antigo && " · lançado como Outro"}
                      </span>
                    </span>
                    <strong className="text-[var(--brs-chama)] tabular-nums">{n(x.qtd)}</strong>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}

function Bloco({ titulo, linhas }: { titulo: string; linhas: [string, number][] }) {
  return (
    <section className="rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4">
      <h3 className="mb-2 font-bold text-white">{titulo}</h3>
      {!linhas.length ? (
        <p className="text-sm text-[var(--brs-suave)]">—</p>
      ) : (
        <ul className="divide-y divide-[var(--brs-linha)] text-sm">
          {linhas.map(([nome, qtd]) => (
            <li key={nome} className="flex justify-between gap-2 py-1.5">
              <span className="text-white">{nome}</span>
              <strong className="text-[var(--brs-chama)] tabular-nums">{n(qtd)}</strong>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
