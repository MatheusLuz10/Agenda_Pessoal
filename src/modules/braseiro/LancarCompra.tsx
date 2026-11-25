import { useMemo, useState } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { contemBusca, lerDecimal } from "@/modules/deu-sede/domain/formatos";
import { BuscaBr, NadaEncontrado } from "@/modules/braseiro/gerenciarUi";

// LANÇAR COMPRA do Braseiro: várias carnes (e outros insumos) de uma vez,
// cada uma com o peso e o valor pago. Usa as funções do Braseiro que já
// existiam (braseiro_registrar_compra e braseiro_salvar_insumo): a compra
// entra no estoque do Braseiro e o custo passa a ser o preço pago.
// Não mexe em nada da DEU SEDE!.

interface Insumo {
  id: string;
  nome: string;
  tipo: "carne" | "descartavel" | "ingrediente";
  unidade: "g" | "unidade";
  saldo: number;
}

interface Compra {
  id: string;
  insumo_nome: string;
  unidade: string;
  quantidade: number;
  valor_total: number;
  fornecedor: string;
  comprado_em: string;
}

const NOVA = "__nova__";

interface Linha {
  chave: string;
  insumo: string;
  nomeNovo: string;
  quantidade: string;
  valor: string;
}

const nova = (): Linha => ({ chave: crypto.randomUUID(), insumo: "", nomeNovo: "", quantidade: "", valor: "" });
const real = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const campo = "h-11 w-full rounded-lg border border-[var(--brs-linha)] bg-[var(--brs-preto)] px-3 text-sm text-white placeholder:text-[var(--brs-suave)] focus:border-[var(--brs-vermelho)] focus:outline-none";

export function LancarCompra() {
  const estoque = useConsulta<Insumo[]>("braseiro_estoque");
  const painel = useConsulta<{ ultimas_compras?: Compra[] }>("braseiro_painel", { dias: 7 });
  const [busca, setBusca] = useState("");
  const [linhas, setLinhas] = useState<Linha[]>([nova(), nova(), nova()]);
  const [fornecedor, setFornecedor] = useState("");
  const [obs, setObs] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const todos = useMemo(() => (Array.isArray(estoque.dados) ? estoque.dados : []), [estoque.dados]);
  // todos os insumos cadastrados (carnes primeiro); a busca filtra a lista de cada linha
  const grupos = useMemo(
    () =>
      (["carne", "ingrediente", "descartavel"] as const)
        .map((tipo) => ({ tipo, lista: todos.filter((i) => i.tipo === tipo && contemBusca(busca, i.nome)).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")) }))
        .filter((g) => g.lista.length),
    [todos, busca],
  );
  const recentes = (painel.dados?.ultimas_compras ?? []).filter((c) => contemBusca(busca, c.insumo_nome, c.fornecedor));
  const unidadeDe = (l: Linha) => (l.insumo === NOVA ? "g" : (todos.find((i) => i.id === l.insumo)?.unidade ?? "g"));
  const mudar = (chave: string, c: Partial<Linha>) => setLinhas((ls) => ls.map((l) => (l.chave === chave ? { ...l, ...c } : l)));
  const usadas = linhas.filter((l) => l.insumo);
  const totalValor = usadas.reduce((s, l) => s + (lerDecimal(l.valor) ?? 0), 0);
  const totalKg = usadas.filter((l) => unidadeDe(l) === "g").reduce((s, l) => s + (lerDecimal(l.quantidade) ?? 0), 0);

  async function salvar() {
    setErro(null);
    setAviso(null);
    if (!usadas.length) return setErro("Escolha ao menos uma carne.");
    for (const l of usadas) {
      const q = lerDecimal(l.quantidade);
      const v = lerDecimal(l.valor);
      const nome = l.insumo === NOVA ? l.nomeNovo.trim() : todos.find((i) => i.id === l.insumo)?.nome;
      if (l.insumo === NOVA && (l.nomeNovo.trim().length < 2)) return setErro("Escreva o nome da carne nova.");
      if (q === null || Number.isNaN(q) || q <= 0) return setErro(`Informe o peso/quantidade de "${nome}".`);
      if (v === null || Number.isNaN(v) || v < 0) return setErro(`Informe o valor pago em "${nome}".`);
    }
    setSalvando(true);
    let feitas = 0;
    const enviadas = new Set<string>();
    try {
      for (const l of usadas) {
        let id = l.insumo;
        if (id === NOVA) {
          // carne que ainda não estava cadastrada no Braseiro
          const criado = await executar<{ id: string }>("braseiro_salvar_insumo", { nome: l.nomeNovo.trim(), tipo: "carne", unidade: "g", minimo: 0, chave_idempotencia: l.chave });
          id = criado.id;
          mudar(l.chave, { insumo: id, nomeNovo: "" });
        }
        const un = id === NOVA ? "g" : (todos.find((i) => i.id === id)?.unidade ?? "g");
        const q = lerDecimal(l.quantidade) ?? 0;
        await executar("braseiro_registrar_compra", {
          insumo_id: id,
          // carne é guardada em gramas: o peso digitado é em kg
          quantidade: un === "g" ? Math.round(q * 1000 * 1000) / 1000 : q,
          valor_total: lerDecimal(l.valor) ?? 0,
          fornecedor: fornecedor.trim(),
          observacoes: obs.trim(),
          chave_idempotencia: l.chave,
        });
        feitas++;
        enviadas.add(l.chave);
      }
      setAviso(`${feitas} ${feitas === 1 ? "compra lançada" : "compras lançadas"} (${real(totalValor)}). Já entraram no estoque do Braseiro.`);
      setLinhas([nova(), nova(), nova()]);
      setObs("");
    } catch (e) {
      setErro(`${feitas ? `${feitas} lançadas antes do erro. ` : ""}${(e as Error).message}`);
      // tira da tela as que já foram (tentar de novo não duplica: cada linha tem a sua chave)
      setLinhas((ls) => {
        const resto = ls.filter((l) => !enviadas.has(l.chave));
        return resto.length ? resto : [nova()];
      });
    } finally {
      setSalvando(false);
    }
  }

  return (
    <section className="mx-auto grid max-w-5xl gap-4 pb-10">
      <div>
        <h2 className="text-xl font-black text-white">Lançar compra</h2>
        <p className="text-sm text-[var(--brs-suave)]">As carnes que você comprou: peso (kg) e quanto pagou. Entram no estoque do Braseiro e o custo dos espetos passa a usar esse preço.</p>
      </div>

      <div className="grid gap-3 rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-bold text-white">O que comprou</p>
          <BuscaBr valor={busca} aoMudar={setBusca} placeholder="Pesquisar carne ou insumo" className="w-full sm:w-72" />
        </div>
        {busca.trim() && !grupos.length && <p className="text-sm text-[var(--brs-suave)]">Nenhum insumo com “{busca.trim()}”. Escolha “+ Carne nova” para cadastrar.</p>}
        <ul className="grid gap-2">
          {linhas.map((l, n) => {
            const un = unidadeDe(l);
            const q = lerDecimal(l.quantidade);
            const v = lerDecimal(l.valor);
            const porKg = q && v !== null && q > 0 ? v / q : null;
            return (
              <li key={l.chave} className="grid gap-2 rounded-lg border border-[var(--brs-linha)] bg-[var(--brs-preto)]/50 p-2 sm:grid-cols-[minmax(0,1fr)_7rem_8rem_auto] sm:items-end">
                <label className="text-xs text-[var(--brs-suave)]">
                  {n + 1}. Carne ou insumo
                  <select className={campo + " mt-1"} value={l.insumo} onChange={(e) => mudar(l.chave, { insumo: e.target.value })}>
                    <option value="">Escolha…</option>
                    {/* o escolhido continua na lista mesmo fora da busca */}
                    {l.insumo && l.insumo !== NOVA && !grupos.some((g) => g.lista.some((i) => i.id === l.insumo)) && (
                      <option value={l.insumo}>{todos.find((i) => i.id === l.insumo)?.nome ?? "…"}</option>
                    )}
                    {grupos.map((g) => (
                      <optgroup key={g.tipo} label={g.tipo === "carne" ? "Carnes" : g.tipo === "ingrediente" ? "Ingredientes" : "Descartáveis"}>
                        {g.lista.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.nome}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                    <option value={NOVA}>+ Carne nova (não está na lista)</option>
                  </select>
                  {l.insumo === NOVA && <input className={campo + " mt-2"} placeholder="Nome da carne (ex.: Acém)" maxLength={100} value={l.nomeNovo} onChange={(e) => mudar(l.chave, { nomeNovo: e.target.value })} />}
                </label>
                <label className="text-xs text-[var(--brs-suave)]">
                  {un === "g" ? "Peso (kg)" : "Quantidade (un)"}
                  <input className={campo + " mt-1"} inputMode="decimal" placeholder={un === "g" ? "Ex.: 5" : "Ex.: 20"} value={l.quantidade} onChange={(e) => mudar(l.chave, { quantidade: e.target.value })} />
                </label>
                <label className="text-xs text-[var(--brs-suave)]">
                  Valor pago (R$)
                  <input className={campo + " mt-1"} inputMode="decimal" placeholder="Ex.: 189,90" value={l.valor} onChange={(e) => mudar(l.chave, { valor: e.target.value })} />
                </label>
                <div className="flex items-center justify-between gap-2 sm:flex-col sm:items-end">
                  <span className="text-xs text-[var(--brs-chama)] tabular-nums">{porKg !== null ? `${real(porKg)}/${un === "g" ? "kg" : "un"}` : ""}</span>
                  <button type="button" aria-label={`Tirar a linha ${n + 1}`} disabled={linhas.length <= 1} onClick={() => setLinhas((ls) => ls.filter((x) => x.chave !== l.chave))} className="flex size-10 items-center justify-center rounded-lg text-[var(--brs-suave)] hover:text-white disabled:opacity-30">
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        <button type="button" onClick={() => setLinhas((ls) => [...ls, nova()])} className="flex h-10 items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--brs-linha)] text-sm font-semibold text-[var(--brs-chama)] hover:border-[var(--brs-brasa)]">
          <Plus className="size-4" /> Mais uma carne
        </button>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs text-[var(--brs-suave)]">
            Onde comprou (opcional)
            <input className={campo + " mt-1"} placeholder="Ex.: Açougue Central" value={fornecedor} onChange={(e) => setFornecedor(e.target.value)} />
          </label>
          <label className="text-xs text-[var(--brs-suave)]">
            Observação (opcional)
            <input className={campo + " mt-1"} value={obs} onChange={(e) => setObs(e.target.value)} />
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--brs-linha)] pt-3">
          <p className="text-sm text-white">
            {usadas.length} {usadas.length === 1 ? "item" : "itens"} · {totalKg.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} kg · <strong className="text-[var(--brs-chama)]">{real(totalValor)}</strong>
          </p>
          <button type="button" disabled={salvando || !usadas.length} onClick={() => void salvar()} className="flex h-11 items-center gap-2 rounded-xl bg-[var(--brs-vermelho)] px-5 text-sm font-bold text-white disabled:opacity-50">
            <Save className="size-4" /> {salvando ? "Lançando…" : "Lançar compra"}
          </button>
        </div>
        {erro && <p role="alert" className="rounded-xl border border-[var(--brs-vermelho)]/60 bg-[var(--brs-vermelho)]/10 p-3 text-sm text-white">{erro}</p>}
        {aviso && <p role="status" className="rounded-xl border border-[var(--brs-brasa)]/50 bg-[var(--brs-brasa)]/10 p-3 text-sm text-[var(--brs-chama)]">{aviso}</p>}
      </div>

      <div className="rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4">
        <h3 className="mb-2 font-bold text-white">Compras dos últimos 7 dias</h3>
        {!(painel.dados?.ultimas_compras ?? []).length ? (
          <p className="text-sm text-[var(--brs-suave)]">Nenhuma compra lançada.</p>
        ) : !recentes.length ? (
          <NadaEncontrado busca={busca} />
        ) : (
          <ul className="divide-y divide-[var(--brs-linha)]">
            {recentes.map((c) => (
              <li key={c.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                <span className="text-white">
                  {c.insumo_nome} · {c.unidade === "g" ? `${(Number(c.quantidade) / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 3 })} kg` : `${Number(c.quantidade)} un`}
                  <span className="block text-xs text-[var(--brs-suave)]">
                    {c.fornecedor || "Sem fornecedor"} · {new Date(c.comprado_em).toLocaleDateString("pt-BR")}
                  </span>
                </span>
                <strong className="text-[var(--brs-chama)]">{real(Number(c.valor_total))}</strong>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
