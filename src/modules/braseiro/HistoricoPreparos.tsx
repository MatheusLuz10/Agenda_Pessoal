import { useMemo, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Trash2 } from "lucide-react";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { formatarQuantidade, historicoPorDia, precoPorKgOuUn, type PreparoSalvo } from "@/modules/braseiro/custos";
import { campoPequeno, numero, real, useGravar } from "@/modules/braseiro/gerenciarComum";
import { Cartao, Mensagens } from "@/modules/braseiro/gerenciarUi";
import { ComBusca } from "@/modules/deu-sede/components/ui/buscaTabela";

// HISTÓRICO: cada dia de preparo, comparado com o que foi vendido no PDV
// (preparei 40, vendi 35, sobraram 5) e a variação do preço da carne.

interface Resposta {
  sem_acesso?: boolean;
  preparos: PreparoSalvo[];
  vendidos: { dia: string; item_id: string; quantidade: number }[];
  consumo?: { dia: string; insumo_id: string; quantidade: number }[];
}

const dataLonga = (dia: string) => new Date(`${dia}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit" });

export function HistoricoPreparos() {
  const [dias, setDias] = useState(30);
  const { dados, erro: erroDados } = useConsulta<Resposta>("braseiro_preparos", { dias });
  const g = useGravar();
  const historico = useMemo(() => historicoPorDia(dados?.preparos ?? [], dados?.vendidos ?? [], dados?.consumo ?? []), [dados]);

  return (
    <div>
      <Mensagens erro={erroDados || g.erro} aviso={g.aviso} />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--brs-suave)]">Preparado × vendido no PDV, dia a dia. A sobra mostra o custo que ficou parado.</p>
        <label className="flex items-center gap-2 text-sm text-[var(--brs-suave)]">
          Período
          <select value={dias} onChange={(e) => setDias(Number(e.target.value))} className={campoPequeno.replace("w-full", "w-auto")}>
            <option value={7}>7 dias</option>
            <option value={30}>30 dias</option>
            <option value={90}>90 dias</option>
            <option value={365}>12 meses</option>
          </select>
        </label>
      </div>
      {!dados ? (
        <p className="py-8 text-center text-[var(--brs-suave)]">Carregando…</p>
      ) : !historico.length ? (
        <p className="rounded-2xl border border-dashed border-[var(--brs-linha)] p-8 text-center text-sm text-[var(--brs-suave)]">Nenhum preparo salvo nesse período.</p>
      ) : (
        <ComBusca tom="escuro" minimo={1} recuo={false} placeholder="Pesquisar item nos preparos">
        <ul className="flex flex-col gap-4">
          {historico.map((d) => {
            const parado = d.itens.reduce((s, i) => s + i.custoParado, 0) + d.acompanhamentos.reduce((s, a) => s + a.custoParado, 0);
            const totalPrep = d.itens.reduce((s, i) => s + i.preparado, 0);
            const totalVend = d.itens.reduce((s, i) => s + Math.min(i.vendido, i.preparado), 0);
            return (
              <li key={d.dia}>
                <Cartao
                  titulo={<span className="capitalize">{dataLonga(d.dia)}</span>}
                  subtitulo={`${d.preparos.length > 1 ? `${d.preparos.length} preparos · ` : ""}gasto ${real(d.custoTotal)} · se vendesse tudo ${real(d.receitaPrevista)}`}
                  acao={
                    <span className={`rounded-full px-3 py-1 text-xs font-bold ${parado > 0 ? "bg-[var(--brs-vermelho)]/20 text-[var(--brs-vermelho)]" : "bg-emerald-500/15 text-emerald-400"}`}>
                      {parado > 0 ? `${real(parado)} parado` : "sem sobra"}
                    </span>
                  }
                >
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[22rem] text-sm">
                      <thead className="text-xs text-[var(--brs-suave)]">
                        <tr>
                          <th className="pb-1 text-left font-semibold">Item</th>
                          <th className="pb-1 text-right font-semibold">Preparei</th>
                          <th className="pb-1 text-right font-semibold">Vendi</th>
                          <th className="pb-1 text-right font-semibold">Sobra</th>
                          <th className="pb-1 text-right font-semibold">Custo parado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.itens.map((i) => (
                          <tr key={i.item_id} className="border-t border-[var(--brs-linha)] text-white">
                            <td className="py-1.5 pr-2">{i.nome}</td>
                            <td className="py-1.5 text-right tabular-nums">{numero(i.preparado)}</td>
                            <td className="py-1.5 text-right tabular-nums">{numero(i.vendido)}</td>
                            <td className={`py-1.5 text-right font-bold tabular-nums ${i.sobra > 0 ? "text-[var(--brs-vermelho)]" : i.sobra < 0 ? "text-[var(--brs-chama)]" : "text-emerald-400"}`}>
                              {i.sobra < 0 ? `vendeu +${numero(-i.sobra)}` : numero(i.sobra)}
                            </td>
                            <td className="py-1.5 text-right tabular-nums">{i.custoParado > 0 ? real(i.custoParado) : "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {d.acompanhamentos.length > 0 && (
                    <div className="mt-3 overflow-x-auto border-t border-[var(--brs-linha)] pt-2">
                      <table className="w-full min-w-[22rem] text-sm">
                        <thead className="text-xs text-[var(--brs-suave)]">
                          <tr>
                            <th className="pb-1 text-left font-semibold">Acompanhamento</th>
                            <th className="pb-1 text-right font-semibold">Preparei</th>
                            <th className="pb-1 text-right font-semibold">Vendas usaram</th>
                            <th className="pb-1 text-right font-semibold">Sobra</th>
                            <th className="pb-1 text-right font-semibold">Custo parado</th>
                          </tr>
                        </thead>
                        <tbody>
                          {d.acompanhamentos.map((a) => (
                            <tr key={a.insumo_id} className="border-t border-[var(--brs-linha)] text-white">
                              <td className="py-1.5 pr-2">{a.nome}</td>
                              <td className="py-1.5 text-right tabular-nums">{formatarQuantidade(a.preparado, a.unidade)}</td>
                              <td className="py-1.5 text-right tabular-nums">{formatarQuantidade(a.consumido, a.unidade)}</td>
                              <td className={`py-1.5 text-right font-bold tabular-nums ${a.sobra > 0 ? "text-[var(--brs-vermelho)]" : a.sobra < 0 ? "text-[var(--brs-chama)]" : "text-emerald-400"}`}>
                                {a.sobra < 0 ? `faltou ${formatarQuantidade(-a.sobra, a.unidade)}` : formatarQuantidade(a.sobra, a.unidade)}
                              </td>
                              <td className="py-1.5 text-right tabular-nums">{a.custoParado > 0 ? real(a.custoParado) : "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {totalPrep > 0 && (
                    <p className="mt-2 text-xs text-[var(--brs-suave)]">
                      Aproveitamento: {numero((totalVend / totalPrep) * 100, 0)}% do que foi preparado foi vendido.
                    </p>
                  )}
                  {!!d.compras.length && (
                    <div className="mt-3 border-t border-[var(--brs-linha)] pt-2">
                      <p className="mb-1 text-xs font-bold text-[var(--brs-chama)] uppercase">Compras do dia</p>
                      <ul className="flex flex-wrap gap-2">
                        {d.compras.map((c, n) => {
                          const atual = precoPorKgOuUn(c.precoUtil, c.unidade);
                          const antes = c.precoAnterior === null ? null : precoPorKgOuUn(c.precoAnterior, c.unidade);
                          const variacao = antes ? ((atual - antes) / antes) * 100 : null;
                          return (
                            <li key={`${c.insumo_id}-${n}`} className="flex items-center gap-1 rounded-lg bg-[var(--brs-preto)]/60 px-2 py-1 text-xs text-white">
                              {c.nome}: {real(atual)}/{c.unidade === "g" ? "kg útil" : "un"}
                              {variacao !== null && Math.abs(variacao) >= 0.5 && (
                                <span className={`flex items-center font-bold ${variacao > 0 ? "text-[var(--brs-vermelho)]" : "text-emerald-400"}`}>
                                  {variacao > 0 ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
                                  {numero(Math.abs(variacao), 0)}%
                                </span>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                  {d.preparos.some((p) => p.observacoes) && (
                    <p className="mt-2 text-xs text-[var(--brs-suave)]">Obs.: {d.preparos.map((p) => p.observacoes).filter(Boolean).join(" · ")}</p>
                  )}
                  <div className="mt-2 flex flex-wrap justify-end gap-2">
                    {d.preparos.map((p, n) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          if (window.confirm("Apagar este preparo do histórico? (As compras continuam no estoque.)"))
                            void g.gravar(() => executar("braseiro_excluir_preparo", { id: p.id }), "Preparo apagado do histórico.");
                        }}
                        className="flex items-center gap-1 text-xs text-[var(--brs-suave)] hover:text-[var(--brs-vermelho)]"
                      >
                        <Trash2 className="size-3.5" /> Apagar preparo{d.preparos.length > 1 ? ` ${n + 1}` : ""}
                      </button>
                    ))}
                  </div>
                </Cartao>
              </li>
            );
          })}
        </ul>
        </ComBusca>
      )}
    </div>
  );
}
