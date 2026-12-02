import { useState } from "react";
import { Ban, Plus, Receipt } from "lucide-react";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { hojeISO, lerDecimal, moeda } from "@/modules/deu-sede/domain/formatos";
import { useSenha } from "@/modules/deu-sede/senha";
import { FiltroPeriodoBr, Mensagens } from "@/modules/braseiro/gerenciarUi";
import { periodoBraseiro, type PeriodoBr } from "@/modules/braseiro/vendasRelatorio";

// VENDAS BRASEIRO (0077; valor de venda 0080; notas de gastos 0081): quantos
// churrasquinhos foram vendidos e quanto deram em R$. Lê as vendas do PDV da
// DEU SEDE!: o produto especial "Churrasquinho · Sabor · Tipo" e também os
// lançamentos antigos como "Outro" com o nome do espetinho (espetinho, espeto,
// churrasquinho). O valor é o preço cobrado em cada item; desconto no total da
// venda não sai daqui.
// NOTAS DE GASTOS (0081): o valor final de cada nota sai do ganho
// (ganho = valor de venda dos churrasquinhos − notas do período).

interface Nota {
  id: string;
  dia: string;
  fornecedor: string;
  numero: string;
  descricao: string;
  valor: number;
  quem: string | null;
  criado_em: string;
  cancelada: boolean;
  motivo_cancelamento: string | null;
}

interface Dados {
  de: string;
  ate: string;
  total: number;
  /** 0080: em R$ (sem a 0080 na nuvem vem vazio e a tela mostra só a quantidade) */
  valor?: number;
  antigos: number;
  vendas_com_desconto?: number;
  /** 0081: notas de gastos do período e o ganho (sem a 0081 vem vazio e a parte das notas não aparece) */
  gastos?: number;
  ganho?: number;
  notas?: Nota[];
  por_dia: { dia: string; qtd: number; valor?: number; gastos?: number }[];
  por_tipo: { tipo: string; qtd: number; valor?: number }[];
  por_sabor: { sabor: string; qtd: number; valor?: number }[];
  itens: { quando: string; nome: string; qtd: number; preco?: number; valor?: number; antigo: boolean }[];
}

const n = (v: number) => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const dataBR = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const semana = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");

export function VendasBraseiro() {
  const [periodo, setPeriodo] = useState<PeriodoBr>(() => periodoBraseiro("7dias"));
  const { dados, erro } = useConsulta<Dados>("braseiro_vendas_churrasquinho", { de: periodo.de, ate: periodo.ate });
  const maiorDia = Math.max(1, ...(dados?.por_dia ?? []).map((d) => Number(d.qtd)));
  const comValor = dados?.valor !== undefined && dados?.valor !== null;
  const comNotas = comValor && dados?.gastos !== undefined && dados?.gastos !== null;
  const descontos = Number(dados?.vendas_com_desconto ?? 0);

  return (
    // grid-cols-1 (minmax(0,1fr)): os atalhos do período rolam dentro da faixa deles em vez de alargar a página no celular
    <section className="mx-auto grid max-w-4xl grid-cols-1 gap-4">
      <div>
        <h2 className="text-xl font-black text-white">Vendas Braseiro</h2>
        <p className="text-sm text-[var(--brs-suave)]">
          Quantos churrasquinhos foram vendidos no PDV{comNotas ? ", quanto deram em R$, as notas de gastos e o ganho" : comValor ? " e quanto deram em R$" : ""}.
        </p>
      </div>
      <FiltroPeriodoBr valor={periodo} aoMudar={setPeriodo} />
      <Mensagens erro={erro ?? null} aviso={null} />
      {!dados ? (
        !erro && <p className="py-8 text-center text-[var(--brs-suave)]">Carregando…</p>
      ) : (
        <>
          <div className="rounded-2xl border border-[var(--brs-brasa)]/60 bg-[var(--brs-brasa)]/10 p-5 text-center">
            <div className={comValor ? "grid gap-4 sm:grid-cols-2" : ""}>
              <div>
                <p className="text-sm text-[var(--brs-suave)]">Churrasquinhos vendidos</p>
                <p className="text-5xl font-black text-[var(--brs-chama)] tabular-nums">{n(dados.total)}</p>
              </div>
              {comValor && (
                <div>
                  <p className="text-sm text-[var(--brs-suave)]">Valor de venda</p>
                  <p className="text-4xl font-black text-white tabular-nums sm:text-5xl">{moeda(dados.valor)}</p>
                </div>
              )}
            </div>
            <p className="mt-2 text-xs text-[var(--brs-suave)]">
              {dataBR(dados.de)} a {dataBR(dados.ate)}
              {Number(dados.antigos) > 0 && ` · ${n(dados.antigos)} lançados do jeito antigo (como "Outro")`}
            </p>
            {comValor && descontos > 0 && (
              <p className="mt-1 text-xs text-[var(--brs-suave)]">
                {descontos === 1 ? "1 venda teve" : `${descontos} vendas tiveram`} desconto no total da venda: aqui vale o preço cobrado em cada churrasquinho.
              </p>
            )}
          </div>

          {comNotas && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Numero titulo="Notas de gastos" valor={Number(dados.gastos) > 0 ? `− ${moeda(dados.gastos)}` : moeda(0)} cor={Number(dados.gastos) > 0 ? "vermelho" : undefined} explica="Soma do valor final das notas lançadas no período (as canceladas não contam)." />
                <Numero titulo="Ganho" valor={moeda(dados.ganho)} cor={Number(dados.ganho) < 0 ? "vermelho" : "chama"} explica="Valor de venda dos churrasquinhos − notas de gastos." />
              </div>
              <Notas notas={dados.notas ?? []} de={dados.de} ate={dados.ate} />
            </>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <Bloco titulo="Por tipo" linhas={dados.por_tipo.map((x) => [x.tipo, x.qtd, x.valor])} />
            <Bloco titulo="Por sabor" linhas={dados.por_sabor.map((x) => [x.sabor, x.qtd, x.valor])} />
          </div>

          <section className="rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4">
            <h3 className="mb-2 font-bold text-white">Por dia</h3>
            {!dados.por_dia.length ? (
              <p className="text-sm text-[var(--brs-suave)]">{comNotas ? "Nenhum churrasquinho vendido nem nota no período." : "Nenhum churrasquinho vendido no período."}</p>
            ) : (
              <ul className="grid gap-1.5">
                {dados.por_dia.map((d) => (
                  <li
                    key={d.dia}
                    className={`grid items-center gap-2 text-sm ${comValor ? "grid-cols-[5.5rem_minmax(0,1fr)_2.5rem_5.5rem]" : "grid-cols-[6.5rem_minmax(0,1fr)_3rem]"}`}
                  >
                    <span className="text-[var(--brs-suave)]">
                      {dataBR(d.dia).slice(0, 5)} <span className="text-xs">{semana(d.dia)}</span>
                    </span>
                    <span className="h-3 overflow-hidden rounded-full bg-[var(--brs-preto)]">
                      <span className="block h-full rounded-full bg-[var(--brs-brasa)]" style={{ width: `${(Number(d.qtd) / maiorDia) * 100}%` }} />
                    </span>
                    <strong className="text-right text-white tabular-nums">{n(d.qtd)}</strong>
                    {comValor && <span className="text-right text-[var(--brs-chama)] tabular-nums">{moeda(d.valor)}</span>}
                    {comNotas && Number(d.gastos) > 0 && (
                      <span className="col-span-full -mt-1 text-right text-xs text-[var(--brs-suave)] tabular-nums">
                        notas − {moeda(d.gastos)} · ganho {moeda(Number(d.valor ?? 0) - Number(d.gastos))}
                      </span>
                    )}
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
                    <span className="min-w-0 text-white">
                      {x.nome}
                      <span className="block text-xs text-[var(--brs-suave)]">
                        {new Date(x.quando).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                        {x.antigo && " · lançado como Outro"}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <strong className="text-[var(--brs-chama)] tabular-nums">{n(x.qtd)}</strong>
                      {x.valor !== undefined && x.valor !== null && (
                        <span className="block text-xs text-[var(--brs-suave)] tabular-nums">
                          {Number(x.qtd) !== 1 && x.preco !== undefined ? `× ${moeda(x.preco)} = ` : ""}
                          {moeda(x.valor)}
                        </span>
                      )}
                    </span>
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

function Bloco({ titulo, linhas }: { titulo: string; linhas: [string, number, number | undefined][] }) {
  return (
    <section className="rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4">
      <h3 className="mb-2 font-bold text-white">{titulo}</h3>
      {!linhas.length ? (
        <p className="text-sm text-[var(--brs-suave)]">—</p>
      ) : (
        <ul className="divide-y divide-[var(--brs-linha)] text-sm">
          {linhas.map(([nome, qtd, valor]) => (
            <li key={nome} className="flex items-center justify-between gap-2 py-1.5">
              <span className="min-w-0 text-white">{nome}</span>
              <span className="flex shrink-0 items-baseline gap-3 tabular-nums">
                <strong className="text-[var(--brs-chama)]">{n(qtd)}</strong>
                {valor !== undefined && valor !== null && <span className="w-24 text-right text-white">{moeda(valor)}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// campo do formulário das notas (no fundo escuro do BRASEIRO)
const campo =
  "h-11 w-full rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-preto)] px-3 text-white placeholder:text-[var(--brs-suave)] focus:border-[var(--brs-vermelho)] focus:outline-none";

function Numero({ titulo, valor, explica, cor }: { titulo: string; valor: string; explica: string; cor?: "vermelho" | "chama" }) {
  return (
    <div className="rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4">
      <p className="text-xs text-[var(--brs-suave)]">{titulo}</p>
      <p className={`text-2xl font-black tabular-nums ${cor === "vermelho" ? "text-[var(--brs-vermelho)]" : cor === "chama" ? "text-[var(--brs-chama)]" : "text-white"}`}>{valor}</p>
      <p className="mt-1 text-xs leading-snug text-[var(--brs-suave)]">{explica}</p>
    </div>
  );
}

function Notas({ notas, de, ate }: { notas: Nota[]; de: string; ate: string }) {
  const { operador } = useSenha();
  const [aberto, setAberto] = useState(false);
  const [dia, setDia] = useState(() => hojeISO());
  const [fornecedor, setFornecedor] = useState("");
  const [numero, setNumero] = useState("");
  const [descricao, setDescricao] = useState("");
  const [valor, setValor] = useState("");
  const [chave, setChave] = useState(() => crypto.randomUUID());
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  async function lancar() {
    setErro(null);
    setAviso(null);
    const v = lerDecimal(valor);
    if (v === null || Number.isNaN(v) || v <= 0) return setErro("Informe o valor final da nota.");
    if (descricao.trim().length < 2) return setErro("Escreva o que foi comprado.");
    setSalvando(true);
    try {
      await executar("braseiro_nota_lancar", { dia, fornecedor: fornecedor.trim(), numero: numero.trim(), descricao: descricao.trim(), valor: v, quem: operador?.nome, chave_idempotencia: chave });
      // nota com data fora do período mostrado: entra no ganho daquele período, não neste
      setAviso(
        dia < de || dia > ate
          ? `Nota de ${moeda(v)} lançada no dia ${dataBR(dia)}: fica fora do período mostrado (escolha um período com esse dia para vê-la).`
          : `Nota de ${moeda(v)} lançada: já saiu do ganho.`,
      );
      setFornecedor("");
      setNumero("");
      setDescricao("");
      setValor("");
      setChave(crypto.randomUUID());
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  async function cancelar(x: Nota) {
    const motivo = window.prompt(`Cancelar a nota de ${moeda(x.valor)} (${x.descricao})? Escreva o motivo:`);
    if (motivo === null) return;
    setAviso(null);
    if (motivo.trim().length < 3) return setErro("A nota não foi cancelada: escreva o motivo do cancelamento.");
    setErro(null);
    try {
      await executar("braseiro_nota_cancelar", { id: x.id, motivo: motivo.trim() });
      setAviso("Nota cancelada: o valor voltou para o ganho.");
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  return (
    <section className="grid gap-3 rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-bold text-white">
          <Receipt className="size-4 text-[var(--brs-chama)]" /> Notas de gastos ({notas.filter((x) => !x.cancelada).length})
        </h3>
        <button type="button" onClick={() => setAberto((a) => !a)} className="flex h-10 items-center gap-2 rounded-xl bg-[var(--brs-vermelho)] px-4 text-sm font-bold text-white">
          <Plus className="size-4" /> {aberto ? "Fechar" : "Lançar nota"}
        </button>
      </div>
      {aberto && (
        <form
          className="grid gap-3 rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-preto)]/60 p-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void lancar();
          }}
        >
          <label className="text-xs text-[var(--brs-suave)]">
            Data da nota
            <input type="date" className={`${campo} mt-1 [color-scheme:dark]`} value={dia} max={hojeISO()} onChange={(e) => e.target.value && setDia(e.target.value)} />
          </label>
          <label className="text-xs text-[var(--brs-suave)]">
            Valor final da nota (R$) *
            <input className={`${campo} mt-1`} inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="Ex.: 150,50" />
          </label>
          <label className="text-xs text-[var(--brs-suave)] sm:col-span-2">
            O que foi comprado *
            <input className={`${campo} mt-1`} maxLength={200} value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: 5 kg de alcatra, carvão, palitos" />
          </label>
          <label className="text-xs text-[var(--brs-suave)]">
            Fornecedor (opcional)
            <input className={`${campo} mt-1`} maxLength={80} value={fornecedor} onChange={(e) => setFornecedor(e.target.value)} placeholder="Ex.: Açougue Central" />
          </label>
          <label className="text-xs text-[var(--brs-suave)]">
            Nº da nota (opcional)
            <input className={`${campo} mt-1`} maxLength={40} value={numero} onChange={(e) => setNumero(e.target.value)} />
          </label>
          <button disabled={salvando} className="h-11 rounded-xl bg-[var(--brs-vermelho)] text-sm font-bold text-white disabled:opacity-50 sm:col-span-2">
            {salvando ? "Lançando…" : "Lançar nota (sai do ganho)"}
          </button>
        </form>
      )}
      {erro && <p role="alert" className="rounded-xl border border-[var(--brs-vermelho)]/60 bg-[var(--brs-vermelho)]/10 p-3 text-sm text-white">{erro}</p>}
      {aviso && <p role="status" className="rounded-xl border border-[var(--brs-brasa)]/50 bg-[var(--brs-brasa)]/10 p-3 text-sm text-[var(--brs-chama)]">{aviso}</p>}
      {!notas.length ? (
        <p className="text-sm text-[var(--brs-suave)]">Nenhuma nota no período.</p>
      ) : (
        <ul className="divide-y divide-[var(--brs-linha)]">
          {notas.map((x) => (
            <li key={x.id} className={`flex items-center gap-2 py-2 text-sm ${x.cancelada ? "opacity-60" : ""}`}>
              <span className="min-w-0 flex-1">
                <span className={`text-white ${x.cancelada ? "line-through" : ""}`}>{x.descricao}</span>
                <span className="block text-xs text-[var(--brs-suave)]">
                  {dataBR(x.dia)}
                  {x.fornecedor && ` · ${x.fornecedor}`}
                  {x.numero && ` · nota ${x.numero}`}
                  {x.quem && ` · lançada por ${x.quem}`}
                  {x.cancelada && ` · cancelada${x.motivo_cancelamento ? `: ${x.motivo_cancelamento}` : ""}`}
                </span>
              </span>
              <strong className={`tabular-nums ${x.cancelada ? "text-[var(--brs-suave)] line-through" : "text-[var(--brs-vermelho)]"}`}>− {moeda(x.valor)}</strong>
              {!x.cancelada && (
                <button type="button" onClick={() => void cancelar(x)} aria-label={`Cancelar a nota ${x.descricao}`} title="Cancelar nota" className="flex size-9 items-center justify-center rounded-lg text-[var(--brs-suave)] hover:text-white">
                  <Ban className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
