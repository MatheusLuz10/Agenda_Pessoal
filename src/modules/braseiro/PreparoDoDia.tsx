import { useMemo, useState } from "react";
import { AlertTriangle, Check, Minus, Plus, Save } from "lucide-react";
import { executar } from "@/modules/deu-sede/data/cliente";
import { lerDecimal } from "@/modules/deu-sede/domain/formatos";
import { DesenhoProduto } from "@/modules/braseiro/ilustracoes";
import type { ItemCardapio } from "@/modules/braseiro/cardapio";
import { CATEGORIAS_PREPARO, custoDoInsumo, formatarQuantidade, margemDoPreco, planejarPreparo, precoPorKgOuUn, type CompraDia } from "@/modules/braseiro/custos";
import { botao, campoPequeno, numero, real, useDadosCustos, useGravar } from "@/modules/braseiro/gerenciarComum";
import { Cartao, Mensagens } from "@/modules/braseiro/gerenciarUi";
import { ComBusca } from "@/modules/deu-sede/components/ui/buscaTabela";

// PREPARO DO DIA: quantos espetinhos e acompanhamentos vou preparar, quanto
// paguei na carne (com a perda), quanto custa cada um e quanto vou gastar e lucrar.

interface CompraCampos {
  quantidade: string;
  valor: string;
  perda: string;
}

export function PreparoDoDia({ itens, aoIrParaReceitas }: { itens: ItemCardapio[]; aoIrParaReceitas: () => void }) {
  const { insumos, receitas, formatos, config, carregando, erro: erroDados } = useDadosCustos();
  const { gravar, erro, aviso, enviando } = useGravar();
  const [quantidades, setQuantidades] = useState<Record<string, string>>({});
  const [compras, setCompras] = useState<Record<string, CompraCampos>>({});
  const [acomp, setAcomp] = useState<Record<string, string>>({});
  const [observacoes, setObservacoes] = useState("");
  const [chave, setChave] = useState(() => crypto.randomUUID());

  const doPreparo = useMemo(() => itens.filter((i) => CATEGORIAS_PREPARO.includes(i.categoria)), [itens]);
  const qtdNum = useMemo(() => Object.fromEntries(Object.entries(quantidades).map(([k, v]) => [k, Math.max(Number(v) || 0, 0)])), [quantidades]);
  const comprasNum = useMemo(() => {
    const r: Record<string, CompraDia> = {};
    for (const [id, c] of Object.entries(compras)) {
      const ins = insumos.find((i) => i.id === id);
      if (!ins) continue;
      const q = lerDecimal(c.quantidade) ?? 0;
      const v = lerDecimal(c.valor) ?? 0;
      const perda = c.perda === "" ? ins.perda_pct : (lerDecimal(c.perda) ?? 0);
      if (q > 0 || v > 0) r[id] = { quantidade: ins.unidade === "g" ? q * 1000 : q, valor_total: v, perda_pct: perda };
    }
    return r;
  }, [compras, insumos]);
  // acompanhamentos que se preparam (em kg): o que os formatos e os extras levam, menos o que já entra no espeto
  const insumosAcomp = useMemo(() => {
    const doEspeto = new Set(receitas.filter((r) => itens.find((i) => i.id === r.item_id)?.categoria === "espetinhos").map((r) => r.insumo_id));
    const usados = new Set([
      ...formatos.flatMap((f) => f.receita.map((r) => r.insumo_id)),
      ...receitas.filter((r) => itens.find((i) => i.id === r.item_id)?.categoria === "acompanhamentos").map((r) => r.insumo_id),
    ]);
    return insumos.filter((i) => i.unidade === "g" && i.tipo === "ingrediente" && usados.has(i.id) && !doEspeto.has(i.id));
  }, [insumos, receitas, formatos, itens]);
  const acompNum = useMemo(() => Object.fromEntries(Object.entries(acomp).map(([k, v]) => [k, Math.max((lerDecimal(v) ?? 0) * 1000, 0)])), [acomp]);
  const plano = useMemo(
    () => planejarPreparo(itens, qtdNum, receitas, insumos, config, comprasNum, acompNum),
    [itens, qtdNum, receitas, insumos, config, comprasNum, acompNum],
  );

  const mudarQtd = (id: string, v: number | string) => setQuantidades((q) => ({ ...q, [id]: String(typeof v === "number" ? Math.max(v, 0) : v.replace(/\D/g, "")) }));
  const mudarCompra = (id: string, campo: keyof CompraCampos, v: string) =>
    setCompras((c) => ({ ...c, [id]: { ...(c[id] ?? { quantidade: "", valor: "", perda: "" }), [campo]: v } }));

  async function salvar() {
    const comprasInvalidas = Object.entries(comprasNum).find(([, c]) => !(c.quantidade > 0) || !(c.valor_total > 0));
    if (comprasInvalidas) {
      const ins = insumos.find((i) => i.id === comprasInvalidas[0]);
      alert(`Na compra de ${ins?.nome ?? "insumo"}, preencha quanto veio e quanto pagou.`);
      return;
    }
    const ok = await gravar(
      () =>
        executar("braseiro_salvar_preparo", {
          chave_idempotencia: chave,
          itens: plano.linhas.map((l) => ({ item_id: l.item.id, quantidade: l.quantidade, custo_unitario: Math.round(l.custo.total * 10000) / 10000 })),
          compras: Object.entries(comprasNum).map(([insumo_id, c]) => ({ insumo_id, quantidade: c.quantidade, valor_total: c.valor_total, perda_pct: c.perda_pct })),
          insumos: plano.acompanhamentos.map((a) => ({ insumo_id: a.insumo.id, quantidade: a.quantidade, custo_unitario: a.custoUnitario ?? 0 })),
          custo_total: Math.round(plano.custoTotal * 100) / 100,
          extra_por_espeto: config.extra_por_espeto,
          carvao: Math.round(plano.carvao * 100) / 100,
          observacoes: observacoes.trim(),
        }),
      "Preparo salvo no histórico. As compras entraram no estoque.",
    );
    if (ok) {
      setQuantidades({});
      setCompras({});
      setAcomp({});
      setObservacoes("");
      setChave(crypto.randomUUID());
    }
  }

  if (erroDados) return <Mensagens erro={erroDados} aviso={null} />;
  if (carregando) return <p className="py-8 text-center text-[var(--brs-suave)]">Carregando…</p>;

  return (
    <div>
      <Mensagens erro={erro} aviso={aviso} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex min-w-0 flex-col gap-4">
          {/* 1. quanto vou preparar */}
          <Cartao titulo="1. Quantos espetos vou preparar" subtitulo="O custo do espeto (carne, palito, tempero e carvão) aparece na hora. O carvão do dia é dividido entre os espetos.">
            {CATEGORIAS_PREPARO.map((cat) => {
              const lista = doPreparo.filter((i) => i.categoria === cat);
              if (!lista.length) return null;
              return (
                <div key={cat} className="mb-3 last:mb-0">
                  <p className="mb-2 text-xs font-bold tracking-wide text-[var(--brs-chama)] uppercase">{cat === "espetinhos" ? "Espetinhos" : "Acompanhamentos"}</p>
                  <ul className="divide-y divide-[var(--brs-linha)]">
                    {lista.map((item) => {
                      const linha = plano.linhas.find((l) => l.item.id === item.id);
                      const qtd = quantidades[item.id] ?? "";
                      return (
                        <li key={item.id} className="flex items-center gap-2 py-2 sm:gap-3">
                          <DesenhoProduto desenho={item.desenho} className="hidden h-9 w-12 shrink-0 sm:block" />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm leading-tight font-semibold text-white">{item.nome}</p>
                            <p className="text-xs text-[var(--brs-suave)]">
                              {linha ? (
                                <>
                                  custo {real(linha.custo.total)} · simples {real(Number(item.preco_simples ?? item.preco))}
                                  {linha.custo.semReceita && <span className="text-[var(--brs-chama)]"> · sem receita</span>}
                                </>
                              ) : (
                                <>simples {real(Number(item.preco_simples ?? item.preco))}</>
                              )}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button type="button" aria-label={`Menos ${item.nome}`} onClick={() => mudarQtd(item.id, (Number(qtd) || 0) - 5)} className="flex size-9 items-center justify-center rounded-lg border border-[var(--brs-linha)] text-white">
                              <Minus className="size-4" />
                            </button>
                            <input aria-label={`Quantidade de ${item.nome}`} inputMode="numeric" value={qtd} placeholder="0" onChange={(e) => mudarQtd(item.id, e.target.value)} className={`${campoPequeno.replace("w-full", "w-14")} text-center`} />
                            <button type="button" aria-label={`Mais ${item.nome}`} onClick={() => mudarQtd(item.id, (Number(qtd) || 0) + 5)} className="flex size-9 items-center justify-center rounded-lg border border-[var(--brs-linha)] text-white">
                              <Plus className="size-4" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
            {!doPreparo.length && <p className="text-sm text-[var(--brs-suave)]">Cadastre espetinhos e acompanhamentos no Cardápio.</p>}
          </Cartao>

          {/* acompanhamentos em kg */}
          <Cartao titulo="2. Acompanhamentos que vou preparar" subtitulo="Em kg: farofa, vinagrete, molho, arroz, mandioca, maionese... No histórico, compara com o que as vendas usaram.">
            {!insumosAcomp.length ? (
              <p className="text-sm text-[var(--brs-suave)]">Nenhum acompanhamento nas receitas dos formatos.</p>
            ) : (
              <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {insumosAcomp.map((i) => {
                  const c = custoDoInsumo(i, comprasNum[i.id]);
                  const kg = lerDecimal(acomp[i.id]) ?? 0;
                  return (
                    <li key={i.id} className="flex items-center gap-2 rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-preto)]/60 px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm leading-tight font-semibold text-white">{i.nome}</p>
                        <p className="text-xs text-[var(--brs-suave)]">
                          {c === null ? "sem preço" : `${real(c * 1000)}/kg`}
                          {kg > 0 && c !== null && <> · {real(c * kg * 1000)}</>}
                        </p>
                      </div>
                      <input
                        aria-label={`Quilos de ${i.nome}`}
                        inputMode="decimal"
                        placeholder="kg"
                        value={acomp[i.id] ?? ""}
                        onChange={(e) => setAcomp((a) => ({ ...a, [i.id]: e.target.value }))}
                        className={`${campoPequeno.replace("w-full", "w-16")} text-center`}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </Cartao>

          {/* 3. compras */}
          <Cartao
            titulo="3. Compras de hoje"
            subtitulo="Coloque o que comprou hoje (quanto veio e quanto pagou). A perda é o que vai fora ao limpar. Sem compra, vale o último preço pago."
          >
            {!plano.necessidades.length ? (
              <p className="text-sm text-[var(--brs-suave)]">
                {plano.linhas.length ? (
                  <>
                    Os itens escolhidos ainda não têm receita.{" "}
                    <button type="button" onClick={aoIrParaReceitas} className="font-semibold text-[var(--brs-chama)] underline">
                      Montar as receitas
                    </button>
                  </>
                ) : (
                  "Escolha as quantidades acima para ver quanto precisa de cada carne e ingrediente."
                )}
              </p>
            ) : (
              <ul className="flex flex-col gap-3">
                {plano.necessidades.map((nec) => {
                  const ins = nec.insumo;
                  const c = compras[ins.id] ?? { quantidade: "", valor: "", perda: "" };
                  const kg = ins.unidade === "g";
                  return (
                    <li key={ins.id} className="rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-preto)]/60 p-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="font-semibold text-white">{ins.nome}</p>
                        <p className="text-xs text-[var(--brs-suave)]">
                          precisa <strong className="text-white">{formatarQuantidade(nec.precisa, ins.unidade)}</strong> · no estoque {formatarQuantidade(Math.max(ins.saldo, 0), ins.unidade)}
                        </p>
                      </div>
                      <div className="mt-2 grid grid-cols-3 gap-2">
                        <label className="text-xs text-[var(--brs-suave)]">
                          Comprei ({kg ? "kg" : "un"})
                          <input inputMode="decimal" placeholder="0" value={c.quantidade} onChange={(e) => mudarCompra(ins.id, "quantidade", e.target.value)} className={`${campoPequeno} mt-1`} />
                        </label>
                        <label className="text-xs text-[var(--brs-suave)]">
                          Paguei (R$)
                          <input inputMode="decimal" placeholder="0,00" value={c.valor} onChange={(e) => mudarCompra(ins.id, "valor", e.target.value)} className={`${campoPequeno} mt-1`} />
                        </label>
                        <label className="text-xs text-[var(--brs-suave)]">
                          Perda (%)
                          <input inputMode="decimal" placeholder={numero(ins.perda_pct)} value={c.perda} onChange={(e) => mudarCompra(ins.id, "perda", e.target.value)} className={`${campoPequeno} mt-1`} />
                        </label>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-[var(--brs-suave)]">
                          {nec.custoUnitario === null ? (
                            <span className="text-[var(--brs-chama)]">Sem preço: coloque a compra</span>
                          ) : (
                            <>
                              {real(precoPorKgOuUn(nec.custoUnitario, ins.unidade))}/{kg ? "kg útil" : "un"}
                              {!comprasNum[ins.id] && " (último preço)"}
                            </>
                          )}
                        </span>
                        {nec.falta > 0 ? (
                          <span className="flex items-center gap-1 font-bold text-[var(--brs-vermelho)]">
                            <AlertTriangle className="size-3.5" /> falta {formatarQuantidade(nec.falta, ins.unidade)}
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 font-bold text-emerald-400">
                            <Check className="size-3.5" /> dá (sobra {formatarQuantidade(nec.disponivel - nec.precisa, ins.unidade)})
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Cartao>
        </div>

        {/* 3. resultado */}
        <div className="lg:sticky lg:top-32 lg:self-start">
          <Cartao titulo="Resultado do preparo">
            <dl className="flex flex-col gap-1.5 text-sm">
              <Linha rotulo={`Espetos (carne, palito)`} valor={real(plano.custoInsumos)} />
              <Linha rotulo={`Tempero e outros (${real(config.extra_por_espeto)}/espeto)`} valor={real(plano.custoExtras)} />
              <Linha rotulo={`Acompanhamentos`} valor={real(plano.custoAcompanhamentos)} />
              <Linha rotulo={`Carvão do dia`} valor={real(plano.carvao)} />
              <div className="my-1 border-t border-[var(--brs-linha)]" />
              <Linha rotulo="Vou gastar" valor={real(plano.custoTotal)} forte />
              <Linha rotulo="Se vender tudo como simples" valor={real(plano.receita)} />
              <Linha rotulo="Lucro previsto" valor={real(plano.lucro)} forte destaque={plano.lucro >= 0 ? "chama" : "vermelho"} />
              {plano.receita > 0 && <p className="text-right text-xs text-[var(--brs-suave)]">margem de {numero(margemDoPreco(plano.receita, plano.custoTotal), 0)}%</p>}
            </dl>

            {!!plano.linhas.length && (
              <ComBusca tom="escuro" recuo={false} className="mt-4" placeholder="Pesquisar item do preparo">
              <table className="w-full text-xs">
                <thead className="text-[var(--brs-suave)]">
                  <tr>
                    <th className="pb-1 text-left font-semibold">Item</th>
                    <th className="pb-1 text-right font-semibold">Qtd</th>
                    <th className="pb-1 text-right font-semibold">Custo un.</th>
                    <th className="pb-1 text-right font-semibold">Lucro un.</th>
                  </tr>
                </thead>
                <tbody>
                  {plano.linhas.map((l) => (
                    <tr key={l.item.id} className="border-t border-[var(--brs-linha)] text-white">
                      <td className="py-1.5 pr-1">{l.item.nome}</td>
                      <td className="py-1.5 text-right tabular-nums">{l.quantidade}</td>
                      <td className="py-1.5 text-right tabular-nums">{real(l.custo.total)}</td>
                      <td className={`py-1.5 text-right tabular-nums ${l.item.preco - l.custo.total < 0 ? "text-[var(--brs-vermelho)]" : "text-[var(--brs-chama)]"}`}>{real(l.item.preco - l.custo.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </ComBusca>
            )}

            {(plano.semReceita.length > 0 || plano.semPreco.length > 0) && (
              <div className="mt-3 rounded-xl border border-[var(--brs-chama)]/40 bg-[var(--brs-chama)]/10 p-3 text-xs text-[var(--brs-chama)]">
                {plano.semReceita.length > 0 && <p>Sem receita (custo só com palito e carvão): {plano.semReceita.join(", ")}.</p>}
                {plano.semPreco.length > 0 && <p>Sem preço de compra: {plano.semPreco.join(", ")}.</p>}
                <button type="button" onClick={aoIrParaReceitas} className="mt-1 font-bold underline">
                  Ajustar receitas
                </button>
              </div>
            )}

            <label className="mt-4 block text-xs text-[var(--brs-suave)]">
              Observação (opcional)
              <input value={observacoes} maxLength={300} onChange={(e) => setObservacoes(e.target.value)} placeholder="Ex.: sábado com jogo" className={`${campoPequeno} mt-1`} />
            </label>
            <button type="button" onClick={() => void salvar()} disabled={(!plano.linhas.length && !plano.acompanhamentos.length) || enviando} className={`${botao} mt-3 w-full`}>
              <Save className="size-4" /> {enviando ? "Salvando…" : "Salvar preparo"}
            </button>
            <p className="mt-2 text-center text-xs text-[var(--brs-suave)]">Fica no histórico para comparar com as vendas do dia.</p>
          </Cartao>
        </div>
      </div>
    </div>
  );
}

function Linha({ rotulo, valor, forte, destaque }: { rotulo: string; valor: string; forte?: boolean; destaque?: "chama" | "vermelho" }) {
  const cor = destaque === "chama" ? "text-[var(--brs-chama)]" : destaque === "vermelho" ? "text-[var(--brs-vermelho)]" : "text-white";
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className={forte ? "font-bold text-white" : "text-[var(--brs-suave)]"}>{rotulo}</dt>
      <dd className={`tabular-nums ${forte ? "text-lg font-black" : "font-semibold"} ${cor}`}>{valor}</dd>
    </div>
  );
}
