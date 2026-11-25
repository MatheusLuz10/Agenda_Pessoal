import { useState, type ReactNode } from "react";
import { FileSpreadsheet, FileText } from "lucide-react";
import { useConsulta } from "@/modules/deu-sede/data/cliente";
import { botaoContorno, numero, real } from "@/modules/braseiro/gerenciarComum";
import { Cartao, FiltroPeriodoBr, Indicador, Mensagens } from "@/modules/braseiro/gerenciarUi";
import { BarraParte, GraficoColunas } from "@/modules/braseiro/GraficoColunas";
import {
  DIAS_SEMANA,
  ROTULO_CATEGORIA,
  ROTULO_GASTO,
  agruparFormas,
  colunasPorDia,
  colunasPorHora,
  descreverPeriodo,
  exportarRelatorio,
  periodoBraseiro,
  type PeriodoBr,
  type RelatorioBr,
} from "@/modules/braseiro/vendasRelatorio";
import { ComBusca } from "@/modules/deu-sede/components/ui/buscaTabela";

// RELATÓRIO do Braseiro (Gerenciar, senha do ADM): resultado do período,
// vendas por dia e por horário, formas de pagamento, dias da semana, itens,
// formatos, categorias, bebidas (que vão para a DEU SEDE!) e gastos.
// Sai em PDF e Excel. Migração 0034.

const eixoReal = (v: number) =>
  v >= 10000 ? `R$ ${new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 }).format(v)}` : `R$ ${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(v)}`;

export function BraseiroRelatorio() {
  const [periodo, setPeriodo] = useState<PeriodoBr>(() => periodoBraseiro("mes"));
  const [todosItens, setTodosItens] = useState(false);
  const [exportando, setExportando] = useState<"pdf" | "excel" | null>(null);
  const [erroExportar, setErroExportar] = useState<string | null>(null);
  const consulta = useConsulta<RelatorioBr>("braseiro_relatorio", { de: periodo.de, ate: periodo.ate });
  const rel = consulta.dados && !consulta.dados.sem_acesso ? consulta.dados : null;

  async function exportar(tipo: "pdf" | "excel") {
    if (!rel) return;
    setExportando(tipo);
    setErroExportar(null);
    try {
      const { exportarPdf, exportarExcel } = await import("@/modules/deu-sede/exportar");
      await (tipo === "pdf" ? exportarPdf(exportarRelatorio(rel)) : exportarExcel(exportarRelatorio(rel)));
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
          <h2 className="text-xl font-black text-white">Relatório</h2>
          <p className="text-sm text-[var(--brs-suave)]">Tudo o que o Braseiro vendeu, gastou e lucrou no período.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className={botaoContorno} disabled={!rel || exportando !== null} onClick={() => void exportar("pdf")}>
            <FileText className="size-4" /> {exportando === "pdf" ? "Gerando…" : "PDF"}
          </button>
          <button type="button" className={botaoContorno} disabled={!rel || exportando !== null} onClick={() => void exportar("excel")}>
            <FileSpreadsheet className="size-4" /> {exportando === "excel" ? "Gerando…" : "Excel"}
          </button>
        </div>
      </div>
      <div className="mb-4">
        <FiltroPeriodoBr valor={periodo} aoMudar={setPeriodo} />
      </div>

      <Mensagens erro={consulta.erro ?? erroExportar} aviso={null} />
      {consulta.dados?.sem_acesso && <p className="mb-3 rounded-xl border border-[var(--brs-linha)] p-3 text-sm text-[var(--brs-suave)]">O relatório do Braseiro só aparece para administrador ou comprador da DEU SEDE!.</p>}
      {!consulta.dados && !consulta.erro && <p className="py-8 text-center text-[var(--brs-suave)]">Montando o relatório…</p>}
      {rel && <Conteudo rel={rel} todosItens={todosItens} aoVerTodos={() => setTodosItens((v) => !v)} />}
    </section>
  );
}

function Conteudo({ rel, todosItens, aoVerTodos }: { rel: RelatorioBr; todosItens: boolean; aoVerTodos: () => void }) {
  const s = rel.resumo;
  const total = Number(s.total);
  const margem = total > 0 ? (Number(s.lucro_bruto) / total) * 100 : 0;
  const dias = colunasPorDia(rel.por_dia);
  const horas = colunasPorHora(rel.por_hora);
  const formas = agruparFormas(rel.por_forma);
  const itens = todosItens ? rel.por_item : rel.por_item.slice(0, 12);
  const pct = (v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

  if (Number(s.comandas) === 0 && Number(s.canceladas) === 0 && Number(s.gastos) === 0 && Number(s.bebidas_total) === 0) {
    return <p className="rounded-xl border border-[var(--brs-linha)] p-4 text-sm text-[var(--brs-suave)]">Nada registrado em {descreverPeriodo(rel)}.</p>;
  }

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Indicador titulo="Vendido" valor={real(total)} detalhe={descreverPeriodo(rel)} destaque />
        <Indicador titulo="Comandas" valor={String(s.comandas)} detalhe={`ticket médio ${real(Number(s.ticket_medio))}`} />
        <Indicador titulo="Espetos vendidos" valor={numero(Number(s.espetos), 0)} detalhe="com os dos combos" />
        <Indicador titulo="Lucro estimado" valor={real(Number(s.lucro))} destaque alerta={Number(s.lucro) < 0} detalhe="depois de custos e gastos" />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Cartao titulo={dias.porMes ? "Vendas por mês" : "Vendas por dia"} subtitulo="Só o churrasquinho (sem as bebidas)">
          <GraficoColunas colunas={dias.colunas} formatar={real} formatarEixo={eixoReal} rotuloValor="Vendido" />
        </Cartao>
        <Cartao titulo="Resultado" subtitulo="Bebidas não entram: o valor delas vai para a DEU SEDE!">
          <dl className="grid gap-1.5 text-sm">
            <Conta rotulo="Vendido" valor={total} />
            <Conta rotulo="Custo dos itens (receitas)" valor={Number(s.custo)} menos />
            <Conta rotulo={`Lucro bruto (${pct(margem)})`} valor={Number(s.lucro_bruto)} subtotal />
            <Conta rotulo="Gastos operacionais" valor={Number(s.gastos)} menos />
            <Conta rotulo="Desperdício" valor={Number(s.desperdicio)} menos />
            <Conta rotulo="Consumo próprio" valor={Number(s.consumo_proprio)} menos />
            <Conta rotulo="Lucro estimado" valor={Number(s.lucro)} subtotal forte />
          </dl>
          <div className="mt-3 grid gap-1 border-t border-[var(--brs-linha)] pt-3 text-xs text-[var(--brs-suave)]">
            <p className="flex justify-between gap-2">
              <span>Compras de insumos no período</span>
              <span className="text-white tabular-nums">{real(Number(s.compras))}</span>
            </p>
            <p className="flex justify-between gap-2">
              <span>Canceladas (fora dos totais)</span>
              <span className="text-white tabular-nums">
                {s.canceladas} · {real(Number(s.total_cancelado))}
              </span>
            </p>
          </div>
        </Cartao>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Cartao titulo="Movimento por horário" subtitulo="Quanto saiu em cada hora do dia">
          <GraficoColunas colunas={horas} formatar={real} formatarEixo={eixoReal} rotuloValor="Vendido" />
        </Cartao>
        <Cartao titulo="Formas de pagamento">
          {formas.length === 0 ? (
            <Vazio />
          ) : (
            <Tabela cabecalho={["Forma", "Comandas", "Vendido", "Parte"]}>
              {formas.map((f) => (
                <tr key={f.forma}>
                  <td className="py-2 text-white">{f.rotulo}</td>
                  <td className="py-2 text-right text-white tabular-nums">{f.comandas}</td>
                  <td className="py-2 text-right text-white tabular-nums">{real(f.total)}</td>
                  <td className="w-28 py-2 pl-3"><BarraParte parte={f.total} total={total} rotulo={`${f.rotulo}: parte do total`} /></td>
                </tr>
              ))}
            </Tabela>
          )}
        </Cartao>
      </div>

      <Cartao
        titulo="Itens vendidos"
        subtitulo="“Nos combos” são os que saíram dentro de um combo (o valor fica no combo)"
        acao={
          rel.por_item.length > 12 && (
            <button type="button" onClick={aoVerTodos} className="text-xs font-semibold text-[var(--brs-chama)] hover:underline">
              {todosItens ? "Ver os 12 primeiros" : `Ver todos (${rel.por_item.length})`}
            </button>
          )
        }
      >
        {rel.por_item.length === 0 ? (
          <Vazio />
        ) : (
          <Tabela cabecalho={["Item", "Vendidos", "Nos combos", "Vendido", "Parte"]} primeiraLarga>
            {itens.map((i, k) => (
              <tr key={`${i.nome}-${k}`}>
                <td className="py-2">
                  <span className="block text-white">{i.nome}</span>
                  <span className="text-xs text-[var(--brs-suave)]">{ROTULO_CATEGORIA[i.categoria] ?? i.categoria}</span>
                </td>
                <td className="py-2 text-right text-white tabular-nums">{numero(Number(i.quantidade), 0)}</td>
                <td className="py-2 text-right text-[var(--brs-suave)] tabular-nums">{Number(i.em_combos) ? numero(Number(i.em_combos), 0) : "—"}</td>
                <td className="py-2 text-right text-white tabular-nums">{real(Number(i.receita))}</td>
                <td className="hidden w-28 py-2 pl-3 sm:table-cell"><BarraParte parte={Number(i.receita)} total={total} rotulo={`${i.nome}: parte do total`} /></td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>

      <div className="grid gap-4 lg:grid-cols-2">
        <Cartao titulo="Formatos" subtitulo="Como os espetos saíram">
          {rel.por_formato.length === 0 ? (
            <Vazio />
          ) : (
            <Tabela cabecalho={["Formato", "Vendidos", "Nos combos", "Vendido"]}>
              {rel.por_formato.map((f) => (
                <tr key={f.formato}>
                  <td className="py-2 text-white">{f.nome}</td>
                  <td className="py-2 text-right text-white tabular-nums">{numero(Number(f.quantidade), 0)}</td>
                  <td className="py-2 text-right text-[var(--brs-suave)] tabular-nums">{Number(f.em_combos) ? numero(Number(f.em_combos), 0) : "—"}</td>
                  <td className="py-2 text-right text-white tabular-nums">{real(Number(f.receita))}</td>
                </tr>
              ))}
            </Tabela>
          )}
        </Cartao>
        <Cartao titulo="Dias da semana" subtitulo="Média por dia que teve venda">
          {rel.por_dia_semana.length === 0 ? (
            <Vazio />
          ) : (
            <Tabela cabecalho={["Dia", "Comandas", "Vendido", "Média/dia"]}>
              {rel.por_dia_semana.map((d) => (
                <tr key={d.dia_semana}>
                  <td className="py-2 text-white">{DIAS_SEMANA[d.dia_semana]}</td>
                  <td className="py-2 text-right text-white tabular-nums">{d.comandas}</td>
                  <td className="py-2 text-right text-white tabular-nums">{real(Number(d.total))}</td>
                  <td className="py-2 text-right text-[var(--brs-chama)] tabular-nums">{real(Number(d.dias) ? Number(d.total) / Number(d.dias) : 0)}</td>
                </tr>
              ))}
            </Tabela>
          )}
        </Cartao>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Cartao titulo="Categorias">
          {rel.por_categoria.length === 0 ? (
            <Vazio />
          ) : (
            <Tabela cabecalho={["Categoria", "Vendidos", "Vendido"]}>
              {rel.por_categoria.map((c) => (
                <tr key={c.categoria}>
                  <td className="py-2 text-white">{ROTULO_CATEGORIA[c.categoria] ?? c.categoria}</td>
                  <td className="py-2 text-right text-white tabular-nums">{numero(Number(c.quantidade), 0)}</td>
                  <td className="py-2 text-right text-white tabular-nums">{real(Number(c.receita))}</td>
                </tr>
              ))}
            </Tabela>
          )}
        </Cartao>
        <Cartao titulo="Bebidas no churrasquinho" subtitulo={`Vão para a DEU SEDE! · ${real(Number(s.bebidas_total))}`}>
          {rel.bebidas.length === 0 ? (
            <Vazio texto="Nenhuma bebida vendida no churrasquinho." />
          ) : (
            <Tabela cabecalho={["Bebida", "Un.", "Vendido"]}>
              {rel.bebidas.map((b) => (
                <tr key={b.nome}>
                  <td className="py-2 text-white">{b.nome}</td>
                  <td className="py-2 text-right text-white tabular-nums">{numero(Number(b.unidades), 0)}</td>
                  <td className="py-2 text-right text-white tabular-nums">{real(Number(b.total))}</td>
                </tr>
              ))}
            </Tabela>
          )}
        </Cartao>
        <Cartao titulo="Gastos operacionais" subtitulo={real(Number(s.gastos))}>
          {rel.gastos.length === 0 ? (
            <Vazio texto="Nenhum gasto lançado." />
          ) : (
            <Tabela cabecalho={["Categoria", "Lanç.", "Valor"]}>
              {rel.gastos.map((g) => (
                <tr key={g.categoria}>
                  <td className="py-2 text-white">{ROTULO_GASTO[g.categoria] ?? g.categoria}</td>
                  <td className="py-2 text-right text-white tabular-nums">{g.quantidade}</td>
                  <td className="py-2 text-right text-white tabular-nums">{real(Number(g.total))}</td>
                </tr>
              ))}
            </Tabela>
          )}
        </Cartao>
      </div>
    </div>
  );
}

/** Linha da conta do resultado; "menos" = valor que é descontado (sempre com −). */
function Conta({ rotulo, valor, subtotal, forte, menos }: { rotulo: string; valor: number; subtotal?: boolean; forte?: boolean; menos?: boolean }) {
  const negativo = !menos && valor < -0.004;
  return (
    <div className={`flex justify-between gap-3 ${subtotal ? "border-t border-[var(--brs-linha)] pt-1.5" : ""}`}>
      <dt className={subtotal ? "font-bold text-white" : "text-[var(--brs-suave)]"}>{rotulo}</dt>
      <dd className={`tabular-nums ${forte ? (negativo ? "font-black text-[var(--brs-vermelho)]" : "font-black text-[var(--brs-chama)]") : subtotal ? "font-bold text-white" : "text-white"}`}>
        {menos || negativo ? `− ${real(Math.abs(valor))}` : real(Math.abs(valor) < 0.005 ? 0 : valor)}
      </dd>
    </div>
  );
}

function Tabela({ cabecalho, children, primeiraLarga }: { cabecalho: string[]; children: ReactNode; primeiraLarga?: boolean }) {
  return (
    <ComBusca tom="escuro" minimo={1} recuo={false}>
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="text-xs text-[var(--brs-suave)]">
          {cabecalho.map((c, i) => (
            <th
              key={c}
              className={`pb-1 font-semibold ${i === 0 ? (primeiraLarga ? "w-full" : "") : c === "Parte" ? `pl-3 ${cabecalho.length > 4 ? "hidden sm:table-cell" : ""}` : "pl-3 text-right whitespace-nowrap"}`}
            >
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-[var(--brs-linha)] [&_td+td]:pl-3">{children}</tbody>
    </table>
    </ComBusca>
  );
}

function Vazio({ texto = "Sem vendas no período." }: { texto?: string }) {
  return <p className="text-sm text-[var(--brs-suave)]">{texto}</p>;
}
