import { useMemo, useState } from "react";
import { Ban, FileSpreadsheet, FileText, Search } from "lucide-react";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { registrarAtividade } from "@/modules/deu-sede/data/atividades";
import { dataHoraBR } from "@/modules/deu-sede/domain/formatos";
import { campoPequeno, botaoContorno, real, numero, useGravar } from "@/modules/braseiro/gerenciarComum";
import { FiltroPeriodoBr, Indicador, JanelaBr, Mensagens } from "@/modules/braseiro/gerenciarUi";
import {
  FORMAS_BR,
  descreverItens,
  descreverPeriodo,
  exportarListaVendas,
  filtrarVendas,
  grupoForma,
  numeroComanda,
  periodoBraseiro,
  resumirVendas,
  rotuloForma,
  type FiltroVendas,
  type ListaVendasBr,
  type PeriodoBr,
  type VendaBr,
} from "@/modules/braseiro/vendasRelatorio";

// VENDAS do Braseiro (Gerenciar, senha do ADM): as comandas do período, com
// busca e filtros; tocar numa comanda mostra tudo dela e deixa trocar a forma
// de pagamento ou cancelar (com motivo). Migração 0034.

export function BraseiroVendas() {
  const [periodo, setPeriodo] = useState<PeriodoBr>(() => periodoBraseiro("hoje"));
  const [filtro, setFiltro] = useState<FiltroVendas>({ busca: "", status: "todas", forma: "" });
  const [abertaId, setAbertaId] = useState<string | null>(null);
  const [exportando, setExportando] = useState<"pdf" | "excel" | null>(null);
  const [erroExportar, setErroExportar] = useState<string | null>(null);
  const consulta = useConsulta<ListaVendasBr>("braseiro_listar_vendas", { de: periodo.de, ate: periodo.ate });
  const vendas = useMemo(() => consulta.dados?.itens ?? [], [consulta.dados]);
  const filtradas = useMemo(() => filtrarVendas(vendas, filtro), [vendas, filtro]);
  const resumo = resumirVendas(vendas);
  const aberta = vendas.find((v) => v.id === abertaId) ?? null;
  const umDia = periodo.de === periodo.ate;
  const filtrando = filtro.busca.trim() !== "" || filtro.status !== "todas" || filtro.forma !== "";

  async function exportar(tipo: "pdf" | "excel") {
    setExportando(tipo);
    setErroExportar(null);
    try {
      const { exportarPdf, exportarExcel } = await import("@/modules/deu-sede/exportar");
      const descricao = [
        filtro.busca.trim() && `Busca: ${filtro.busca.trim()}`,
        filtro.status !== "todas" && (filtro.status === "concluida" ? "Só concluídas" : "Só canceladas"),
        filtro.forma && `Pagamento: ${FORMAS_BR.find((f) => f.valor === filtro.forma)?.rotulo}`,
      ].filter(Boolean) as string[];
      const rel = exportarListaVendas(filtradas, periodo, descricao);
      await (tipo === "pdf" ? exportarPdf(rel) : exportarExcel(rel));
    } catch (e) {
      setErroExportar(`Não foi possível exportar: ${(e as Error).message}`);
    } finally {
      setExportando(null);
    }
  }

  return (
    <section className="mx-auto max-w-6xl">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-white">Vendas</h2>
          <p className="text-sm text-[var(--brs-suave)]">Comandas do período. Toque numa comanda para ver tudo, trocar o pagamento ou cancelar.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className={botaoContorno} disabled={!consulta.dados || exportando !== null || filtradas.length === 0} onClick={() => void exportar("pdf")}>
            <FileText className="size-4" /> {exportando === "pdf" ? "Gerando…" : "PDF"}
          </button>
          <button type="button" className={botaoContorno} disabled={!consulta.dados || exportando !== null || filtradas.length === 0} onClick={() => void exportar("excel")}>
            <FileSpreadsheet className="size-4" /> {exportando === "excel" ? "Gerando…" : "Excel"}
          </button>
        </div>
      </div>

      <div className="mb-4">
        <FiltroPeriodoBr valor={periodo} aoMudar={setPeriodo} />
      </div>

      <Mensagens erro={consulta.erro ?? erroExportar} aviso={null} />
      {consulta.dados?.sem_acesso && <p className="mb-3 rounded-xl border border-[var(--brs-linha)] p-3 text-sm text-[var(--brs-suave)]">As vendas do Braseiro só aparecem para administrador ou comprador da DEU SEDE!.</p>}

      {!consulta.dados && !consulta.erro && <p className="py-8 text-center text-[var(--brs-suave)]">Carregando as vendas…</p>}

      {consulta.dados && !consulta.dados.sem_acesso && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Indicador titulo="Vendido" valor={real(resumo.total)} detalhe={descreverPeriodo(periodo)} destaque />
            <Indicador titulo="Comandas" valor={String(resumo.comandas)} detalhe="concluídas" />
            <Indicador titulo="Ticket médio" valor={real(resumo.ticket_medio)} />
            <Indicador titulo="Canceladas" valor={String(resumo.canceladas)} detalhe={resumo.canceladas ? `${real(resumo.total_cancelado)} fora do total` : undefined} />
          </div>

          <section className="rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)]">
            <div className="grid gap-2 border-b border-[var(--brs-linha)] p-3 sm:grid-cols-[minmax(0,1fr)_11rem_11rem]">
              <label className="relative block">
                <span className="sr-only">Pesquisar</span>
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-[var(--brs-suave)]" />
                <input
                  className={`${campoPequeno} pl-8`}
                  placeholder="Nº da comanda, item, vendedor ou motivo"
                  value={filtro.busca}
                  onChange={(e) => setFiltro({ ...filtro, busca: e.target.value })}
                />
              </label>
              <select aria-label="Situação" className={campoPequeno} value={filtro.status} onChange={(e) => setFiltro({ ...filtro, status: e.target.value as FiltroVendas["status"] })}>
                <option value="todas">Todas</option>
                <option value="concluida">Concluídas</option>
                <option value="cancelada">Canceladas</option>
              </select>
              <select aria-label="Forma de pagamento" className={campoPequeno} value={filtro.forma} onChange={(e) => setFiltro({ ...filtro, forma: e.target.value as FiltroVendas["forma"] })}>
                <option value="">Todas as formas</option>
                {FORMAS_BR.map((f) => (
                  <option key={f.valor} value={f.valor}>
                    {f.rotulo}
                  </option>
                ))}
              </select>
            </div>
            {vendas.length === 0 ? (
              <p className="p-4 text-sm text-[var(--brs-suave)]">Nenhuma venda no período.</p>
            ) : filtradas.length === 0 ? (
              <p className="p-4 text-sm text-[var(--brs-suave)]">Nenhuma comanda com esses filtros.</p>
            ) : (
              <>
                {filtrando && (
                  <p className="border-b border-[var(--brs-linha)] px-4 py-2 text-xs text-[var(--brs-suave)]">
                    {filtradas.length} de {vendas.length} comandas
                  </p>
                )}
                <ul className="divide-y divide-[var(--brs-linha)]" aria-label="Comandas">
                  {filtradas.map((v) => (
                    <li key={v.id}>
                      <button type="button" onClick={() => setAbertaId(v.id)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-white/5 focus-visible:bg-white/5 focus-visible:outline-none">
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <strong className="text-white">Comanda {numeroComanda(v.numero)}</strong>
                            <span className="text-xs text-[var(--brs-suave)]">{umDia ? horaDe(v.criada_em) : dataHoraBR(v.criada_em)}</span>
                            <Etiqueta>{rotuloForma(v.forma_pagamento)}</Etiqueta>
                            {v.status === "cancelada" && <Etiqueta perigo>Cancelada</Etiqueta>}
                            {v.alteracoes.length > 0 && <Etiqueta>Pagamento trocado</Etiqueta>}
                          </span>
                          <span className="mt-1 line-clamp-2 block text-sm break-words text-[var(--brs-suave)] [overflow-wrap:anywhere]">
                            {descreverItens(v) || "Só bebidas"}
                            {v.bebidas && ` · bebidas ${real(v.bebidas.total)} (DEU SEDE!)`}
                          </span>
                        </span>
                        <strong className={`shrink-0 tabular-nums ${v.status === "cancelada" ? "text-[var(--brs-suave)] line-through" : "text-[var(--brs-chama)]"}`}>{real(v.total)}</strong>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </>
      )}

      {aberta && <DetalheVenda venda={aberta} aoFechar={() => setAbertaId(null)} />}
    </section>
  );
}

const horaDe = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

function Etiqueta({ children, perigo }: { children: string; perigo?: boolean }) {
  return (
    <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${perigo ? "bg-[var(--brs-vermelho)]/20 text-[var(--brs-vermelho)]" : "bg-[var(--brs-carvao-2)] text-[var(--brs-suave)]"}`}>{children}</span>
  );
}

function DetalheVenda({ venda, aoFechar }: { venda: VendaBr; aoFechar: () => void }) {
  const { gravar, erro, aviso, enviando } = useGravar();
  const [cancelando, setCancelando] = useState(false);
  const [motivo, setMotivo] = useState("");
  // cancelada agora: mostra na hora, sem esperar a lista recarregar
  const [canceladaAqui, setCanceladaAqui] = useState<{ motivo: string; em: string } | null>(null);
  const concluida = venda.status === "concluida" && !canceladaAqui;
  const lucro = Number(venda.total) - Number(venda.custo);
  const atual = grupoForma(venda.forma_pagamento);

  async function trocarPagamento(forma: (typeof FORMAS_BR)[number]) {
    if (forma.valor === atual) return;
    await gravar(async () => {
      await executar("braseiro_alterar_pagamento", { id: venda.id, forma_pagamento: forma.grava });
      registrarAtividade("braseiro", "alterou_pagamento", `Comanda ${numeroComanda(venda.numero)} do Braseiro: pagamento de ${rotuloForma(venda.forma_pagamento)} para ${forma.rotulo}`, {
        venda_id: venda.id,
        de: venda.forma_pagamento,
        para: forma.grava,
      });
    }, `Pagamento trocado para ${forma.rotulo}.`);
  }

  async function cancelar() {
    const m = motivo.trim();
    if (m.length < 5) return;
    const ok = await gravar(async () => {
      await executar("braseiro_cancelar_venda", { id: venda.id, motivo: m });
      registrarAtividade("braseiro", "cancelou_venda", `Cancelou a comanda ${numeroComanda(venda.numero)} do Braseiro: ${m}`, { venda_id: venda.id, total: Number(venda.total) });
    }, "Comanda cancelada. Os insumos voltaram ao estoque.");
    if (ok) {
      setCancelando(false);
      setCanceladaAqui({ motivo: m, em: new Date().toISOString() });
    }
  }

  return (
    <JanelaBr titulo={`Comanda ${numeroComanda(venda.numero)}`} aoFechar={aoFechar}>
      <Mensagens erro={erro} aviso={aviso} />
      <dl className="mb-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <Dado rotulo="Data e hora" valor={dataHoraBR(venda.criada_em)} />
        <Dado rotulo="Pagamento" valor={rotuloForma(venda.forma_pagamento)} />
        <Dado rotulo="Vendedor" valor={venda.vendedor || "—"} />
        <Dado rotulo="Situação" valor={concluida ? "Concluída" : "Cancelada"} perigo={!concluida} />
      </dl>

      {!concluida && (
        <p className="mb-4 rounded-xl border border-[var(--brs-vermelho)]/50 bg-[var(--brs-vermelho)]/10 p-3 text-sm text-white">
          Cancelada em {dataHoraBR(venda.cancelada_em ?? canceladaAqui?.em)}. Motivo: {venda.motivo_cancelamento ?? canceladaAqui?.motivo}
        </p>
      )}

      <h3 className="mb-1 text-sm font-bold text-white">Itens</h3>
      {venda.itens.length === 0 ? (
        <p className="mb-3 text-sm text-[var(--brs-suave)]">Nenhum item do churrasquinho (só bebidas).</p>
      ) : (
        <ul className="mb-3 divide-y divide-[var(--brs-linha)] rounded-xl border border-[var(--brs-linha)] px-3">
          {venda.itens.map((i) => (
            <li key={i.id} className="py-2 text-sm">
              <div className="flex justify-between gap-3">
                <span className="min-w-0 text-white">
                  {numero(Number(i.quantidade))}× {i.nome}
                </span>
                <span className="shrink-0 text-white tabular-nums">{real(Number(i.subtotal))}</span>
              </div>
              {i.combo.length > 0 && (
                <ul className="mt-1 pl-4 text-xs text-[var(--brs-suave)]">
                  {i.combo.map((c, k) => (
                    <li key={`${c.nome}-${k}`}>
                      ↳ {numero(Number(c.quantidade))}× {c.nome.replace(/ \(combo\)$/, "")}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}

      <dl className="mb-4 grid gap-1 text-sm">
        <Linha rotulo="Total do Braseiro" valor={real(Number(venda.total))} forte />
        <Linha rotulo="Custo dos itens (receitas)" valor={real(Number(venda.custo))} />
        <Linha rotulo="Lucro bruto" valor={real(lucro)} />
      </dl>

      {venda.bebidas && (
        <div className="mb-4 rounded-xl border border-[var(--brs-linha)] p-3">
          <p className="mb-1 text-sm font-bold text-white">
            Bebidas vendidas junto · {venda.bebidas.numero_formatado} na DEU SEDE!{venda.bebidas.status === "cancelada" && " (cancelada)"}
          </p>
          <ul className="text-sm text-[var(--brs-suave)]">
            {venda.bebidas.itens.map((b, k) => (
              <li key={`${b.nome}-${k}`} className="flex justify-between gap-3">
                <span>
                  {numero(Number(b.quantidade))}× {b.nome}
                </span>
                <span className="tabular-nums">{real(Number(b.subtotal))}</span>
              </li>
            ))}
          </ul>
          <p className="mt-1 flex justify-between text-sm text-white">
            <span>Total das bebidas</span>
            <strong className="tabular-nums">{real(Number(venda.bebidas.total))}</strong>
          </p>
          <p className="mt-1 text-xs text-[var(--brs-suave)]">O valor das bebidas vai para o caixa da DEU SEDE!, não entra no total do Braseiro.</p>
        </div>
      )}

      {venda.alteracoes.length > 0 && (
        <div className="mb-4">
          <h3 className="mb-1 text-sm font-bold text-white">Trocas de pagamento</h3>
          <ul className="text-xs text-[var(--brs-suave)]">
            {venda.alteracoes.map((a, k) => (
              <li key={k}>
                {dataHoraBR(a.em)}: {rotuloForma(a.de)} → {rotuloForma(a.para)}
                {a.por && ` (${a.por})`}
              </li>
            ))}
          </ul>
        </div>
      )}

      {concluida && (
        <div className="grid gap-4 border-t border-[var(--brs-linha)] pt-4">
          <div>
            <p className="mb-2 text-sm font-bold text-white">Trocar a forma de pagamento</p>
            <div role="group" aria-label="Forma de pagamento" className="grid grid-cols-4 gap-2">
              {FORMAS_BR.map((f) => (
                <button
                  key={f.valor}
                  type="button"
                  aria-pressed={atual === f.valor}
                  disabled={enviando}
                  onClick={() => void trocarPagamento(f)}
                  className={`h-11 rounded-xl text-sm font-bold disabled:opacity-50 ${atual === f.valor ? "bg-[var(--brs-vermelho)] text-white" : "border border-[var(--brs-linha)] text-[var(--brs-suave)] hover:text-white"}`}
                >
                  {f.rotulo}
                </button>
              ))}
            </div>
            {venda.bebidas && <p className="mt-1 text-xs text-[var(--brs-suave)]">As bebidas desta comanda mudam junto na DEU SEDE!.</p>}
          </div>

          {!cancelando ? (
            <button type="button" onClick={() => setCancelando(true)} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-[var(--brs-vermelho)] text-sm font-bold text-[var(--brs-vermelho)] hover:bg-[var(--brs-vermelho)]/10">
              <Ban className="size-4" /> Cancelar comanda
            </button>
          ) : (
            <form
              className="grid gap-2 rounded-xl border border-[var(--brs-vermelho)]/60 p-3"
              onSubmit={(e) => {
                e.preventDefault();
                void cancelar();
              }}
            >
              <label className="text-sm font-bold text-white" htmlFor="motivo-cancelamento">
                Motivo do cancelamento
              </label>
              <textarea
                id="motivo-cancelamento"
                autoFocus
                rows={2}
                maxLength={200}
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                placeholder="Ex.: cliente desistiu, lançado errado"
                className="w-full rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-preto)] px-3 py-2 text-sm text-white placeholder:text-[var(--brs-suave)] focus:border-[var(--brs-vermelho)] focus:outline-none"
              />
              <p className="text-xs text-[var(--brs-suave)]">
                A comanda sai dos totais e os insumos voltam ao estoque do Braseiro.{venda.bebidas && " As bebidas também são canceladas na DEU SEDE! e voltam ao estoque."}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className={botaoContorno} onClick={() => setCancelando(false)}>
                  Voltar
                </button>
                <button type="submit" disabled={enviando || motivo.trim().length < 5} className="h-10 rounded-xl bg-[var(--brs-vermelho)] text-sm font-bold text-white disabled:opacity-50">
                  {enviando ? "Cancelando…" : "Confirmar cancelamento"}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </JanelaBr>
  );
}

function Dado({ rotulo, valor, perigo }: { rotulo: string; valor: string; perigo?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-[var(--brs-suave)]">{rotulo}</dt>
      <dd className={`font-semibold break-words ${perigo ? "text-[var(--brs-vermelho)]" : "text-white"}`}>{valor}</dd>
    </div>
  );
}

function Linha({ rotulo, valor, forte }: { rotulo: string; valor: string; forte?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className={forte ? "font-bold text-white" : "text-[var(--brs-suave)]"}>{rotulo}</dt>
      <dd className={`tabular-nums ${forte ? "font-black text-[var(--brs-chama)]" : "text-white"}`}>{valor}</dd>
    </div>
  );
}
