import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Plus, Save, Sparkles, Trash2 } from "lucide-react";
import { executar } from "@/modules/deu-sede/data/cliente";
import { lerDecimal, paraCampo } from "@/modules/deu-sede/domain/formatos";
import { DesenhoProduto } from "@/modules/braseiro/ilustracoes";
import type { ItemCardapio } from "@/modules/braseiro/cardapio";
import { CATEGORIAS_PREPARO, custoDoInsumo, custoDoItem, formatarQuantidade, margemDoPreco, precoPorKgOuUn, precoSugerido, type InsumoCusto, type TipoInsumo } from "@/modules/braseiro/custos";
import { botao, botaoContorno, campoPequeno, numero, real, ROTULO_TIPO, useDadosCustos, useGravar } from "@/modules/braseiro/gerenciarComum";
import { Cartao, Mensagens } from "@/modules/braseiro/gerenciarUi";

// RECEITAS E PREÇOS: quanto leva cada espetinho e acompanhamento, os custos
// extras, a margem e o preço sugerido (que pode ser trocado na mão).

const CHAVE_ESPETOS = "braseiro:espetos-por-dia";
const lerEspetosDia = () => {
  try {
    return Number(localStorage.getItem(CHAVE_ESPETOS)) || 50;
  } catch {
    return 50;
  }
};

export function ReceitasPrecos({ itens }: { itens: ItemCardapio[] }) {
  const { insumos, receitas, config, carregando, erro: erroDados } = useDadosCustos();
  const g = useGravar();
  const [espetosDia, setEspetosDia] = useState(lerEspetosDia);
  const [aberto, setAberto] = useState<string | null>(null);
  const doPreparo = useMemo(() => itens.filter((i) => CATEGORIAS_PREPARO.includes(i.categoria)), [itens]);

  useEffect(() => {
    try {
      localStorage.setItem(CHAVE_ESPETOS, String(espetosDia));
    } catch {
      /* sem armazenamento: só não lembra */
    }
  }, [espetosDia]);

  if (erroDados) return <Mensagens erro={erroDados} aviso={null} />;
  if (carregando) return <p className="py-8 text-center text-[var(--brs-suave)]">Carregando…</p>;

  return (
    <div>
      <Mensagens erro={g.erro} aviso={g.aviso} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-3">
          <p className="text-sm text-[var(--brs-suave)]">
            Toque no item para montar a receita (gramas de carne, ingredientes e descartáveis) e definir o preço. O preço sugerido usa a margem ao lado; você pode trocar na mão.
          </p>
          {doPreparo.map((item) => (
            <ItemReceita
              key={`${item.id}-${item.preco}`}
              item={item}
              aberto={aberto === item.id}
              aoAbrir={() => setAberto(aberto === item.id ? null : item.id)}
              insumos={insumos}
              receitas={receitas}
              config={config}
              espetosDia={espetosDia}
              g={g}
            />
          ))}
        </div>
        <div className="flex flex-col gap-4">
          <ConfigCustosCartao key={`${config.extra_por_espeto}-${config.carvao_por_dia}-${config.margem_pct}`} config={config} espetosDia={espetosDia} aoMudarEspetos={setEspetosDia} g={g} />
          <InsumosCartao insumos={insumos} g={g} />
        </div>
      </div>
    </div>
  );
}

type Gravador = ReturnType<typeof useGravar>;

function ItemReceita({
  item, aberto, aoAbrir, insumos, receitas, config, espetosDia, g,
}: {
  item: ItemCardapio; aberto: boolean; aoAbrir: () => void; insumos: InsumoCusto[];
  receitas: { item_id: string; insumo_id: string; quantidade: number }[];
  config: { extra_por_espeto: number; carvao_por_dia: number; margem_pct: number }; espetosDia: number; g: Gravador;
}) {
  const custo = custoDoItem(item, receitas, insumos, config, espetosDia);
  const sugerido = precoSugerido(custo.total, config.margem_pct);
  const linhas = receitas.filter((r) => r.item_id === item.id);
  const [preco, setPreco] = useState(paraCampo(item.preco, 2));
  const [novoInsumo, setNovoInsumo] = useState("");
  const [novaQtd, setNovaQtd] = useState("");
  const insNovo = insumos.find((i) => i.id === novoInsumo);
  const margem = margemDoPreco(item.preco, custo.total);

  async function adicionar() {
    const q = lerDecimal(novaQtd);
    if (!insNovo || !q || q <= 0) return;
    const ok = await g.gravar(() => executar("braseiro_salvar_receita", { item_id: item.id, insumo_id: insNovo.id, quantidade: q }), `${insNovo.nome} na receita de ${item.nome}.`);
    if (ok) {
      setNovoInsumo("");
      setNovaQtd("");
    }
  }
  async function salvarPreco(valor: number) {
    if (!(valor >= 0)) return;
    await g.gravar(() => executar("braseiro_definir_preco", { item_id: item.id, preco: valor }), `Preço de ${item.nome}: ${real(valor)}.`);
  }

  return (
    <article className={`rounded-2xl border bg-[var(--brs-carvao)] ${aberto ? "border-[var(--brs-vermelho)]" : "border-[var(--brs-linha)]"}`}>
      <button type="button" onClick={aoAbrir} aria-expanded={aberto} className="flex w-full items-center gap-3 p-3 text-left">
        <DesenhoProduto desenho={item.desenho} className="h-10 w-14 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-white">{item.nome}</p>
          <p className="text-xs text-[var(--brs-suave)]">
            custo {real(custo.total)} · vende {real(item.preco)} ·{" "}
            <span className={margem < config.margem_pct - 0.5 ? "text-[var(--brs-vermelho)]" : "text-emerald-400"}>margem {numero(margem, 0)}%</span>
            {custo.semReceita && <span className="text-[var(--brs-chama)]"> · sem receita</span>}
          </p>
        </div>
        <div className="hidden text-right sm:block">
          <p className="text-[10px] text-[var(--brs-suave)] uppercase">sugerido</p>
          <p className="font-black text-[var(--brs-chama)] tabular-nums">{sugerido && !custo.semReceita ? real(sugerido) : "—"}</p>
        </div>
        <ChevronDown className={`size-5 shrink-0 text-[var(--brs-suave)] transition-transform ${aberto ? "rotate-180" : ""}`} />
      </button>

      {aberto && (
        <div className="border-t border-[var(--brs-linha)] p-3">
          <p className="mb-2 text-xs font-bold tracking-wide text-[var(--brs-chama)] uppercase">Receita de 1 {item.categoria === "espetinhos" ? "espetinho" : "porção"}</p>
          {!linhas.length ? (
            <p className="mb-2 text-sm text-[var(--brs-suave)]">Ainda sem receita. Adicione a carne ou os ingredientes abaixo.</p>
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
                    <button
                      type="button"
                      aria-label={`Tirar ${ins.nome} da receita`}
                      onClick={() => void g.gravar(() => executar("braseiro_excluir_receita", { item_id: item.id, insumo_id: ins.id }), `${ins.nome} saiu da receita.`)}
                      className="flex size-8 items-center justify-center rounded-lg text-[var(--brs-suave)] hover:text-[var(--brs-vermelho)]"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="grid grid-cols-[minmax(0,1fr)_6rem_auto] items-end gap-2">
            <label className="text-xs text-[var(--brs-suave)]">
              Adicionar
              <select value={novoInsumo} onChange={(e) => setNovoInsumo(e.target.value)} className={`${campoPequeno} mt-1`}>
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
              <input inputMode="decimal" value={novaQtd} onChange={(e) => setNovaQtd(e.target.value)} placeholder={insNovo?.unidade === "unidade" ? "1" : "100"} className={`${campoPequeno} mt-1`} />
            </label>
            <button type="button" onClick={() => void adicionar()} disabled={!insNovo || !lerDecimal(novaQtd) || g.enviando} aria-label="Adicionar à receita" className={`${botaoContorno} h-10 px-3`}>
              <Plus className="size-4" />
            </button>
          </div>

          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 rounded-xl bg-[var(--brs-preto)]/60 p-3 text-xs sm:grid-cols-4">
            <Custo rotulo="Receita" valor={real(custo.insumos)} />
            <Custo rotulo="Palito/tempero" valor={real(custo.extra)} />
            <Custo rotulo={`Carvão (÷${espetosDia})`} valor={real(custo.carvao)} />
            <Custo rotulo="Custo total" valor={real(custo.total)} forte />
          </dl>

          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="text-xs text-[var(--brs-suave)]">
              Preço de venda (R$)
              <input inputMode="decimal" value={preco} onChange={(e) => setPreco(e.target.value)} className={`${campoPequeno.replace("w-full", "w-28")} mt-1`} />
            </label>
            <button type="button" onClick={() => void salvarPreco(lerDecimal(preco) ?? NaN)} disabled={g.enviando || lerDecimal(preco) === item.preco} className={botaoContorno}>
              <Save className="size-4" /> Salvar preço
            </button>
            {sugerido > 0 && !custo.semReceita && (
              <button
                type="button"
                onClick={() => {
                  setPreco(paraCampo(sugerido, 2));
                  void salvarPreco(sugerido);
                }}
                disabled={g.enviando || sugerido === item.preco}
                className={botao + " h-10"}
              >
                <Sparkles className="size-4" /> Usar sugerido {real(sugerido)}
              </button>
            )}
          </div>
          {(lerDecimal(preco) ?? 0) > 0 && (
            <p className="mt-2 text-xs text-[var(--brs-suave)]">
              Com {real(lerDecimal(preco) ?? 0)} você lucra {real((lerDecimal(preco) ?? 0) - custo.total)} por unidade (margem {numero(margemDoPreco(lerDecimal(preco) ?? 0, custo.total), 0)}%).
            </p>
          )}
        </div>
      )}
    </article>
  );
}

function Custo({ rotulo, valor, forte }: { rotulo: string; valor: string; forte?: boolean }) {
  return (
    <div>
      <dt className="text-[var(--brs-suave)]">{rotulo}</dt>
      <dd className={`tabular-nums ${forte ? "font-black text-[var(--brs-chama)]" : "font-semibold text-white"}`}>{valor}</dd>
    </div>
  );
}

function ConfigCustosCartao({
  config, espetosDia, aoMudarEspetos, g,
}: { config: { extra_por_espeto: number; carvao_por_dia: number; margem_pct: number }; espetosDia: number; aoMudarEspetos: (n: number) => void; g: Gravador }) {
  const [extra, setExtra] = useState(paraCampo(config.extra_por_espeto, 2));
  const [carvao, setCarvao] = useState(paraCampo(config.carvao_por_dia, 2));
  const [margem, setMargem] = useState(paraCampo(config.margem_pct));
  const m = lerDecimal(margem) ?? 0;
  return (
    <Cartao titulo="Custos extras e margem">
      <div className="flex flex-col gap-3">
        <label className="text-xs text-[var(--brs-suave)]">
          Palito, tempero e embalagem, por espeto (R$)
          <input inputMode="decimal" value={extra} onChange={(e) => setExtra(e.target.value)} className={`${campoPequeno} mt-1`} />
        </label>
        <label className="text-xs text-[var(--brs-suave)]">
          Carvão por dia (R$)
          <input inputMode="decimal" value={carvao} onChange={(e) => setCarvao(e.target.value)} className={`${campoPequeno} mt-1`} />
        </label>
        <label className="text-xs text-[var(--brs-suave)]">
          Margem desejada (% do preço)
          <input inputMode="decimal" value={margem} onChange={(e) => setMargem(e.target.value)} className={`${campoPequeno} mt-1`} />
        </label>
        {m > 0 && m < 100 && (
          <p className="text-xs text-[var(--brs-suave)]">
            Exemplo: custo de R$ 4,00 com margem de {numero(m, 1)}% → preço {real(precoSugerido(4, m))}.
          </p>
        )}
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
          Para a conta desta tela: quantos espetinhos você faz num dia normal?
          <input inputMode="numeric" value={espetosDia} onChange={(e) => aoMudarEspetos(Math.max(Number(e.target.value.replace(/\D/g, "")) || 1, 1))} className={`${campoPequeno} mt-1`} />
          <span className="mt-1 block">No preparo do dia, o carvão é dividido pelo que você vai preparar de verdade.</span>
        </label>
      </div>
    </Cartao>
  );
}

function InsumosCartao({ insumos, g }: { insumos: InsumoCusto[]; g: Gravador }) {
  const [nome, setNome] = useState("");
  const [tipo, setTipo] = useState<TipoInsumo>("carne");
  const [unidade, setUnidade] = useState<"g" | "unidade">("g");
  const [perda, setPerda] = useState("");
  const [perdas, setPerdas] = useState<Record<string, string>>({});

  async function criar() {
    const ok = await g.gravar(
      () => executar("braseiro_salvar_insumo", { nome: nome.trim(), tipo, unidade, minimo: 0, perda_pct: lerDecimal(perda) ?? 0, chave_idempotencia: crypto.randomUUID() }),
      `${nome.trim()} cadastrado.`,
    );
    if (ok) {
      setNome("");
      setPerda("");
    }
  }
  async function salvarPerda(i: InsumoCusto) {
    const v = lerDecimal(perdas[i.id]);
    if (v === null || Number.isNaN(v) || v === i.perda_pct) return;
    const ok = await g.gravar(() => executar("braseiro_salvar_insumo", { id: i.id, nome: i.nome, tipo: i.tipo, unidade: i.unidade, minimo: i.minimo, perda_pct: v }), `Perda de ${i.nome}: ${numero(v)}%.`);
    if (ok) setPerdas((p) => ({ ...p, [i.id]: "" }));
  }

  return (
    <Cartao titulo="Carnes, ingredientes e descartáveis" subtitulo="Preço é o último pago (por kg útil, já sem a perda).">
      {!insumos.length ? (
        <p className="mb-3 text-sm text-[var(--brs-suave)]">Nenhum cadastrado ainda.</p>
      ) : (
        <ul className="mb-3 divide-y divide-[var(--brs-linha)]">
          {insumos.map((i) => {
            const c = custoDoInsumo(i);
            return (
              <li key={i.id} className="flex items-center gap-2 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-white">{i.nome}</p>
                  <p className="text-xs text-[var(--brs-suave)]">
                    {ROTULO_TIPO[i.tipo] ?? i.tipo} · {c === null ? "sem compra" : `${real(precoPorKgOuUn(c, i.unidade))}/${i.unidade === "g" ? "kg" : "un"}`}
                  </p>
                </div>
                {i.unidade === "g" && (
                  <label className="flex items-center gap-1 text-xs text-[var(--brs-suave)]">
                    perda
                    <input
                      aria-label={`Perda de ${i.nome} (%)`}
                      inputMode="decimal"
                      value={perdas[i.id] ?? ""}
                      placeholder={numero(i.perda_pct)}
                      onChange={(e) => setPerdas((p) => ({ ...p, [i.id]: e.target.value }))}
                      onBlur={() => void salvarPerda(i)}
                      onKeyDown={(e) => e.key === "Enter" && void salvarPerda(i)}
                      className={`${campoPequeno.replace("w-full", "w-14").replace("h-10", "h-8")} text-center`}
                    />
                    %
                  </label>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <form
        className="flex flex-col gap-2 border-t border-[var(--brs-linha)] pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (nome.trim().length >= 2) void criar();
        }}
      >
        <p className="text-xs font-bold text-white">Cadastrar novo</p>
        <input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Alcatra, farinha, palito" className={campoPequeno} />
        <div className="grid grid-cols-3 gap-2">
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
          <input aria-label="Perda (%)" inputMode="decimal" value={perda} onChange={(e) => setPerda(e.target.value)} placeholder="perda %" disabled={unidade !== "g"} className={campoPequeno} />
        </div>
        <button type="submit" disabled={nome.trim().length < 2 || g.enviando} className={botaoContorno}>
          <Plus className="size-4" /> Cadastrar
        </button>
      </form>
    </Cartao>
  );
}
