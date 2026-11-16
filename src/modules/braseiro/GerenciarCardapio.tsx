import { useEffect, useState, type ReactNode } from "react";
import { Lock, Pencil, Plus, Trash2, X } from "lucide-react";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import type { ProdutoPdv } from "@/modules/deu-sede/data/tipos";
import { useSenha } from "@/modules/deu-sede/senha";
import { lerDecimal, paraCampo } from "@/modules/deu-sede/domain/formatos";
import { DesenhoProduto, type Desenho } from "@/modules/braseiro/ilustracoes";
import { CATEGORIAS, DESENHO_PADRAO, DESENHOS, descreverComposicao, real, ROTULO_GRUPO, type Categoria, type GrupoFormato, type ItemCardapio, type ParteCombo } from "@/modules/braseiro/cardapio";

// "Gerenciar" do BRASEIRO: cadastrar, alterar, marcar esgotado e apagar
// itens do cardápio. A aba só abre com a senha do ADM, e cada gravação
// confere de novo (a liberação vale 10 minutos).

interface Rascunho {
  id?: string;
  nome: string;
  descricao: string;
  categoria: Categoria;
  preco: string;
  desenho: Desenho;
  esgotado: boolean;
  produto_estoque_id: string;
  unidades_estoque: string;
  formatos: boolean;
  preco_simples: string;
  preco_jantinha: string;
  preco_coberto: string;
  composicao: ParteCombo[];
}

const vazio = (categoria: Categoria = "espetinhos"): Rascunho => ({
  nome: "",
  descricao: "",
  categoria,
  preco: "",
  desenho: DESENHO_PADRAO[categoria],
  esgotado: false,
  produto_estoque_id: "",
  unidades_estoque: "1",
  formatos: categoria === "espetinhos",
  preco_simples: "",
  preco_jantinha: "",
  preco_coberto: "",
  composicao: categoria === "combos" ? [{ tipo: "espeto", formato: "jantinha", quantidade: 1 }] : [],
});

const doItem = (i: ItemCardapio): Rascunho => ({
  id: i.id,
  nome: i.nome,
  descricao: i.descricao,
  categoria: i.categoria,
  preco: paraCampo(Number(i.preco), 2),
  desenho: i.desenho,
  esgotado: i.esgotado,
  produto_estoque_id: i.produto_estoque_id ?? "",
  unidades_estoque: String(i.unidades_estoque ?? 1),
  formatos: !!i.formatos,
  preco_simples: i.preco_simples === null || i.preco_simples === undefined ? "" : paraCampo(Number(i.preco_simples), 2),
  preco_jantinha: i.preco_jantinha === null || i.preco_jantinha === undefined ? "" : paraCampo(Number(i.preco_jantinha), 2),
  preco_coberto: i.preco_coberto === null || i.preco_coberto === undefined ? "" : paraCampo(Number(i.preco_coberto), 2),
  composicao: i.composicao ?? [],
});

/** Rascunho -> o que o banco recebe (preços em número; vazio = não vende nesse formato). */
function paraEnvio(r: Rascunho, preco: number) {
  const num = (t: string) => {
    const v = lerDecimal(t);
    return v === null || Number.isNaN(v) ? null : v;
  };
  const formatos = r.categoria === "espetinhos" && r.formatos;
  return {
    id: r.id,
    nome: r.nome.trim(),
    descricao: r.descricao.trim(),
    categoria: r.categoria,
    preco,
    desenho: r.desenho,
    esgotado: r.esgotado,
    produto_estoque_id: r.produto_estoque_id || null,
    unidades_estoque: Number(r.unidades_estoque) || 1,
    formatos,
    preco_simples: formatos ? num(r.preco_simples) : null,
    preco_jantinha: formatos ? num(r.preco_jantinha) : null,
    preco_coberto: formatos ? num(r.preco_coberto) : null,
    composicao: r.categoria === "combos" ? r.composicao : [],
  };
}

const campo =
  "h-11 w-full rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-preto)] px-3 text-white placeholder:text-[var(--brs-suave)] focus:border-[var(--brs-vermelho)] focus:outline-none";

export function GerenciarCardapio({ itens }: { itens: ItemCardapio[] }) {
  const { pedirSenha, bloquear } = useSenha();
  const { dados: produtosEstoque } = useConsulta<ProdutoPdv[]>("pdv_produtos");
  const [form, setForm] = useState<Rascunho | null>(null);
  const [apagando, setApagando] = useState<ItemCardapio | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  // toda gravação confere a senha de novo (e renova os 10 minutos)
  async function gravar(acao: () => Promise<unknown>, sucesso: string) {
    if (enviando) return false;
    if (!(await pedirSenha("braseiro"))) return false;
    setEnviando(true);
    setErro(null);
    try {
      await acao();
      setAviso(sucesso);
      setTimeout(() => setAviso(null), 3000);
      return true;
    } catch (e) {
      setErro((e as Error).message);
      return false;
    } finally {
      setEnviando(false);
    }
  }

  async function salvar() {
    if (!form) return;
    const preco = lerDecimal(form.preco);
    if (form.nome.trim().length < 2) return setErro("Informe o nome do item.");
    if (preco === null || Number.isNaN(preco) || preco < 0) return setErro("Informe o preço (ex.: 9,50).");
    const ok = await gravar(
      () => executar("braseiro_salvar_item", paraEnvio(form, preco)),
      form.id ? `${form.nome.trim()} alterado.` : `${form.nome.trim()} cadastrado.`,
    );
    if (ok) setForm(null);
  }

  const alternarEsgotado = (i: ItemCardapio) =>
    gravar(
      () => executar("braseiro_salvar_item", { ...paraEnvio(doItem(i), Number(i.preco)), esgotado: !i.esgotado }),
      i.esgotado ? `${i.nome} voltou ao cardápio.` : `${i.nome} marcado como esgotado.`,
    );

  async function apagar() {
    if (!apagando) return;
    const ok = await gravar(() => executar("braseiro_excluir_item", { id: apagando.id }), `${apagando.nome} apagado do cardápio.`);
    if (ok) setApagando(null);
  }

  return (
    <section className="mx-auto max-w-3xl">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-white">Gerenciar cardápio</h2>
          <p className="text-sm text-[var(--brs-suave)]">
            {itens.length} {itens.length === 1 ? "item" : "itens"} · as mudanças aparecem no cardápio de todos os aparelhos.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              setErro(null);
              setForm(vazio());
            }}
            className="flex h-10 items-center gap-1.5 rounded-xl bg-[var(--brs-vermelho)] px-4 text-sm font-bold text-white hover:bg-[var(--brs-vermelho-escuro)]"
          >
            <Plus className="size-4" /> Novo item
          </button>
          <button
            type="button"
            onClick={bloquear}
            title="Fecha o gerenciar até digitar a senha de novo"
            className="flex h-10 items-center gap-1.5 rounded-xl border border-[var(--brs-linha)] px-3 text-sm font-semibold text-[var(--brs-suave)] hover:text-white"
          >
            <Lock className="size-4" /> Bloquear
          </button>
        </div>
      </div>

      {aviso && (
        <p role="status" className="mb-3 rounded-xl border border-[var(--brs-brasa)]/50 bg-[var(--brs-brasa)]/10 px-4 py-2.5 text-sm font-semibold text-[var(--brs-chama)]">
          {aviso}
        </p>
      )}
      {erro && !form && !apagando && <Erro texto={erro} />}

      {CATEGORIAS.map((c) => {
        const daCategoria = itens.filter((i) => i.categoria === c.valor);
        return (
          <div key={c.valor} className="mb-5">
            <h3 className="mb-2 text-sm font-bold tracking-wide text-[var(--brs-chama)] uppercase">
              {c.rotulo} <span className="font-normal text-[var(--brs-suave)]">({daCategoria.length})</span>
            </h3>
            {c.valor === "bebidas" && (
              <p className="mb-2 rounded-xl border border-[var(--brs-chama)]/40 bg-[var(--brs-chama)]/10 px-4 py-2.5 text-sm text-[var(--brs-chama)]">
                O PDV do churrasquinho vende as bebidas direto do <strong>estoque da DEU SEDE!</strong> (preço e saldo de lá), e o valor vai para a DEU SEDE!.
                As bebidas desta lista não aparecem mais no PDV; cadastre e mude o preço das bebidas no ADM - DEU SEDE! (Produtos).
              </p>
            )}
            {daCategoria.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[var(--brs-linha)] px-4 py-3 text-sm text-[var(--brs-suave)]">Nenhum item nesta categoria.</p>
            ) : (
              <ul className="divide-y divide-[var(--brs-linha)] rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)]">
                {daCategoria.map((i) => (
                  <li key={i.id} className={`flex flex-wrap items-center gap-3 p-3 ${i.esgotado ? "opacity-70" : ""}`}>
                    <DesenhoProduto desenho={i.desenho} className="h-auto w-16 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold break-words text-white">
                        {i.nome} {i.esgotado && <span className="ml-1 rounded-full px-2 py-0.5 text-xs font-bold text-[var(--brs-vermelho)] ring-1 ring-[var(--brs-vermelho)]">Esgotado</span>}
                      </p>
                      {i.descricao && <p className="text-sm break-words text-[var(--brs-suave)]">{i.descricao}</p>}
                      {i.categoria === "combos" && !!i.composicao?.length && <p className="text-xs text-[var(--brs-chama)]">{descreverComposicao(i.composicao, itens)}</p>}
                      {i.formatos && (
                        <p className="text-xs text-[var(--brs-suave)] tabular-nums">
                          simples {fmt(i.preco_simples)} · jantinha {fmt(i.preco_jantinha)} · coberto {fmt(i.preco_coberto)}
                        </p>
                      )}
                    </div>
                    <span className="font-black text-[var(--brs-chama)] tabular-nums">
                      {i.formatos && <span className="mr-1 text-xs font-semibold text-[var(--brs-suave)]">só o espeto</span>}
                      {real(Number(i.preco))}
                    </span>
                    <div className="flex w-full justify-end gap-1.5 sm:w-auto">
                      <button
                        type="button"
                        onClick={() => void alternarEsgotado(i)}
                        disabled={enviando}
                        className="h-9 rounded-lg border border-[var(--brs-linha)] px-3 text-xs font-semibold text-[var(--brs-suave)] hover:text-white disabled:opacity-50"
                      >
                        {i.esgotado ? "Voltou" : "Esgotou"}
                      </button>
                      <button
                        type="button"
                        aria-label={`Editar ${i.nome}`}
                        onClick={() => {
                          setErro(null);
                          setForm(doItem(i));
                        }}
                        className="flex h-9 items-center gap-1 rounded-lg border border-[var(--brs-linha)] px-3 text-xs font-semibold text-white hover:border-[var(--brs-vermelho)]"
                      >
                        <Pencil className="size-3.5" /> Editar
                      </button>
                      <button
                        type="button"
                        aria-label={`Apagar ${i.nome}`}
                        onClick={() => {
                          setErro(null);
                          setApagando(i);
                        }}
                        className="flex size-9 items-center justify-center rounded-lg text-[var(--brs-suave)] hover:text-[var(--brs-vermelho)]"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}

      {form && (
        <Janela titulo={form.id ? "Editar item" : "Novo item"} aoFechar={() => !enviando && setForm(null)}>
          <form
            noValidate
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void salvar();
            }}
          >
            <Rotulo texto="Nome">
              {(id) => <input id={id} className={campo} value={form.nome} maxLength={80} autoFocus onChange={(e) => setForm({ ...form, nome: e.target.value })} />}
            </Rotulo>
            <Rotulo texto="Descrição (opcional)">
              {(id) => (
                <input id={id} className={campo} value={form.descricao} maxLength={200} placeholder="Ex.: Alcatra temperada no sal grosso" onChange={(e) => setForm({ ...form, descricao: e.target.value })} />
              )}
            </Rotulo>
            <div className="grid grid-cols-2 gap-3">
              <Rotulo texto="Categoria">
                {(id) => (
                  <select
                    id={id}
                    className={campo}
                    value={form.categoria}
                    onChange={(e) => {
                      const categoria = e.target.value as Categoria;
                      // item novo: o desenho acompanha a categoria
                      setForm({ ...form, categoria, desenho: form.id ? form.desenho : DESENHO_PADRAO[categoria] });
                    }}
                  >
                    {CATEGORIAS.map((c) => (
                      <option key={c.valor} value={c.valor}>
                        {c.rotulo}
                      </option>
                    ))}
                  </select>
                )}
              </Rotulo>
              <Rotulo texto={form.categoria === "espetinhos" && form.formatos ? "Só o espeto (R$)" : "Preço (R$)"}>
                {(id) => <input id={id} className={campo} inputMode="decimal" placeholder="Ex.: 9,50" value={form.preco} onChange={(e) => setForm({ ...form, preco: e.target.value })} />}
              </Rotulo>
            </div>
            {form.categoria === "espetinhos" && (
              <div className="rounded-xl border border-[var(--brs-linha)] p-3">
                <label className="flex min-h-10 cursor-pointer items-center gap-3 text-sm font-semibold text-white">
                  <input type="checkbox" className="size-5 accent-[var(--brs-vermelho)]" checked={form.formatos} onChange={(e) => setForm({ ...form, formatos: e.target.checked })} />
                  Vende em formatos (simples, jantinha, coberto)
                </label>
                {form.formatos && (
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {(
                      [
                        ["preco_simples", "Simples"],
                        ["preco_jantinha", "Jantinha"],
                        ["preco_coberto", "Coberto"],
                      ] as const
                    ).map(([k, rot]) => (
                      <Rotulo key={k} texto={`${rot} (R$)`}>
                        {(id) => <input id={id} className={campo} inputMode="decimal" placeholder="—" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />}
                      </Rotulo>
                    ))}
                  </div>
                )}
              </div>
            )}
            {form.categoria === "combos" && <EditorCombo partes={form.composicao} itens={itens} aoMudar={(composicao) => setForm({ ...form, composicao })} />}
            <Rotulo texto="Desenho">
              {(id) => (
                <div className="flex items-center gap-3">
                  <select id={id} className={campo} value={form.desenho} onChange={(e) => setForm({ ...form, desenho: e.target.value as Desenho })}>
                    {DESENHOS.map((d) => (
                      <option key={d.valor} value={d.valor}>
                        {d.rotulo}
                      </option>
                    ))}
                  </select>
                  <DesenhoProduto desenho={form.desenho} className="h-auto w-24 shrink-0" />
                </div>
              )}
            </Rotulo>
            <div className="grid grid-cols-[1fr_8rem] gap-3">
              <Rotulo texto="Produto do estoque DEU SEDE (opcional)">
                {(id) => (
                  <select id={id} className={campo} value={form.produto_estoque_id} onChange={(e) => setForm({ ...form, produto_estoque_id: e.target.value })}>
                    <option value="">Sem baixa no estoque</option>
                    {(produtosEstoque ?? []).map((p) => <option key={p.produto_id} value={p.produto_id}>{p.nome} · saldo {p.saldo_unidades}</option>)}
                  </select>
                )}
              </Rotulo>
              <Rotulo texto="Unidades">
                {(id) => <input id={id} className={campo} type="number" min="0.001" step="0.001" value={form.unidades_estoque} onChange={(e) => setForm({ ...form, unidades_estoque: e.target.value })} />}
              </Rotulo>
            </div>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold text-white">
              <input type="checkbox" className="size-5 accent-[var(--brs-vermelho)]" checked={form.esgotado} onChange={(e) => setForm({ ...form, esgotado: e.target.checked })} />
              Esgotado (aparece no cardápio, mas não dá para pedir)
            </label>
            {erro && <Erro texto={erro} />}
            <div className="mt-1 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setForm(null)} disabled={enviando} className="h-11 rounded-xl border border-[var(--brs-linha)] px-5 text-sm font-semibold text-[var(--brs-suave)] hover:text-white">
                Cancelar
              </button>
              <button type="submit" disabled={enviando} className="h-11 rounded-xl bg-[var(--brs-vermelho)] px-5 text-sm font-bold text-white hover:bg-[var(--brs-vermelho-escuro)] disabled:opacity-60">
                {enviando ? "Salvando…" : form.id ? "Salvar alterações" : "Cadastrar item"}
              </button>
            </div>
          </form>
        </Janela>
      )}

      {apagando && (
        <Janela titulo="Apagar item?" aoFechar={() => !enviando && setApagando(null)}>
          <p className="text-white">
            <strong>{apagando.nome}</strong> sai do cardápio de todos os aparelhos.
          </p>
          {erro && (
            <div className="mt-3">
              <Erro texto={erro} />
            </div>
          )}
          <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => setApagando(null)} disabled={enviando} className="h-11 rounded-xl border border-[var(--brs-linha)] px-5 text-sm font-semibold text-[var(--brs-suave)] hover:text-white">
              Não apagar
            </button>
            <button type="button" onClick={() => void apagar()} disabled={enviando} className="h-11 rounded-xl bg-[var(--brs-vermelho)] px-5 text-sm font-bold text-white disabled:opacity-60">
              {enviando ? "Apagando…" : "Apagar"}
            </button>
          </div>
        </Janela>
      )}
    </section>
  );
}

const fmt = (v: number | null | undefined) => (v === null || v === undefined ? "—" : real(Number(v)));

const GRUPOS: GrupoFormato[] = ["jantinha", "simples", "coberto", "adicional"];

/** O que vem no combo: espetos (num formato), itens fixos e bebidas da DEU SEDE!. */
function EditorCombo({ partes, itens, aoMudar }: { partes: ParteCombo[]; itens: ItemCardapio[]; aoMudar: (p: ParteCombo[]) => void }) {
  const fixos = itens.filter((i) => i.categoria !== "combos" && i.categoria !== "bebidas" && !i.formatos);
  const mudar = (n: number, p: ParteCombo) => aoMudar(partes.map((x, j) => (j === n ? p : x)));
  const sel = `${campo} h-10 text-sm`;
  return (
    <div className="rounded-xl border border-[var(--brs-linha)] p-3">
      <p className="mb-2 text-sm font-semibold text-white">O que vem no combo</p>
      <ul className="flex flex-col gap-2">
        {partes.map((p, n) => (
          <li key={n} className="grid grid-cols-[4rem_minmax(0,1fr)_auto] items-center gap-2">
            <input
              aria-label="Quantidade"
              type="number"
              min={1}
              className={sel}
              value={p.quantidade}
              onChange={(e) => mudar(n, { ...p, quantidade: Math.max(1, Math.trunc(Number(e.target.value) || 1)) })}
            />
            <select
              aria-label="Parte do combo"
              className={sel}
              value={p.tipo === "espeto" ? `espeto:${p.formato}` : p.tipo === "item" ? `item:${p.item_id}` : "bebida"}
              onChange={(e) => {
                const [t, v] = e.target.value.split(":");
                mudar(n, t === "espeto" ? { tipo: "espeto", formato: v as GrupoFormato, quantidade: p.quantidade } : t === "item" ? { tipo: "item", item_id: v, quantidade: p.quantidade } : { tipo: "bebida", quantidade: p.quantidade });
              }}
            >
              {GRUPOS.map((g) => (
                <option key={g} value={`espeto:${g}`}>
                  Espeto · {ROTULO_GRUPO[g]} (sabor na hora)
                </option>
              ))}
              {fixos.map((i) => (
                <option key={i.id} value={`item:${i.id}`}>
                  {i.nome}
                </option>
              ))}
              <option value="bebida">Bebida da DEU SEDE! (na hora)</option>
            </select>
            <button type="button" aria-label="Tirar do combo" onClick={() => aoMudar(partes.filter((_, j) => j !== n))} className="flex size-9 items-center justify-center rounded-lg text-[var(--brs-suave)] hover:text-[var(--brs-vermelho)]">
              <Trash2 className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => aoMudar([...partes, { tipo: "espeto", formato: "adicional", quantidade: 1 }])} className="mt-2 flex h-9 items-center gap-1 rounded-lg border border-[var(--brs-linha)] px-3 text-xs font-semibold text-white">
        <Plus className="size-3.5" /> Adicionar parte
      </button>
      <p className="mt-2 text-xs text-[var(--brs-suave)]">As bebidas vão para a DEU SEDE! pelo preço normal; o resto do preço do combo fica com o Braseiro.</p>
    </div>
  );
}

function Rotulo({ texto, children }: { texto: string; children: (id: string) => ReactNode }) {
  const id = `brs-${texto.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-semibold text-[var(--brs-suave)]">
        {texto}
      </label>
      {children(id)}
    </div>
  );
}

function Erro({ texto }: { texto: string }) {
  return (
    <p role="alert" className="rounded-xl border border-[var(--brs-vermelho)]/60 bg-[var(--brs-vermelho)]/10 px-4 py-2.5 text-sm font-semibold text-white">
      {texto}
    </p>
  );
}

/** Janela no visual do BRASEIRO (no celular abre de baixo). */
function Janela({ titulo, aoFechar, children }: { titulo: string; aoFechar: () => void; children: ReactNode }) {
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => e.key === "Escape" && aoFechar();
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [aoFechar]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={titulo}>
      <button type="button" className="absolute inset-0 bg-black/75" aria-label="Fechar" onClick={aoFechar} />
      <div className="relative flex max-h-[90dvh] w-full flex-col rounded-t-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] sm:max-w-lg sm:rounded-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--brs-linha)] px-5 py-3">
          <h2 className="text-base font-black text-white">{titulo}</h2>
          <button type="button" onClick={aoFechar} aria-label="Fechar" className="flex size-10 items-center justify-center rounded-xl text-[var(--brs-suave)] hover:bg-[var(--brs-carvao-2)] hover:text-white">
            <X className="size-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </div>
  );
}
