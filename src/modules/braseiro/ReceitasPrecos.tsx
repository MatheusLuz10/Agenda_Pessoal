import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Plus, Save, Sparkles, Trash2 } from "lucide-react";
import { executar } from "@/modules/deu-sede/data/cliente";
import { contemBusca, lerDecimal, paraCampo } from "@/modules/deu-sede/domain/formatos";
import { DesenhoProduto } from "@/modules/braseiro/ilustracoes";
import { descreverComposicao, type Formato, type ItemCardapio } from "@/modules/braseiro/cardapio";
import {
  custoDoCombo,
  custoDoFormato,
  custoDoInsumo,
  custoDoItem,
  formatarQuantidade,
  FORMATOS_PRECO,
  margemDoPreco,
  precoPorKgOuUn,
  precoSugerido,
  type ConfigCustos,
  type InsumoCusto,
  type LinhaReceita,
  type ReceitaFormato,
  type TipoInsumo,
} from "@/modules/braseiro/custos";
import { botao, botaoContorno, campoPequeno, numero, real, ROTULO_TIPO, useDadosCustos, useGravar } from "@/modules/braseiro/gerenciarComum";
import { BuscaBr, Cartao, Mensagens, NadaEncontrado } from "@/modules/braseiro/gerenciarUi";
import { ComBusca } from "@/modules/deu-sede/components/ui/buscaTabela";

// RECEITAS E PREÇOS: o que leva cada espeto, o que leva cada formato
// (simples, jantinha, coberto), extras e combos; custos extras, margem e
// preço sugerido (que pode ser trocado na mão).

const CHAVE_ESPETOS = "braseiro:espetos-por-dia";
const lerEspetosDia = () => {
  try {
    return Number(localStorage.getItem(CHAVE_ESPETOS)) || 80;
  } catch {
    return 80;
  }
};

type Gravador = ReturnType<typeof useGravar>;
type Parte = "sabores" | "formatos" | "extras" | "combos" | "insumos";

interface Contexto {
  itens: ItemCardapio[];
  insumos: InsumoCusto[];
  receitas: LinhaReceita[];
  formatos: ReceitaFormato[];
  config: ConfigCustos;
  espetosDia: number;
  g: Gravador;
}

export function ReceitasPrecos({ itens }: { itens: ItemCardapio[] }) {
  const { insumos, receitas, formatos, config, carregando, erro: erroDados } = useDadosCustos();
  const g = useGravar();
  const [espetosDia, setEspetosDia] = useState(lerEspetosDia);
  const [parte, setParte] = useState<Parte>("sabores");
  const [aberto, setAberto] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(CHAVE_ESPETOS, String(espetosDia));
    } catch {
      /* sem armazenamento: só não lembra */
    }
  }, [espetosDia]);

  const sabores = useMemo(() => itens.filter((i) => i.formatos), [itens]);
  const extras = useMemo(() => itens.filter((i) => !i.formatos && (i.categoria === "espetinhos" || i.categoria === "acompanhamentos")), [itens]);
  const combos = useMemo(() => itens.filter((i) => i.categoria === "combos"), [itens]);
  const [busca, setBusca] = useState("");
  const bate = (...t: (string | null | undefined)[]) => contemBusca(busca, ...t);

  if (erroDados) return <Mensagens erro={erroDados} aviso={null} />;
  if (carregando) return <p className="py-8 text-center text-[var(--brs-suave)]">Carregando…</p>;

  const ctx: Contexto = { itens, insumos, receitas, formatos, config, espetosDia, g };
  const alternar = (id: string) => setAberto(aberto === id ? null : id);
  const PARTES: [Parte, string, number][] = [
    ["sabores", "Espetos", sabores.length],
    ["formatos", "Formatos", formatos.length],
    ["extras", "Avulsos e extras", extras.length],
    ["combos", "Combos", combos.length],
    ["insumos", "Ingredientes", insumos.length],
  ];

  return (
    <div>
      <Mensagens erro={g.erro} aviso={g.aviso} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-3">
          <nav className="flex gap-2 overflow-x-auto pb-1" aria-label="Partes das receitas">
            {PARTES.map(([id, rot, n]) => (
              <button
                key={id}
                type="button"
                onClick={() => setParte(id)}
                aria-pressed={parte === id}
                className={`h-9 shrink-0 rounded-lg px-3 text-sm font-semibold ${parte === id ? "bg-[var(--brs-vermelho)] text-white" : "border border-[var(--brs-linha)] text-[var(--brs-suave)] hover:text-white"}`}
              >
                {rot} <span className="opacity-70">({n})</span>
              </button>
            ))}
          </nav>
          <BuscaBr valor={busca} aoMudar={setBusca} placeholder="Pesquisar espeto, combo ou ingrediente" className="sm:max-w-md" />
          {busca.trim() &&
            !(parte === "sabores" ? sabores.some((x) => bate(x.nome)) : parte === "formatos" ? formatos.some((f) => bate(f.nome, f.descricao)) : parte === "extras" ? extras.some((x) => bate(x.nome)) : parte === "combos" ? combos.some((x) => bate(x.nome, x.descricao)) : insumos.some((x) => bate(x.nome))) && <NadaEncontrado busca={busca} />}

          {parte === "sabores" && (
            <>
              <p className="text-sm text-[var(--brs-suave)]">
                Cada espeto: o que leva (carne, palito) e o preço em cada formato. O custo do formato soma o espeto com o que o formato leva (aba Formatos).
              </p>
              {sabores.filter((x) => bate(x.nome)).map((s) => (
                <Sabor key={`${s.id}-${s.preco}-${s.preco_simples}-${s.preco_jantinha}-${s.preco_coberto}`} item={s} aberto={aberto === s.id} aoAbrir={() => alternar(s.id)} ctx={ctx} />
              ))}
            </>
          )}
          {parte === "formatos" && (
            <>
              <p className="text-sm text-[var(--brs-suave)]">O que vai junto do espeto em cada formato. Mudou a porção? Ajuste aqui e o custo de todos os sabores muda.</p>
              {formatos.filter((f) => bate(f.nome, f.descricao)).map((f) => (
                <FormatoCartao key={f.codigo} formato={f} aberto={aberto === f.codigo} aoAbrir={() => alternar(f.codigo)} ctx={ctx} />
              ))}
            </>
          )}
          {parte === "extras" && (
            <>
              <p className="text-sm text-[var(--brs-suave)]">Itens vendidos sem formato (pão de alho, molho extra, mandioca extra...).</p>
              {extras.filter((x) => bate(x.nome)).map((i) => (
                <Extra key={`${i.id}-${i.preco}`} item={i} aberto={aberto === i.id} aoAbrir={() => alternar(i.id)} ctx={ctx} />
              ))}
            </>
          )}
          {parte === "combos" && (
            <>
              <p className="text-sm text-[var(--brs-suave)]">
                Custo da comida pela média dos sabores. As bebidas vão para a DEU SEDE! pelo preço normal: o preço do combo precisa cobrir a comida e as bebidas.
              </p>
              {combos.filter((x) => bate(x.nome, x.descricao)).map((c) => (
                <Combo key={`${c.id}-${c.preco}`} combo={c} ctx={ctx} />
              ))}
            </>
          )}
          {parte === "insumos" && <InsumosCartao insumos={insumos.filter((x) => bate(x.nome))} g={g} />}
        </div>
        <div className="flex flex-col gap-4">
          <ConfigCustosCartao key={`${config.extra_por_espeto}-${config.carvao_por_dia}-${config.margem_pct}`} config={config} espetosDia={espetosDia} aoMudarEspetos={setEspetosDia} g={g} />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- receita (linhas)
function EditorReceita({
  linhas, insumos, g, aoAdicionar, aoTirar,
}: {
  linhas: { insumo_id: string; quantidade: number }[];
  insumos: InsumoCusto[];
  g: Gravador;
  aoAdicionar: (insumo: InsumoCusto, q: number) => Promise<unknown>;
  aoTirar: (insumo: InsumoCusto) => Promise<unknown>;
}) {
  const [novo, setNovo] = useState("");
  const [qtd, setQtd] = useState("");
  const insNovo = insumos.find((i) => i.id === novo);
  return (
    <div>
      {!linhas.length ? (
        <p className="mb-2 text-sm text-[var(--brs-suave)]">Ainda vazio. Adicione abaixo.</p>
      ) : (
        <ul className="mb-2 divide-y divide-[var(--brs-linha)]">
          {linhas.map((r) => {
            const ins = insumos.find((i) => i.id === r.insumo_id);
            if (!ins) return null;
            const c = custoDoInsumo(ins);
            return (
              <li key={r.insumo_id} className="flex items-center gap-2 py-2 text-sm">
                <span className="min-w-0 flex-1 text-white">
                  {ins.nome} <span className="text-[var(--brs-suave)]">· {formatarQuantidade(r.quantidade, ins.unidade)}</span>
                </span>
                <span className={`tabular-nums ${c === null ? "text-[var(--brs-chama)]" : "text-white"}`}>{c === null ? "sem preço" : real(c * r.quantidade)}</span>
                <button type="button" aria-label={`Tirar ${ins.nome}`} onClick={() => void aoTirar(ins)} className="flex size-8 items-center justify-center rounded-lg text-[var(--brs-suave)] hover:text-[var(--brs-vermelho)]">
                  <Trash2 className="size-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_5.5rem_auto] items-end gap-2">
        <label className="text-xs text-[var(--brs-suave)]">
          Adicionar
          <select value={novo} onChange={(e) => setNovo(e.target.value)} className={`${campoPequeno} mt-1`}>
            <option value="">Escolha…</option>
            {insumos.filter((i) => !linhas.some((l) => l.insumo_id === i.id)).map((i) => (
              <option key={i.id} value={i.id}>
                {i.nome} ({ROTULO_TIPO[i.tipo] ?? i.tipo})
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-[var(--brs-suave)]">
          {insNovo?.unidade === "unidade" ? "Unidades" : "Gramas"}
          <input inputMode="decimal" value={qtd} onChange={(e) => setQtd(e.target.value)} placeholder={insNovo?.unidade === "unidade" ? "1" : "100"} className={`${campoPequeno} mt-1`} />
        </label>
        <button
          type="button"
          aria-label="Adicionar"
          disabled={!insNovo || !lerDecimal(qtd) || g.enviando}
          onClick={async () => {
            const q = lerDecimal(qtd);
            if (!insNovo || !q) return;
            if (await aoAdicionar(insNovo, q)) {
              setNovo("");
              setQtd("");
            }
          }}
          className={`${botaoContorno} h-10 px-3`}
        >
          <Plus className="size-4" />
        </button>
      </div>
    </div>
  );
}

function Cabeca({ desenho, titulo, sub, direita, aberto, aoAbrir }: { desenho?: ItemCardapio["desenho"]; titulo: string; sub: React.ReactNode; direita?: React.ReactNode; aberto: boolean; aoAbrir: () => void }) {
  return (
    <button type="button" onClick={aoAbrir} aria-expanded={aberto} className="flex w-full items-center gap-3 p-3 text-left">
      {desenho && <DesenhoProduto desenho={desenho} className="hidden h-10 w-14 shrink-0 sm:block" />}
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-white">{titulo}</p>
        <p className="text-xs text-[var(--brs-suave)]">{sub}</p>
      </div>
      {direita}
      <ChevronDown className={`size-5 shrink-0 text-[var(--brs-suave)] transition-transform ${aberto ? "rotate-180" : ""}`} />
    </button>
  );
}

const cartaoItem = (aberto: boolean) => `rounded-2xl border bg-[var(--brs-carvao)] ${aberto ? "border-[var(--brs-vermelho)]" : "border-[var(--brs-linha)]"}`;

// ---------------------------------------------------------------- sabor (espeto em formatos)
function Sabor({ item, aberto, aoAbrir, ctx }: { item: ItemCardapio; aberto: boolean; aoAbrir: () => void; ctx: Contexto }) {
  const { insumos, receitas, formatos, config, espetosDia, g } = ctx;
  const espeto = custoDoItem(item, receitas, insumos, config, espetosDia);
  const custoF = (f: Formato) => {
    if (f.startsWith("coberto")) return espeto.total + Math.max(...(["coberto_alho", "coberto_verde", "coberto_crocante"] as Formato[]).map((c) => custoDoFormato(c, formatos, insumos).total));
    return espeto.total + custoDoFormato(f, formatos, insumos).total;
  };
  const atual = (campo: (typeof FORMATOS_PRECO)[number]["campo"]) => {
    const v = item[campo];
    return v === null || v === undefined ? "" : paraCampo(Number(v), 2);
  };
  const [precos, setPrecos] = useState<Record<string, string>>(() => Object.fromEntries(FORMATOS_PRECO.map((f) => [f.campo, atual(f.campo)])));
  const simples = Number(item.preco_simples ?? item.preco);

  return (
    <article className={cartaoItem(aberto)}>
      <Cabeca
        desenho={item.desenho}
        titulo={item.nome}
        aberto={aberto}
        aoAbrir={aoAbrir}
        sub={
          <>
            espeto {real(espeto.total)} · simples {real(simples)} ·{" "}
            <span className={margemDoPreco(simples, custoF("simples")) < config.margem_pct - 0.5 ? "text-[var(--brs-vermelho)]" : "text-emerald-400"}>
              margem {numero(margemDoPreco(simples, custoF("simples")), 0)}%
            </span>
            {espeto.semReceita && <span className="text-[var(--brs-chama)]"> · sem receita</span>}
          </>
        }
      />
      {aberto && (
        <div className="border-t border-[var(--brs-linha)] p-3">
          <p className="mb-2 text-xs font-bold tracking-wide text-[var(--brs-chama)] uppercase">O espeto leva</p>
          <EditorReceita
            linhas={receitas.filter((r) => r.item_id === item.id)}
            insumos={insumos}
            g={g}
            aoAdicionar={(ins, q) => g.gravar(() => executar("braseiro_salvar_receita", { item_id: item.id, insumo_id: ins.id, quantidade: q }), `${ins.nome} no ${item.nome}.`)}
            aoTirar={(ins) => g.gravar(() => executar("braseiro_excluir_receita", { item_id: item.id, insumo_id: ins.id }), `${ins.nome} saiu do ${item.nome}.`)}
          />
          <p className="mt-2 text-xs text-[var(--brs-suave)]">
            Espeto: receita {real(espeto.insumos)} + palito/tempero {real(espeto.extra)} + carvão {real(espeto.carvao)} = <strong className="text-white">{real(espeto.total)}</strong>
          </p>

          <p className="mt-4 mb-2 text-xs font-bold tracking-wide text-[var(--brs-chama)] uppercase">Preço em cada formato</p>
          <ComBusca tom="escuro" minimo={1} recuo={false}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[20rem] text-sm">
              <thead className="text-xs text-[var(--brs-suave)]">
                <tr>
                  <th className="pb-1 text-left font-semibold">Formato</th>
                  <th className="pb-1 text-right font-semibold">Custo</th>
                  <th className="pb-1 text-right font-semibold">Sugerido</th>
                  <th className="pb-1 text-right font-semibold">Preço (R$)</th>
                  <th className="pb-1 text-right font-semibold">Margem</th>
                </tr>
              </thead>
              <tbody>
                {FORMATOS_PRECO.map((f) => {
                  const c = custoF(f.valor);
                  const sug = precoSugerido(c, config.margem_pct);
                  const p = lerDecimal(precos[f.campo]);
                  return (
                    <tr key={f.campo} className="border-t border-[var(--brs-linha)] text-white">
                      <td className="py-1.5 pr-2">{f.rotulo}</td>
                      <td className="py-1.5 text-right tabular-nums">{real(c)}</td>
                      <td className="py-1.5 text-right font-bold text-[var(--brs-chama)] tabular-nums">{real(sug)}</td>
                      <td className="py-1.5 pl-2 text-right">
                        <input
                          aria-label={`Preço ${f.rotulo} de ${item.nome}`}
                          inputMode="decimal"
                          value={precos[f.campo]}
                          placeholder="—"
                          onChange={(e) => setPrecos((x) => ({ ...x, [f.campo]: e.target.value }))}
                          className={`${campoPequeno.replace("w-full", "w-20")} h-9 text-right`}
                        />
                      </td>
                      <td className={`py-1.5 text-right tabular-nums ${p && margemDoPreco(p, c) < config.margem_pct - 0.5 ? "text-[var(--brs-vermelho)]" : "text-emerald-400"}`}>
                        {p ? `${numero(margemDoPreco(p, c), 0)}%` : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </ComBusca>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setPrecos(Object.fromEntries(FORMATOS_PRECO.map((f) => [f.campo, paraCampo(precoSugerido(custoF(f.valor), config.margem_pct), 2)])))}
              className={botaoContorno}
            >
              <Sparkles className="size-4" /> Usar os sugeridos
            </button>
            <button
              type="button"
              disabled={g.enviando}
              onClick={() => {
                const envio: Record<string, number | string | null> = { item_id: item.id };
                for (const f of FORMATOS_PRECO) {
                  const v = lerDecimal(precos[f.campo]);
                  if (f.campo === "preco") {
                    if (v === null || Number.isNaN(v)) return g.setErro("Informe o preço de só o espeto.");
                    envio.preco = v;
                  } else envio[f.campo] = v === null || Number.isNaN(v) ? null : v;
                }
                // formato vazio: não vende assim (salva pelo cadastro do item)
                const semVazios = Object.fromEntries(Object.entries(envio).filter(([, v]) => v !== null));
                void g.gravar(() => executar("braseiro_definir_preco", semVazios), `Preços de ${item.nome} salvos.`);
              }}
              className={`${botao} h-10`}
            >
              <Save className="size-4" /> Salvar preços
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

// ---------------------------------------------------------------- formato
function FormatoCartao({ formato, aberto, aoAbrir, ctx }: { formato: ReceitaFormato; aberto: boolean; aoAbrir: () => void; ctx: Contexto }) {
  const { insumos, g } = ctx;
  const custo = custoDoFormato(formato.codigo, ctx.formatos, insumos);
  return (
    <article className={cartaoItem(aberto)}>
      <Cabeca titulo={formato.nome} aberto={aberto} aoAbrir={aoAbrir} sub={<>{formato.descricao} · custo {real(custo.total)} (sem o espeto)</>} />
      {aberto && (
        <div className="border-t border-[var(--brs-linha)] p-3">
          <EditorReceita
            linhas={formato.receita}
            insumos={insumos}
            g={g}
            aoAdicionar={(ins, q) => g.gravar(() => executar("braseiro_salvar_formato_receita", { formato: formato.codigo, insumo_id: ins.id, quantidade: q }), `${ins.nome} no ${formato.nome}.`)}
            aoTirar={(ins) => g.gravar(() => executar("braseiro_excluir_formato_receita", { formato: formato.codigo, insumo_id: ins.id }), `${ins.nome} saiu do ${formato.nome}.`)}
          />
        </div>
      )}
    </article>
  );
}

// ---------------------------------------------------------------- avulso / extra
function Extra({ item, aberto, aoAbrir, ctx }: { item: ItemCardapio; aberto: boolean; aoAbrir: () => void; ctx: Contexto }) {
  const { insumos, receitas, config, espetosDia, g } = ctx;
  const custo = custoDoItem(item, receitas, insumos, config, espetosDia);
  const sugerido = precoSugerido(custo.total, config.margem_pct);
  const [preco, setPreco] = useState(paraCampo(Number(item.preco), 2));
  const margem = margemDoPreco(Number(item.preco), custo.total);
  return (
    <article className={cartaoItem(aberto)}>
      <Cabeca
        desenho={item.desenho}
        titulo={item.nome}
        aberto={aberto}
        aoAbrir={aoAbrir}
        sub={
          <>
            custo {real(custo.total)} · vende {real(Number(item.preco))} ·{" "}
            <span className={margem < config.margem_pct - 0.5 ? "text-[var(--brs-vermelho)]" : "text-emerald-400"}>margem {numero(margem, 0)}%</span>
            {custo.semReceita && <span className="text-[var(--brs-chama)]"> · sem receita</span>}
          </>
        }
        direita={!custo.semReceita && <span className="hidden font-black text-[var(--brs-chama)] tabular-nums sm:block">{real(sugerido)}</span>}
      />
      {aberto && (
        <div className="border-t border-[var(--brs-linha)] p-3">
          <EditorReceita
            linhas={receitas.filter((r) => r.item_id === item.id)}
            insumos={insumos}
            g={g}
            aoAdicionar={(ins, q) => g.gravar(() => executar("braseiro_salvar_receita", { item_id: item.id, insumo_id: ins.id, quantidade: q }), `${ins.nome} no ${item.nome}.`)}
            aoTirar={(ins) => g.gravar(() => executar("braseiro_excluir_receita", { item_id: item.id, insumo_id: ins.id }), `${ins.nome} saiu do ${item.nome}.`)}
          />
          <PrecoSimples item={item} preco={preco} setPreco={setPreco} sugerido={custo.semReceita ? 0 : sugerido} custo={custo.total} g={g} />
        </div>
      )}
    </article>
  );
}

function PrecoSimples({ item, preco, setPreco, sugerido, custo, g }: { item: ItemCardapio; preco: string; setPreco: (s: string) => void; sugerido: number; custo: number; g: Gravador }) {
  const salvar = (v: number) => void g.gravar(() => executar("braseiro_definir_preco", { item_id: item.id, preco: v }), `Preço de ${item.nome}: ${real(v)}.`);
  const p = lerDecimal(preco) ?? 0;
  return (
    <>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="text-xs text-[var(--brs-suave)]">
          Preço de venda (R$)
          <input inputMode="decimal" value={preco} onChange={(e) => setPreco(e.target.value)} className={`${campoPequeno.replace("w-full", "w-28")} mt-1`} />
        </label>
        <button type="button" onClick={() => salvar(lerDecimal(preco) ?? NaN)} disabled={g.enviando || !(p >= 0) || p === Number(item.preco)} className={botaoContorno}>
          <Save className="size-4" /> Salvar preço
        </button>
        {sugerido > 0 && (
          <button
            type="button"
            onClick={() => {
              setPreco(paraCampo(sugerido, 2));
              salvar(sugerido);
            }}
            disabled={g.enviando || sugerido === Number(item.preco)}
            className={`${botao} h-10`}
          >
            <Sparkles className="size-4" /> Usar sugerido {real(sugerido)}
          </button>
        )}
      </div>
      {p > 0 && (
        <p className="mt-2 text-xs text-[var(--brs-suave)]">
          Com {real(p)} sobram {real(p - custo)} por unidade (margem {numero(margemDoPreco(p, custo), 0)}%).
        </p>
      )}
    </>
  );
}

// ---------------------------------------------------------------- combo
function Combo({ combo, ctx }: { combo: ItemCardapio; ctx: Contexto }) {
  const { itens, receitas, formatos, insumos, config, espetosDia, g } = ctx;
  const { comida, bebidas } = custoDoCombo(combo, itens, receitas, formatos, insumos, config, espetosDia);
  const sugComida = precoSugerido(comida, config.margem_pct);
  const [preco, setPreco] = useState(paraCampo(Number(combo.preco), 2));
  const p = lerDecimal(preco) ?? 0;
  return (
    <article className="rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-white">{combo.nome}</p>
          <p className="text-xs text-[var(--brs-chama)]">{descreverComposicao(combo.composicao, itens) || combo.descricao}</p>
        </div>
        <p className="text-right text-xs text-[var(--brs-suave)]">
          comida custa ~{real(comida)}
          <br />
          sugerido p/ comida <strong className="text-[var(--brs-chama)]">{real(sugComida)}</strong>
          {bebidas > 0 && <> + {bebidas} {bebidas > 1 ? "bebidas" : "bebida"}</>}
        </p>
      </div>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <label className="text-xs text-[var(--brs-suave)]">
          Preço do combo (R$)
          <input inputMode="decimal" value={preco} onChange={(e) => setPreco(e.target.value)} className={`${campoPequeno.replace("w-full", "w-28")} mt-1`} />
        </label>
        <button
          type="button"
          disabled={g.enviando || !(p >= 0) || p === Number(combo.preco)}
          onClick={() => void g.gravar(() => executar("braseiro_definir_preco", { item_id: combo.id, preco: p }), `Preço do ${combo.nome}: ${real(p)}.`)}
          className={botaoContorno}
        >
          <Save className="size-4" /> Salvar preço
        </button>
      </div>
      {p > 0 && bebidas === 0 && (
        <p className="mt-2 text-xs text-[var(--brs-suave)]">
          Sobram ~{real(p - comida)} por combo (margem {numero(margemDoPreco(p, comida), 0)}%).
        </p>
      )}
      {p > 0 && bebidas > 0 && <p className="mt-2 text-xs text-[var(--brs-suave)]">Ex.: com bebidas de R$ 6,00, ficam {real(p - bebidas * 6)} para o Braseiro (sobra ~{real(p - bebidas * 6 - comida)}).</p>}
    </article>
  );
}

// ---------------------------------------------------------------- configuração
function ConfigCustosCartao({ config, espetosDia, aoMudarEspetos, g }: { config: ConfigCustos; espetosDia: number; aoMudarEspetos: (n: number) => void; g: Gravador }) {
  const [extra, setExtra] = useState(paraCampo(config.extra_por_espeto, 2));
  const [carvao, setCarvao] = useState(paraCampo(config.carvao_por_dia, 2));
  const [margem, setMargem] = useState(paraCampo(config.margem_pct));
  const m = lerDecimal(margem) ?? 0;
  return (
    <Cartao titulo="Custos extras e margem">
      <div className="flex flex-col gap-3">
        <label className="text-xs text-[var(--brs-suave)]">
          Tempero e outros, por espeto (R$)
          <input inputMode="decimal" value={extra} onChange={(e) => setExtra(e.target.value)} className={`${campoPequeno} mt-1`} />
          <span className="mt-1 block">O palito já entra na receita de cada espeto.</span>
        </label>
        <label className="text-xs text-[var(--brs-suave)]">
          Carvão por dia (R$)
          <input inputMode="decimal" value={carvao} onChange={(e) => setCarvao(e.target.value)} className={`${campoPequeno} mt-1`} />
        </label>
        <label className="text-xs text-[var(--brs-suave)]">
          Margem desejada (% do preço)
          <input inputMode="decimal" value={margem} onChange={(e) => setMargem(e.target.value)} className={`${campoPequeno} mt-1`} />
        </label>
        {m > 0 && m < 100 && <p className="text-xs text-[var(--brs-suave)]">Exemplo: custo de R$ 4,00 com margem de {numero(m, 1)}% → preço {real(precoSugerido(4, m))}.</p>}
        <button
          type="button"
          disabled={g.enviando}
          onClick={() =>
            void g.gravar(
              () => executar("braseiro_salvar_config_custos", { extra_por_espeto: lerDecimal(extra) ?? 0, carvao_por_dia: lerDecimal(carvao) ?? 0, margem_pct: lerDecimal(margem) ?? 0 }),
              "Custos e margem salvos.",
            )
          }
          className={botao}
        >
          <Save className="size-4" /> Salvar
        </button>
        <label className="border-t border-[var(--brs-linha)] pt-3 text-xs text-[var(--brs-suave)]">
          Para a conta desta tela: quantos espetos você vende num dia normal?
          <input inputMode="numeric" value={espetosDia} onChange={(e) => aoMudarEspetos(Math.max(Number(e.target.value.replace(/\D/g, "")) || 1, 1))} className={`${campoPequeno} mt-1`} />
          <span className="mt-1 block">No preparo do dia, o carvão é dividido pelo que você vai preparar de verdade.</span>
        </label>
      </div>
    </Cartao>
  );
}

// ---------------------------------------------------------------- ingredientes
function InsumosCartao({ insumos, g }: { insumos: InsumoCusto[]; g: Gravador }) {
  const [nome, setNome] = useState("");
  const [tipo, setTipo] = useState<TipoInsumo>("carne");
  const [unidade, setUnidade] = useState<"g" | "unidade">("g");
  const [perda, setPerda] = useState("");
  const [ref, setRef] = useState("");
  const [edit, setEdit] = useState<Record<string, { perda?: string; ref?: string }>>({});

  async function criar() {
    const r = lerDecimal(ref);
    const ok = await g.gravar(
      () =>
        executar("braseiro_salvar_insumo", {
          nome: nome.trim(), tipo, unidade, minimo: 0, perda_pct: lerDecimal(perda) ?? 0,
          custo_referencia: r && r > 0 ? (unidade === "g" ? r / 1000 : r) : null, chave_idempotencia: crypto.randomUUID(),
        }),
      `${nome.trim()} cadastrado.`,
    );
    if (ok) {
      setNome("");
      setPerda("");
      setRef("");
    }
  }
  async function salvar(i: InsumoCusto) {
    const e = edit[i.id] ?? {};
    const perdaV = e.perda !== undefined && e.perda !== "" ? lerDecimal(e.perda) : null;
    const refV = e.ref !== undefined && e.ref !== "" ? lerDecimal(e.ref) : null;
    if ((perdaV === null || perdaV === i.perda_pct) && refV === null) return;
    const ok = await g.gravar(
      () =>
        executar("braseiro_salvar_insumo", {
          id: i.id, nome: i.nome, tipo: i.tipo, unidade: i.unidade, minimo: i.minimo,
          ...(perdaV !== null ? { perda_pct: perdaV } : {}),
          ...(refV !== null ? { custo_referencia: i.unidade === "g" ? refV / 1000 : refV } : {}),
        }),
      `${i.nome} atualizado.`,
    );
    if (ok) setEdit((x) => ({ ...x, [i.id]: {} }));
  }

  return (
    <Cartao titulo="Ingredientes, carnes e descartáveis" subtitulo="Preço de referência vale até você lançar uma compra; depois vale o preço pago (já sem a perda).">
      <ul className="mb-3 divide-y divide-[var(--brs-linha)]">
        {insumos.map((i) => {
          const c = custoDoInsumo(i);
          const unid = i.unidade === "g" ? "kg" : "un";
          const temCompra = i.custo_ultimo !== null || i.custo_medio !== null;
          return (
            <li key={i.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <div className="min-w-[10rem] flex-1">
                <p className="text-white">{i.nome}</p>
                <p className="text-xs text-[var(--brs-suave)]">
                  {ROTULO_TIPO[i.tipo] ?? i.tipo} · {c === null ? "sem preço" : `${real(precoPorKgOuUn(c, i.unidade))}/${unid}`}
                  {c !== null && (temCompra ? " (compra)" : " (referência)")}
                </p>
              </div>
              <label className="flex items-center gap-1 text-xs text-[var(--brs-suave)]">
                ref. R$/{unid}
                <input
                  aria-label={`Preço de referência de ${i.nome}`}
                  inputMode="decimal"
                  value={edit[i.id]?.ref ?? ""}
                  placeholder={i.custo_referencia ? numero(precoPorKgOuUn(Number(i.custo_referencia), i.unidade)) : "—"}
                  onChange={(e) => setEdit((x) => ({ ...x, [i.id]: { ...x[i.id], ref: e.target.value } }))}
                  onBlur={() => void salvar(i)}
                  onKeyDown={(e) => e.key === "Enter" && void salvar(i)}
                  className={`${campoPequeno.replace("w-full", "w-16").replace("h-10", "h-8")} text-center`}
                />
              </label>
              {i.unidade === "g" && (
                <label className="flex items-center gap-1 text-xs text-[var(--brs-suave)]">
                  perda %
                  <input
                    aria-label={`Perda de ${i.nome} (%)`}
                    inputMode="decimal"
                    value={edit[i.id]?.perda ?? ""}
                    placeholder={numero(i.perda_pct)}
                    onChange={(e) => setEdit((x) => ({ ...x, [i.id]: { ...x[i.id], perda: e.target.value } }))}
                    onBlur={() => void salvar(i)}
                    onKeyDown={(e) => e.key === "Enter" && void salvar(i)}
                    className={`${campoPequeno.replace("w-full", "w-12").replace("h-10", "h-8")} text-center`}
                  />
                </label>
              )}
            </li>
          );
        })}
      </ul>
      <form
        className="flex flex-col gap-2 border-t border-[var(--brs-linha)] pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (nome.trim().length >= 2) void criar();
        }}
      >
        <p className="text-xs font-bold text-white">Cadastrar novo</p>
        <input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Picanha, cebola, guardanapo" className={campoPequeno} />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <select
            aria-label="Tipo"
            value={tipo}
            onChange={(e) => {
              const t = e.target.value as TipoInsumo;
              setTipo(t);
              setUnidade(t === "descartavel" ? "unidade" : "g");
            }}
            className={campoPequeno}
          >
            <option value="carne">Carne</option>
            <option value="ingrediente">Ingrediente</option>
            <option value="descartavel">Descartável</option>
          </select>
          <select aria-label="Unidade" value={unidade} onChange={(e) => setUnidade(e.target.value as "g" | "unidade")} className={campoPequeno}>
            <option value="g">Peso</option>
            <option value="unidade">Unidade</option>
          </select>
          <input aria-label="Preço de referência" inputMode="decimal" value={ref} onChange={(e) => setRef(e.target.value)} placeholder={unidade === "g" ? "R$/kg" : "R$/un"} className={campoPequeno} />
          <input aria-label="Perda (%)" inputMode="decimal" value={perda} onChange={(e) => setPerda(e.target.value)} placeholder="perda %" disabled={unidade !== "g"} className={campoPequeno} />
        </div>
        <button type="submit" disabled={nome.trim().length < 2 || g.enviando} className={botaoContorno}>
          <Plus className="size-4" /> Cadastrar
        </button>
      </form>
    </Cartao>
  );
}
