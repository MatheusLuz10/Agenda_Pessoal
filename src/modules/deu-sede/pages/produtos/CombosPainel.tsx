import { useMemo, useState } from "react";
import { Download, Pencil, Plus, Trash2, Wine } from "lucide-react";
import { Aviso, Carregando, Vazio } from "@/modules/deu-sede/components/ui/aviso";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { Campo, Input, Interruptor, Select } from "@/modules/deu-sede/components/ui/input";
import { Secao, Tabela } from "@/modules/deu-sede/components/ui/secao";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import type { ItemEstoque, Produto } from "@/modules/deu-sede/data/tipos";
import { CATALOGO_COMBOS, GRUPOS_COMBO, LINHAS_COMBO, acharProduto, type ComboCatalogo } from "@/modules/deu-sede/domain/catalogoCombos";
import { lerDecimal, moeda, numero, paraCampo } from "@/modules/deu-sede/domain/formatos";
import { cn } from "@/lib/utils";

// COMBOS (0064): produto da categoria COMBO feito de outros produtos.
// Mostra custo total, preço final, contribuição e margem, e quantos dá para
// montar com o estoque. Ao vender no PDV, o estoque sai de cada produto.

export interface Combo {
  id: string;
  nome: string;
  grupo: string;
  linha: string;
  preco: number;
  ativo: boolean;
  custo: number;
  contribuicao: number;
  margem: number | null;
  disponivel: number;
  sem_custo: boolean | null;
  itens: { produto_id: string; nome: string; quantidade: number; custo_unitario: number | null; saldo: number }[];
}

interface Componente {
  produto_id: string;
  quantidade: string;
}

export function CombosPainel({ produtos, estoque, abrirNovo, aoFecharNovo }: { produtos: Produto[]; estoque: ItemEstoque[]; abrirNovo: boolean; aoFecharNovo: () => void }) {
  const { dados, erro } = useConsulta<Combo[]>("listar_combos");
  const [editando, setEditando] = useState<Combo | null>(null);
  const [importando, setImportando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const combos = useMemo(() => (Array.isArray(dados) ? dados : []), [dados]);
  const idsCombos = useMemo(() => new Set(combos.map((c) => c.id)), [combos]);
  // produtos que podem entrar num combo: ativos e que não são combo
  const componentes = useMemo(() => produtos.filter((p) => p.ativo && !idsCombos.has(p.id)).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")), [produtos, idsCombos]);
  const custoDe = useMemo(() => {
    const m = new Map<string, number | null>();
    const porEstoque = new Map(estoque.map((e) => [e.produto_id, e.ultimo_custo_unitario]));
    for (const p of produtos) m.set(p.id, porEstoque.get(p.id) ?? p.custo_referencia ?? null);
    return m;
  }, [produtos, estoque]);
  const grupos = useMemo(() => {
    const g = new Map<string, Combo[]>();
    for (const c of combos) g.set(c.grupo || "Outros", [...(g.get(c.grupo || "Outros") ?? []), c]);
    return [...g.entries()];
  }, [combos]);

  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (!dados) return <Carregando />;

  return (
    <div className="grid gap-4">
      {aviso && <Aviso tom="sucesso">{aviso}</Aviso>}
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-[15rem] flex-1 text-sm text-texto-suave">
          Combo = bebida + energético + gelo, com preço próprio. No PDV, ao vender o combo, sai do estoque cada produto de dentro.
        </p>
        <Button variant="contorno" onClick={() => setImportando(true)}>
          <Download className="size-4" /> Importar catálogo ({CATALOGO_COMBOS.length} combos)
        </Button>
      </div>
      {combos.length === 0 ? (
        <Vazio icone={Wine} titulo="Nenhum combo cadastrado">
          Toque em “Novo combo” ou em “Importar catálogo” para criar os combos de whisky, gin e vodka.
        </Vazio>
      ) : (
        grupos.map(([grupo, lista]) => (
          <Secao key={grupo} titulo={`${grupo} (${lista.length} ${lista.length === 1 ? "combinação" : "combinações"})`} semPadding>
            <Tabela semBusca>
              <thead>
                <tr>
                  <th>Linha</th>
                  <th>Combo</th>
                  <th className="num">Custo total</th>
                  <th className="num">Preço final</th>
                  <th className="num">Contribuição</th>
                  <th className="num">Margem</th>
                  <th className="num">Dá para montar</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lista.map((c) => (
                  <tr key={c.id} className={cn(!c.ativo && "opacity-50")}>
                    <td>{c.linha || "—"}</td>
                    <td className="min-w-[14rem]">
                      <p className="max-w-[16rem] font-semibold whitespace-normal text-verde">
                        {c.nome} {!c.ativo && <Badge>inativo</Badge>}
                      </p>
                      <p className="max-w-[16rem] text-xs whitespace-normal text-texto-suave">{c.itens.map((i) => `${numero(i.quantidade)} × ${i.nome}`).join(" · ")}</p>
                    </td>
                    <td className="num">
                      {moeda(c.custo)}
                      {c.sem_custo && <span className="block text-xs text-marrom">falta custo de algum item</span>}
                    </td>
                    <td className="num font-semibold">{moeda(c.preco)}</td>
                    <td className={cn("num", Number(c.contribuicao) < 0 && "text-perigo")}>{moeda(c.contribuicao)}</td>
                    <td className={cn("num", Number(c.margem ?? 0) < 0 && "text-perigo")}>{c.margem === null ? "—" : `${numero(c.margem, 2)}%`}</td>
                    <td className="num">{numero(c.disponivel)}</td>
                    <td>
                      <Button size="sm" variant="contorno" onClick={() => setEditando(c)} aria-label={`Editar ${c.nome}`}>
                        <Pencil className="size-4" /> Editar
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Tabela>
          </Secao>
        ))
      )}

      {(abrirNovo || editando) && (
        <ComboDialogo
          combo={editando}
          componentes={componentes}
          custoDe={custoDe}
          aoFechar={() => {
            setEditando(null);
            aoFecharNovo();
          }}
          aoSalvar={(nome) => {
            setAviso(`Combo “${nome}” salvo.`);
            setEditando(null);
            aoFecharNovo();
          }}
        />
      )}
      {importando && (
        <ImportarCatalogo
          componentes={componentes}
          existentes={new Set(combos.map((c) => c.nome.trim().toLowerCase()))}
          aoFechar={() => setImportando(false)}
          aoTerminar={(n) => {
            setImportando(false);
            setAviso(`${n} ${n === 1 ? "combo criado" : "combos criados"} na categoria COMBO.`);
          }}
        />
      )}
    </div>
  );
}

function ComboDialogo({
  combo,
  componentes,
  custoDe,
  aoFechar,
  aoSalvar,
}: {
  combo: Combo | null;
  componentes: Produto[];
  custoDe: Map<string, number | null>;
  aoFechar: () => void;
  aoSalvar: (nome: string) => void;
}) {
  const [nome, setNome] = useState(combo?.nome ?? "Combo ");
  const [grupo, setGrupo] = useState(combo?.grupo || "Whisky");
  const [linha, setLinha] = useState(combo?.linha || "Clássica");
  const [preco, setPreco] = useState(combo ? paraCampo(combo.preco, 2) : "");
  const [ativo, setAtivo] = useState(combo?.ativo ?? true);
  const [itens, setItens] = useState<Componente[]>(
    combo?.itens.map((i) => ({ produto_id: i.produto_id, quantidade: paraCampo(i.quantidade, 3) })) ?? [
      { produto_id: "", quantidade: "1" },
      { produto_id: "", quantidade: "1" },
      { produto_id: "", quantidade: "3" },
    ],
  );
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  // o produto que saiu da lista (ex.: ficou inativo) continua aparecendo no combo
  const opcoes = useMemo(() => {
    const extra = (combo?.itens ?? []).filter((i) => !componentes.some((p) => p.id === i.produto_id)).map((i) => ({ id: i.produto_id, nome: i.nome }));
    return [...componentes.map((p) => ({ id: p.id, nome: p.nome })), ...extra];
  }, [componentes, combo]);
  const custo = itens.reduce((s, i) => s + (lerDecimal(i.quantidade) ?? 0) * (custoDe.get(i.produto_id) ?? combo?.itens.find((x) => x.produto_id === i.produto_id)?.custo_unitario ?? 0), 0);
  const p = lerDecimal(preco) ?? 0;
  const mudar = (n: number, c: Partial<Componente>) => setItens((xs) => xs.map((x, i) => (i === n ? { ...x, ...c } : x)));

  async function salvar() {
    const validos = itens.filter((i) => i.produto_id);
    if (nome.trim().length < 2) return setErro("Informe o nome do combo.");
    if (!(p > 0)) return setErro("Informe o preço final do combo.");
    if (validos.length === 0) return setErro("Escolha os produtos de dentro do combo.");
    if (validos.some((i) => !((lerDecimal(i.quantidade) ?? 0) > 0))) return setErro("Informe a quantidade de cada produto.");
    setSalvando(true);
    setErro(null);
    try {
      await executar("salvar_combo", {
        id: combo?.id,
        nome: nome.trim(),
        grupo,
        linha,
        preco: p,
        ativo,
        itens: validos.map((i) => ({ produto_id: i.produto_id, quantidade: lerDecimal(i.quantidade) })),
      });
      aoSalvar(nome.trim());
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Dialogo
      aberto
      titulo={combo ? `Editar combo` : "Novo combo"}
      aoFechar={aoFechar}
      rodape={
        <>
          <Button variant="contorno" onClick={aoFechar}>
            Cancelar
          </Button>
          <Button data-principal onClick={() => void salvar()} disabled={salvando}>
            {salvando ? "Salvando…" : "Salvar combo"}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Campo rotulo="Nome do combo" obrigatorio>
          {(id) => <Input id={id} value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Combo Whisky Red Label 1L + Baly 2L" />}
        </Campo>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Campo rotulo="Tipo">
            {(id) => (
              <Select id={id} value={grupo} onChange={(e) => setGrupo(e.target.value)}>
                {[...new Set([...GRUPOS_COMBO, grupo])].map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </Select>
            )}
          </Campo>
          <Campo rotulo="Linha">
            {(id) => (
              <Select id={id} value={linha} onChange={(e) => setLinha(e.target.value)}>
                {[...new Set([...LINHAS_COMBO, linha])].map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </Select>
            )}
          </Campo>
          <Campo rotulo="Preço final (R$)" obrigatorio>
            {(id) => <Input id={id} inputMode="decimal" value={preco} onChange={(e) => setPreco(e.target.value)} />}
          </Campo>
        </div>
        <div className="grid gap-2 rounded-xl border border-linha p-3">
          <p className="text-sm font-semibold text-verde">Produtos de dentro do combo</p>
          {itens.map((it, n) => (
            <div key={n} className="grid grid-cols-[minmax(0,1fr)_5.5rem_auto] items-center gap-2">
              <Select aria-label={`Produto ${n + 1}`} value={it.produto_id} onChange={(e) => mudar(n, { produto_id: e.target.value })}>
                <option value="">Escolha o produto…</option>
                {opcoes.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.nome}
                  </option>
                ))}
              </Select>
              <Input aria-label={`Quantidade do produto ${n + 1}`} inputMode="decimal" value={it.quantidade} onChange={(e) => mudar(n, { quantidade: e.target.value })} />
              <button
                type="button"
                aria-label={`Tirar o produto ${n + 1}`}
                className="flex size-10 items-center justify-center rounded-lg text-texto-suave hover:bg-offwhite"
                onClick={() => setItens((xs) => xs.filter((_, i) => i !== n))}
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
          <button type="button" className="self-start text-sm font-medium text-marrom underline" onClick={() => setItens((xs) => [...xs, { produto_id: "", quantidade: "1" }])}>
            + Mais um produto
          </button>
        </div>
        <dl className="grid grid-cols-3 gap-2 rounded-xl bg-offwhite/60 p-3 text-sm">
          <div>
            <dt className="text-texto-suave">Custo total</dt>
            <dd className="font-semibold tabular-nums">{moeda(custo)}</dd>
          </div>
          <div>
            <dt className="text-texto-suave">Contribuição</dt>
            <dd className={cn("font-semibold tabular-nums", p - custo < 0 && "text-perigo")}>{moeda(p - custo)}</dd>
          </div>
          <div>
            <dt className="text-texto-suave">Margem</dt>
            <dd className="font-semibold tabular-nums">{p > 0 ? `${numero(((p - custo) / p) * 100, 2)}%` : "—"}</dd>
          </div>
        </dl>
        {combo && <Interruptor rotulo="Combo ativo (aparece no PDV)" ligado={ativo} aoMudar={setAtivo} />}
        {erro && <Aviso tom="erro">{erro}</Aviso>}
      </div>
    </Dialogo>
  );
}

function ImportarCatalogo({
  componentes,
  existentes,
  aoFechar,
  aoTerminar,
}: {
  componentes: Produto[];
  existentes: Set<string>;
  aoFechar: () => void;
  aoTerminar: (n: number) => void;
}) {
  // cada texto do catálogo (ex.: "Monster 473ml") → produto escolhido
  const textos = useMemo(() => [...new Set(CATALOGO_COMBOS.flatMap((c) => c.itens.map((i) => i.busca)))], []);
  const [escolha, setEscolha] = useState<Record<string, string>>(() =>
    Object.fromEntries(textos.map((t) => [t, acharProduto(t, componentes)?.id ?? ""])),
  );
  const novos = CATALOGO_COMBOS.filter((c) => !existentes.has(c.nome.toLowerCase()));
  const [marcados, setMarcados] = useState<Set<string>>(() => new Set(novos.map((c) => c.nome)));
  const [erro, setErro] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);
  const pronto = (c: ComboCatalogo) => c.itens.every((i) => escolha[i.busca]);
  const aCriar = novos.filter((c) => marcados.has(c.nome) && pronto(c));

  async function criar() {
    if (aCriar.length === 0) return setErro("Nenhum combo pronto: escolha os produtos que faltam.");
    setCriando(true);
    setErro(null);
    let n = 0;
    try {
      for (const c of aCriar) {
        await executar("salvar_combo", {
          nome: c.nome,
          grupo: c.grupo,
          linha: c.linha,
          preco: c.preco,
          itens: c.itens.map((i) => ({ produto_id: escolha[i.busca], quantidade: i.quantidade })),
        });
        n++;
      }
      aoTerminar(n);
    } catch (e) {
      setErro(`${n ? `${n} criados. ` : ""}${(e as Error).message}`);
    } finally {
      setCriando(false);
    }
  }

  return (
    <Dialogo
      aberto
      titulo="Importar catálogo de combos"
      aoFechar={aoFechar}
      rodape={
        <>
          <Button variant="contorno" onClick={aoFechar}>
            Cancelar
          </Button>
          <Button data-principal onClick={() => void criar()} disabled={criando || aCriar.length === 0}>
            <Plus className="size-4" /> {criando ? "Criando…" : `Criar ${aCriar.length} ${aCriar.length === 1 ? "combo" : "combos"}`}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <section className="grid gap-2">
          <p className="text-sm font-semibold text-verde">1. Confira qual produto é cada item</p>
          <p className="text-xs text-texto-suave">Já procurei pelo nome. O que ficou “Escolha…” não achei (ou achei mais de um): escolha na lista.</p>
          {textos.map((t) => (
            <div key={t} className="grid grid-cols-[9rem_minmax(0,1fr)] items-center gap-2 text-sm sm:grid-cols-[13rem_minmax(0,1fr)]">
              <span className={cn("font-medium", !escolha[t] && "text-perigo")}>{t}</span>
              <Select aria-label={`Produto para ${t}`} value={escolha[t]} onChange={(e) => setEscolha((x) => ({ ...x, [t]: e.target.value }))}>
                <option value="">Escolha…</option>
                {componentes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome}
                  </option>
                ))}
              </Select>
            </div>
          ))}
        </section>
        <section className="grid gap-1">
          <p className="text-sm font-semibold text-verde">2. Combos que serão criados</p>
          {CATALOGO_COMBOS.map((c) => {
            const existe = existentes.has(c.nome.toLowerCase());
            return (
              <label key={c.nome} className={cn("flex items-start gap-2 rounded-lg px-1 py-1 text-sm", (existe || !pronto(c)) && "opacity-60")}>
                <input
                  type="checkbox"
                  className="mt-1"
                  disabled={existe}
                  checked={!existe && marcados.has(c.nome)}
                  onChange={(e) =>
                    setMarcados((m) => {
                      const n = new Set(m);
                      if (e.target.checked) n.add(c.nome);
                      else n.delete(c.nome);
                      return n;
                    })
                  }
                />
                <span className="min-w-0 flex-1">
                  {c.nome} · {c.linha} · <strong>{moeda(c.preco)}</strong>
                  {existe ? " (já existe)" : !pronto(c) ? " (falta escolher produto)" : ""}
                </span>
              </label>
            );
          })}
        </section>
        {erro && <Aviso tom="erro">{erro}</Aviso>}
      </div>
    </Dialogo>
  );
}
