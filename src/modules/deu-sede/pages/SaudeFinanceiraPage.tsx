import { useMemo, useState, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Copy, Printer } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { useConsulta } from "@/modules/deu-sede/data/cliente";
import { moeda } from "@/modules/deu-sede/domain/formatos";
import { DIAS_SEMANA, gerarRelatorio, lerSaude, resumo, ROTULO_FORMA, rotuloDia, rotuloMes, type DadosSaude } from "@/modules/deu-sede/domain/saudeFinanceira";
import { cn } from "@/lib/utils";

// SAÚDE FINANCEIRA (0093): só gráficos e o relatório. Tudo vem de uma
// leitura (deusede.saude_financeira); nada é gravado aqui.

const COR1 = "var(--serie-1)";
const COR2 = "var(--serie-2)";
const EIXO = { fontSize: 12, fill: "var(--color-texto-suave, #5c665f)" };
const reais = (v: number) => (Math.abs(v) >= 1000 ? `R$ ${(v / 1000).toFixed(1).replace(".", ",")} mil` : `R$ ${Math.round(v)}`);

export function SaudeFinanceiraPage() {
  const [dias, setDias] = useState(30);
  const { dados, erro } = useConsulta<DadosSaude>("saude_financeira", { dias });
  const d = useMemo(() => (dados ? lerSaude(dados) : null), [dados]);
  return (
    <>
      <PageHeader title="Saúde financeira" description="Gráficos do dinheiro da DEU SEDE! e um relatório pronto." />
      <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label="Período">
        <span className="text-sm text-texto-suave">Período dos gráficos de dia, produtos e horários:</span>
        {[7, 30, 90].map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={dias === n}
            onClick={() => setDias(n)}
            className={cn("h-9 rounded-full px-4 text-sm font-semibold", dias === n ? "bg-verde text-creme" : "border border-linha bg-superficie text-verde")}
          >
            {n} dias
          </button>
        ))}
      </div>
      {erro ? <Aviso tom="erro">{erro}</Aviso> : !d ? <Carregando /> : <Painel d={d} />}
    </>
  );
}

function Painel({ d }: { d: DadosSaude }) {
  const r = resumo(d);
  const relatorio = gerarRelatorio(d);
  const porDia = d.por_dia.map((x) => ({ ...x, rotulo: rotuloDia(x.dia) }));
  const porMes = d.por_mes.map((x) => ({ ...x, rotulo: rotuloMes(x.mes) }));
  const caixa = d.caixa_mes.map((x) => ({ ...x, rotulo: rotuloMes(x.mes) }));
  const contas = d.contas_mes.map((x) => ({ ...x, rotulo: rotuloMes(x.mes) }));
  const pagamentos = d.pagamentos.map((x) => ({ ...x, rotulo: ROTULO_FORMA[x.forma] ?? x.forma }));
  const horas = d.por_hora.map((x) => ({ ...x, rotulo: `${x.hora}h` }));
  const semana = d.por_dia_semana.map((x) => ({ rotulo: DIAS_SEMANA[x.dia].slice(0, 3), media: x.faturamento / Math.max(1, x.dias) }));

  return (
    <div className="grid gap-4">
      {/* números principais do mês */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Numero titulo="Vendas no mês" valor={moeda(r.faturamento)} variacao={r.varFaturamento} />
        <Numero titulo="Lucro bruto no mês" valor={moeda(r.lucro)} variacao={r.varLucro} />
        <Numero titulo="Margem" valor={`${r.margem.toFixed(1).replace(".", ",")}%`} extra={d.faturamento_sem_custo > 0 ? "real é menor: há vendas sem custo" : undefined} />
        <Numero titulo="Ticket médio" valor={moeda(r.ticket)} extra={`${r.vendas} vendas`} />
      </div>

      {/* relatório */}
      <Card className="grid gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-verde">Relatório financeiro</h2>
          <div className="flex gap-2 print:hidden">
            <BotaoCopiar texto={relatorio} />
            <Button variant="contorno" size="sm" onClick={() => window.print()}>
              <Printer className="size-4" /> Imprimir / PDF
            </Button>
          </div>
        </div>
        <pre className="font-sans text-sm leading-relaxed whitespace-pre-wrap text-verde">{relatorio.replace(/\*/g, "")}</pre>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Grafico titulo={`Vendas por dia (últimos ${d.dias} dias)`} tabela={porDia.map((x) => [x.rotulo, moeda(x.faturamento)])}>
          <BarChart data={porDia} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--color-linha)" />
            <XAxis dataKey="rotulo" tick={EIXO} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={16} />
            <YAxis tick={EIXO} tickLine={false} axisLine={false} tickFormatter={reais} width={70} />
            <Tooltip formatter={(v) => [moeda(Number(v)), "Vendas"]} cursor={{ fill: "var(--color-offwhite)" }} />
            <Bar dataKey="faturamento" fill={COR1} radius={[4, 4, 0, 0]} maxBarSize={28} />
          </BarChart>
        </Grafico>

        <Grafico titulo="Lucro bruto por mês" subtitulo="Vendas menos o custo da mercadoria vendida." tabela={porMes.map((x) => [x.rotulo, moeda(x.lucro)])}>
          <BarChart data={porMes} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--color-linha)" />
            <XAxis dataKey="rotulo" tick={EIXO} tickLine={false} axisLine={false} />
            <YAxis tick={EIXO} tickLine={false} axisLine={false} tickFormatter={reais} width={70} />
            <Tooltip formatter={(v) => [moeda(Number(v)), "Lucro bruto"]} cursor={{ fill: "var(--color-offwhite)" }} />
            <Bar dataKey="lucro" fill={COR1} radius={[4, 4, 0, 0]} maxBarSize={40} />
          </BarChart>
        </Grafico>

        <Grafico titulo="Caixa: entrou x saiu, por mês" subtitulo="Saídas incluem compra de mercadoria (vira estoque)." tabela={caixa.map((x) => [x.rotulo, `entrou ${moeda(x.entradas)} · saiu ${moeda(x.saidas)}`])}>
          <BarChart data={caixa} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>
            <CartesianGrid vertical={false} stroke="var(--color-linha)" />
            <XAxis dataKey="rotulo" tick={EIXO} tickLine={false} axisLine={false} />
            <YAxis tick={EIXO} tickLine={false} axisLine={false} tickFormatter={reais} width={70} />
            <Tooltip formatter={(v, nome) => [moeda(Number(v)), nome === "entradas" ? "Entrou" : "Saiu"]} cursor={{ fill: "var(--color-offwhite)" }} />
            <Legend formatter={(v) => (v === "entradas" ? "Entrou" : "Saiu")} wrapperStyle={{ fontSize: 13 }} />
            <Bar dataKey="entradas" fill={COR1} radius={[4, 4, 0, 0]} maxBarSize={32} />
            <Bar dataKey="saidas" fill={COR2} radius={[4, 4, 0, 0]} maxBarSize={32} />
          </BarChart>
        </Grafico>

        <GraficoLista titulo="Para onde foi o dinheiro este mês" itens={d.saidas_mes.map((x) => ({ rotulo: x.tipo, valor: x.valor }))} vazio="Nenhuma saída de caixa este mês." />

        <GraficoLista titulo="Produtos que mais dão lucro" subtitulo={`Últimos ${d.dias} dias. * sem custo cadastrado.`} itens={d.produtos.map((x) => ({ rotulo: `${x.nome}${x.sem_custo ? " *" : ""}`, valor: x.lucro }))} vazio="Sem vendas no período." />

        <GraficoLista titulo="Formas de pagamento" subtitulo={`Últimos ${d.dias} dias.`} itens={pagamentos.map((x) => ({ rotulo: x.rotulo, valor: x.valor }))} vazio="Sem vendas no período." />

        <Grafico titulo="Horário das vendas" subtitulo={`Últimos ${d.dias} dias.`} tabela={horas.map((x) => [x.rotulo, moeda(x.faturamento)])}>
          <BarChart data={horas} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--color-linha)" />
            <XAxis dataKey="rotulo" tick={EIXO} tickLine={false} axisLine={false} />
            <YAxis tick={EIXO} tickLine={false} axisLine={false} tickFormatter={reais} width={70} />
            <Tooltip formatter={(v) => [moeda(Number(v)), "Vendas"]} cursor={{ fill: "var(--color-offwhite)" }} />
            <Bar dataKey="faturamento" fill={COR1} radius={[4, 4, 0, 0]} maxBarSize={28} />
          </BarChart>
        </Grafico>

        <Grafico titulo="Média de vendas por dia da semana" subtitulo={`Últimos ${d.dias} dias.`} tabela={semana.map((x) => [x.rotulo, moeda(x.media)])}>
          <BarChart data={semana} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--color-linha)" />
            <XAxis dataKey="rotulo" tick={EIXO} tickLine={false} axisLine={false} />
            <YAxis tick={EIXO} tickLine={false} axisLine={false} tickFormatter={reais} width={70} />
            <Tooltip formatter={(v) => [moeda(Number(v)), "Média por dia"]} cursor={{ fill: "var(--color-offwhite)" }} />
            <Bar dataKey="media" fill={COR1} radius={[4, 4, 0, 0]} maxBarSize={36} />
          </BarChart>
        </Grafico>

        <Grafico
          titulo="Contas a pagar por mês"
          subtitulo={d.contas_vencidas > 0 ? `Atenção: ${moeda(d.contas_vencidas)} já vencido.` : "Parcelas em aberto, pelo mês do vencimento."}
          tabela={contas.map((x) => [x.rotulo, moeda(x.valor)])}
        >
          <BarChart data={contas} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--color-linha)" />
            <XAxis dataKey="rotulo" tick={EIXO} tickLine={false} axisLine={false} />
            <YAxis tick={EIXO} tickLine={false} axisLine={false} tickFormatter={reais} width={70} />
            <Tooltip formatter={(v) => [moeda(Number(v)), "A pagar"]} cursor={{ fill: "var(--color-offwhite)" }} />
            <Bar dataKey="valor" fill={COR1} radius={[4, 4, 0, 0]} maxBarSize={40} />
          </BarChart>
        </Grafico>

        <GraficoLista
          titulo="Estoque parado (20 dias ou mais)"
          subtitulo={`${moeda(d.estoque.parado_valor)} parados de ${moeda(d.estoque.valor)} em estoque (preço de custo).`}
          itens={d.estoque.parados.map((x) => ({ rotulo: x.nome, valor: x.valor }))}
          vazio="Nada parado. Ótimo!"
        />
      </div>
    </div>
  );
}

function Numero({ titulo, valor, variacao, extra }: { titulo: string; valor: string; variacao?: number | null; extra?: string }) {
  return (
    <Card className="grid gap-1 p-4">
      <p className="text-sm text-texto-suave">{titulo}</p>
      <p className="text-2xl font-black text-verde tabular-nums">{valor}</p>
      {variacao !== undefined && variacao !== null && (
        <p className="text-xs font-semibold text-texto-suave">
          {variacao >= 0 ? "▲" : "▼"} {Math.abs(variacao).toFixed(1).replace(".", ",")}% que o mês passado (mesmo período)
        </p>
      )}
      {extra && <p className="text-xs text-texto-suave">{extra}</p>}
    </Card>
  );
}

function Grafico({ titulo, subtitulo, tabela, children }: { titulo: string; subtitulo?: string; tabela: string[][]; children: ReactNode }) {
  return (
    <Card className="grid gap-2 p-4">
      <div>
        <h2 className="font-bold text-verde">{titulo}</h2>
        {subtitulo && <p className="text-xs text-texto-suave">{subtitulo}</p>}
      </div>
      {tabela.length === 0 ? (
        <p className="py-8 text-center text-sm text-texto-suave">Ainda sem dados.</p>
      ) : (
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            {children as React.ReactElement}
          </ResponsiveContainer>
        </div>
      )}
      <Numeros linhas={tabela} />
    </Card>
  );
}

/** Barras deitadas feitas à mão (nomes longos cabem e o valor fica ao lado). */
function GraficoLista({ titulo, subtitulo, itens, vazio }: { titulo: string; subtitulo?: string; itens: { rotulo: string; valor: number }[]; vazio: string }) {
  const max = Math.max(1, ...itens.map((x) => Math.abs(x.valor)));
  return (
    <Card className="grid content-start gap-2 p-4">
      <div>
        <h2 className="font-bold text-verde">{titulo}</h2>
        {subtitulo && <p className="text-xs text-texto-suave">{subtitulo}</p>}
      </div>
      {itens.length === 0 ? (
        <p className="py-8 text-center text-sm text-texto-suave">{vazio}</p>
      ) : (
        <ul className="grid gap-2">
          {itens.map((x) => (
            <li key={x.rotulo} className="grid gap-1" title={`${x.rotulo}: ${moeda(x.valor)}`}>
              <div className="flex justify-between gap-3 text-sm">
                <span className="truncate text-verde">{x.rotulo}</span>
                <span className="shrink-0 font-semibold text-verde tabular-nums">{moeda(x.valor)}</span>
              </div>
              <div className="h-2.5 rounded-full bg-offwhite">
                <div className="h-full rounded-full" style={{ width: `${Math.max(2, (Math.abs(x.valor) / max) * 100)}%`, background: COR1 }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Numeros({ linhas }: { linhas: string[][] }) {
  if (!linhas.length) return null;
  return (
    <details className="text-sm print:hidden">
      <summary className="cursor-pointer text-xs font-medium text-marrom">Ver os números</summary>
      <table className="mt-2 w-full">
        <tbody>
          {linhas.map(([a, b]) => (
            <tr key={a} className="border-t border-linha">
              <td className="py-1 text-texto-suave">{a}</td>
              <td className="py-1 text-right text-verde tabular-nums">{b}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function BotaoCopiar({ texto }: { texto: string }) {
  const [ok, setOk] = useState(false);
  return (
    <Button
      variant="contorno"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(texto);
          setOk(true);
          setTimeout(() => setOk(false), 2000);
        } catch {
          /* sem área de transferência */
        }
      }}
    >
      <Copy className="size-4" /> {ok ? "Copiado!" : "Copiar relatório"}
    </Button>
  );
}
