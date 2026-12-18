import { Fragment, useMemo, useState } from "react";
import { ClipboardCopy, ClipboardPaste, Download, Pencil, Plus, Trash2, Wine } from "lucide-react";
import { Aviso, Carregando, Vazio } from "@/modules/deu-sede/components/ui/aviso";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { Campo, Input, Interruptor, Select, Textarea } from "@/modules/deu-sede/components/ui/input";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import type { ItemEstoque, Produto } from "@/modules/deu-sede/data/tipos";
import { CATALOGO_COMBOS, GRUPOS_COMBO, LINHAS_COMBO, acharProduto, palavras, type ComboCatalogo } from "@/modules/deu-sede/domain/catalogoCombos";
import { contemBusca, lerDecimal, moeda, numero, paraCampo } from "@/modules/deu-sede/domain/formatos";
import { CampoBusca } from "@/modules/deu-sede/components/ui/filtros";
import { cn } from "@/lib/utils";
import { instrucaoParaIA, lerCombos } from "@/modules/deu-sede/domain/colarCombos";
import { custoDoItemDoCombo } from "@/modules/deu-sede/domain/custoCombo";
import { useSenha } from "@/modules/deu-sede/senha";

// COMBOS (0064/0068): receita com produtos do estoque e preço próprio (não é produto).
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
  /** 0066: soma vendendo cada produto separado e o desconto sobre o lucro */
  sem_preco?: boolean | null;
  venda_separada?: number;
  lucro_separado?: number;
  desconto_lucro?: number | null;
  desconto_combo?: number;
  preco_sugerido?: number | null;
  /** 0068: com % do lucro o preço é calculado na hora pelos preços atuais dos produtos */
  preco_automatico?: boolean;
  itens: {
    produto_id: string;
    nome: string;
    quantidade: number;
    ativo?: boolean;
    custo_unitario: number | null;
    preco_unitario?: number | null;
    custo_total?: number;
    venda_total?: number;
    lucro_total?: number;
    saldo: number;
  }[];
}

interface Componente {
  produto_id: string;
  quantidade: string;
}

export function CombosPainel({ produtos, estoque, abrirNovo, aoFecharNovo }: { produtos: Produto[]; estoque: ItemEstoque[]; abrirNovo: boolean; aoFecharNovo: () => void }) {
  const { dados, erro } = useConsulta<Combo[]>("listar_combos");
  const [editando, setEditando] = useState<Combo | null>(null);
  const [importando, setImportando] = useState(false);
  const [colando, setColando] = useState(false);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const { confirmarComSenha } = useSenha();
  const [aviso, setAviso] = useState<string | null>(null);
  const combos = useMemo(() => (Array.isArray(dados) ? dados : []), [dados]);
  // produtos que podem entrar num combo: só do estoque ativo (ativo, de venda
  // — sem consumo interno — e com saldo)
  const saldoDe = useMemo(() => new Map(estoque.map((e) => [e.produto_id, Number(e.saldo_unidades) || 0])), [estoque]);
  const componentes = useMemo(
    () => produtos.filter((p) => p.ativo && !p.consumo_interno && (saldoDe.get(p.id) ?? 0) > 0).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    [produtos, saldoDe],
  );
  // custo de cada produto no combo: o "Preço de custo" do cadastro (as notas
  // já atualizam esse campo); só sem ele vale a última entrada do estoque.
  // Igual ao banco (0097: custo_combo_item).
  const custoDe = useMemo(() => {
    const m = new Map<string, number | null>();
    const porEstoque = new Map(estoque.map((e) => [e.produto_id, e.ultimo_custo_unitario]));
    for (const p of produtos) m.set(p.id, custoDoItemDoCombo(p.custo_referencia, porEstoque.get(p.id)));
    return m;
  }, [produtos, estoque]);
  // produtos parecidos no estoque (possível cadastro repetido)
  const repetidos = useMemo(() => produtosRepetidos(produtos.filter((p) => p.ativo)), [produtos]);
  const precoDe = useMemo(() => new Map(produtos.map((p) => [p.id, precoUnidade(p)])), [produtos]);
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
        <div className="flex flex-wrap gap-2">
          <Button variant="contorno" onClick={() => setColando(true)}>
            <ClipboardPaste className="size-4" /> Colar lista
          </Button>
          <Button variant="contorno" onClick={() => setImportando(true)}>
            <Download className="size-4" /> Importar catálogo ({CATALOGO_COMBOS.length} combos)
          </Button>
          {combos.length > 0 && (
            <Button
              variant="fantasma"
              onClick={async () => {
                if (!(await confirmarComSenha(`Apagar TODOS os ${combos.length} combos (os produtos não mudam)`))) return;
                try {
                  const r = await executar<{ apagados: number }>("limpar_combos", {});
                  setAviso(`${r.apagados} ${r.apagados === 1 ? "combo apagado" : "combos apagados"}. Os produtos e as vendas já feitas não mudaram.`);
                } catch (e) {
                  setAviso(null);
                  setErroAcao((e as Error).message);
                }
              }}
            >
              <Trash2 className="size-4" /> Limpar combos
            </Button>
          )}
        </div>
      </div>
      {erroAcao && <Aviso tom="erro">{erroAcao}</Aviso>}
      {combos.length === 0 ? (
        <Vazio icone={Wine} titulo="Nenhum combo cadastrado">
          Toque em “Novo combo” ou em “Importar catálogo” para criar os combos de whisky, gin e vodka.
        </Vazio>
      ) : (
        grupos.map(([grupo, lista]) => (
          <section key={grupo} className="grid gap-3" aria-label={grupo}>
            <h2 className="text-lg font-semibold text-verde">
              {grupo} <span className="text-sm font-normal text-texto-suave">({lista.length} {lista.length === 1 ? "combinação" : "combinações"})</span>
            </h2>
            <div className="grid gap-3 xl:grid-cols-2">
              {lista.map((c) => (
                <CartaoCombo key={c.id} combo={c} repetidos={repetidos} aoEditar={() => setEditando(c)} />
              ))}
            </div>
          </section>
        ))
      )}

      {(abrirNovo || editando) && (
        <ComboDialogo
          combo={editando}
          componentes={componentes}
          saldoDe={saldoDe}
          custoDe={custoDe}
          precoDe={precoDe}
          repetidos={repetidos}
          aoFechar={() => {
            setEditando(null);
            aoFecharNovo();
          }}
          aoSalvar={(texto) => {
            setAviso(texto);
            setEditando(null);
            aoFecharNovo();
          }}
        />
      )}
      {colando && (
        <ColarCombosDialogo
          componentes={componentes}
          custoDe={custoDe}
          precoDe={precoDe}
          temCombos={combos.length > 0}
          aoFechar={() => setColando(false)}
          aoTerminar={(texto) => {
            setColando(false);
            setErroAcao(null);
            setAviso(texto);
          }}
        />
      )}
      {importando && (
        <ImportarCatalogo
          componentes={componentes}
          existentes={new Set(combos.map((c) => c.nome.trim().toLowerCase()))}
          repetidos={repetidos}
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

/** preço de venda de 1 unidade (se só tem o da embalagem, divide) */
function precoUnidade(p: Produto): number | null {
  if (p.preco_venda !== null && p.preco_venda !== undefined) return Number(p.preco_venda);
  if (p.preco_venda_embalagem !== null && p.preco_venda_embalagem !== undefined) return Number(p.preco_venda_embalagem) / (Number(p.unidades_por_embalagem) || 1);
  return null;
}

const PALAVRAS_GENERICAS = new Set(["energetico", "energy", "drink", "bebida", "whisky", "vodka", "gin", "de", "do", "da", "em", "com", "garrafa", "lata", "un", "und", "unidade"]);

/** produtos com o mesmo nome (sem acento, maiúsculas, tamanho escrito igual e sem palavras como "energético") */
function produtosRepetidos(produtos: Produto[]): Map<string, string[]> {
  const porChave = new Map<string, Produto[]>();
  for (const p of produtos) {
    const chave = palavras(p.nome)
      .filter((w) => !PALAVRAS_GENERICAS.has(w))
      .sort()
      .join(" ");
    if (chave) porChave.set(chave, [...(porChave.get(chave) ?? []), p]);
  }
  const r = new Map<string, string[]>();
  for (const lista of porChave.values()) if (lista.length > 1) for (const p of lista) r.set(p.id, lista.filter((x) => x.id !== p.id).map((x) => x.nome));
  return r;
}

function AvisoItem({ semPreco, semCusto, iguais, custo, venda }: { semPreco: boolean; semCusto: boolean; iguais?: string[]; custo?: number | null; venda?: number | null }) {
  return (
    <>
      {custo != null && venda != null && Number(custo) > Number(venda) && (
        <span className="block text-xs text-perigo">
          Custo ({moeda(custo)}) maior que a venda ({moeda(venda)}): confira a última nota (preço da caixa lançado como unidade?).
        </span>
      )}
      {semPreco && <Badge tone="perigo">sem preço de venda</Badge>}
      {semCusto && <Badge tone="marrom">sem custo</Badge>}
      {iguais?.length ? (
        <span className="block text-xs text-perigo" title={iguais.join(", ")}>
          Repetido no estoque: {iguais.join(", ")}. Junte em Produtos → marcar os dois → Juntar.
        </span>
      ) : null}
    </>
  );
}

function CartaoCombo({ combo: c, repetidos, aoEditar }: { combo: Combo; repetidos: Map<string, string[]>; aoEditar: () => void }) {
  const venda = Number(c.venda_separada ?? 0);
  const lucroSep = Number(c.lucro_separado ?? 0);
  const desconto = Number(c.desconto_combo ?? 0);
  return (
    <Card className={cn("min-w-0 overflow-hidden", !c.ativo && "opacity-60")}>
      <div className="flex flex-wrap items-start gap-2 border-b border-linha px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="font-semibold break-words text-verde">
            {c.nome} {!c.ativo && <Badge>inativo</Badge>}
          </p>
          <p className="text-xs text-texto-suave">
            {c.linha || "Sem linha"} · dá para montar {numero(c.disponivel)}
          </p>
        </div>
        <Button size="sm" variant="contorno" onClick={aoEditar} aria-label={`Editar ${c.nome}`}>
          <Pencil className="size-4" /> Editar
        </Button>
      </div>
      {(c.sem_preco || c.sem_custo) && (
        <p className="border-b border-linha bg-perigo/5 px-4 py-2 text-xs font-medium text-perigo">
          {c.sem_preco ? "Tem produto sem preço de venda. " : ""}
          {c.sem_custo ? "Tem produto sem custo (conta como R$ 0,00)." : ""}
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm [&_td]:px-3 [&_td]:py-1.5 [&_th]:px-3 [&_th]:py-1.5 [&_th]:text-xs [&_th]:font-semibold [&_th]:text-texto-suave">
          <thead>
            <tr className="text-left">
              <th className="hidden sm:table-cell">Produto</th>
              <th className="text-right">Custo</th>
              <th className="text-right">Venda</th>
              <th className="text-right">Lucro</th>
            </tr>
          </thead>
          <tbody>
            {c.itens.map((i) => {
              const descricao = (
                <>
                  <span className="font-medium text-verde">{numero(i.quantidade)} ×</span> {i.nome}{" "}
                  <AvisoItem semPreco={i.preco_unitario === null || i.preco_unitario === undefined} semCusto={i.custo_unitario === null} iguais={repetidos.get(i.produto_id)} custo={i.custo_unitario} venda={i.preco_unitario} />
                  {i.quantidade > 1 && (
                    <span className="block text-xs text-texto-suave">
                      un.: custo {i.custo_unitario === null ? "—" : moeda(i.custo_unitario)} · venda {i.preco_unitario == null ? "—" : moeda(i.preco_unitario)}
                    </span>
                  )}
                </>
              );
              // no celular o nome vai numa linha e custo/venda/lucro embaixo (as 4 colunas não cabem)
              return (
                <Fragment key={i.produto_id}>
                  <tr className="border-t border-linha sm:hidden">
                    <td colSpan={3} className="!pb-0">
                      {descricao}
                    </td>
                  </tr>
                  <tr className="align-top sm:border-t sm:border-linha">
                    <td className="hidden min-w-[10rem] sm:table-cell">{descricao}</td>
                    <td className="text-right tabular-nums">{i.custo_unitario === null ? "—" : moeda(i.custo_total ?? 0)}</td>
                    <td className="text-right tabular-nums">{i.preco_unitario == null ? "—" : moeda(i.venda_total ?? 0)}</td>
                    <td className={cn("text-right tabular-nums", Number(i.lucro_total) < 0 && "text-perigo")}>{moeda(i.lucro_total ?? 0)}</td>
                  </tr>
                </Fragment>
              );
            })}
            <tr className="border-t border-linha bg-offwhite/60 font-semibold sm:hidden">
              <td colSpan={3} className="!pb-0">
                Vendendo separado
              </td>
            </tr>
            <tr className="bg-offwhite/60 font-semibold sm:border-t sm:border-linha">
              <td className="hidden sm:table-cell">Vendendo separado</td>
              <td className="text-right tabular-nums">{moeda(c.custo)}</td>
              <td className="text-right tabular-nums">{moeda(venda)}</td>
              <td className="text-right tabular-nums">{moeda(lucroSep)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <dl className="grid gap-1 border-t border-linha px-4 py-3 text-sm">
        <div className="flex justify-between gap-2">
          <dt>
            Desconto no combo
            {c.desconto_lucro !== null && c.desconto_lucro !== undefined && <span className="text-texto-suave"> ({numero(c.desconto_lucro, 2)}% do lucro)</span>}
          </dt>
          <dd className="tabular-nums">{desconto < 0 ? `+ ${moeda(-desconto)} (mais caro que separado)` : desconto > 0 ? `− ${moeda(desconto)}` : moeda(0)}</dd>
        </div>
        <div className="flex justify-between gap-2 text-base font-bold text-verde">
          <dt>Preço do combo</dt>
          <dd className="tabular-nums">{moeda(c.preco)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Lucro do combo</dt>
          <dd className={cn("font-semibold tabular-nums", Number(c.contribuicao) < 0 && "text-perigo")}>
            {moeda(c.contribuicao)} {c.margem !== null && <span className="font-normal text-texto-suave">· margem {numero(c.margem, 2)}%</span>}
          </dd>
        </div>
        <p className="text-xs text-texto-suave">
          {c.preco_automatico && c.sem_preco
            ? "Tem produto sem preço de venda: o combo fica no último preço salvo até todos os produtos terem preço."
            : c.preco_automatico
              ? "Preço automático: acompanha o preço de venda atual dos produtos (muda sozinho quando você muda o preço em Produtos)."
              : "Preço digitado: não muda quando o preço dos produtos muda."}
        </p>
      </dl>
    </Card>
  );
}

function ComboDialogo({
  combo,
  componentes,
  saldoDe,
  custoDe,
  precoDe,
  repetidos,
  aoFechar,
  aoSalvar,
}: {
  combo: Combo | null;
  componentes: Produto[];
  saldoDe: Map<string, number>;
  custoDe: Map<string, number | null>;
  precoDe: Map<string, number | null>;
  repetidos: Map<string, string[]>;
  aoFechar: () => void;
  /** recebe a mensagem para mostrar */
  aoSalvar: (texto: string) => void;
}) {
  const [nome, setNome] = useState(combo?.nome ?? "Combo ");
  const [grupo, setGrupo] = useState(combo?.grupo || "Whisky");
  const [linha, setLinha] = useState(combo?.linha || "Clássica");
  const [preco, setPreco] = useState(combo ? paraCampo(combo.preco, 2) : "");
  const [ativo, setAtivo] = useState(combo?.ativo ?? true);
  // desconto sobre o lucro (%): vazio = preço digitado à mão
  const [pctLucro, setPctLucro] = useState(combo?.desconto_lucro !== null && combo?.desconto_lucro !== undefined ? paraCampo(combo.desconto_lucro, 2) : "");
  const [itens, setItens] = useState<Componente[]>(
    combo?.itens.map((i) => ({ produto_id: i.produto_id, quantidade: paraCampo(i.quantidade) })) ?? [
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
  const linhas = itens.map((i) => {
    const q = lerDecimal(i.quantidade) ?? 0;
    const cu = i.produto_id ? (custoDe.get(i.produto_id) ?? combo?.itens.find((x) => x.produto_id === i.produto_id)?.custo_unitario ?? null) : null;
    const pu = i.produto_id ? (precoDe.get(i.produto_id) ?? combo?.itens.find((x) => x.produto_id === i.produto_id)?.preco_unitario ?? null) : null;
    return { q, cu, pu, custo: q * (cu ?? 0), venda: q * (pu ?? 0) };
  });
  const custo = linhas.reduce((s, l) => s + l.custo, 0);
  const vendaSep = linhas.reduce((s, l) => s + l.venda, 0);
  const lucroSep = vendaSep - custo;
  const pct = pctLucro.trim() === "" ? null : lerDecimal(pctLucro);
  // com o desconto sobre o lucro, o preço sai da conta (ainda dá para mudar à mão)
  // produto sem preço de venda: o banco não calcula o preço sozinho (contaria R$ 0); fica o digitado
  const faltaPreco = itens.some((i, n) => i.produto_id && linhas[n].pu === null);
  const precoPelaRegra = pct !== null && pct >= 0 && !faltaPreco ? Math.round((vendaSep - Math.max(lucroSep, 0) * Math.min(pct, 100) / 100) * 100) / 100 : null;
  // com %: o preço é sempre o da regra (o banco recalcula na hora)
  const p = precoPelaRegra ?? lerDecimal(preco) ?? 0;
  const escolhidos = itens.map((i) => i.produto_id).filter(Boolean);
  const duplicados = new Set(escolhidos.filter((id, n) => escolhidos.indexOf(id) !== n));
  function mudarPct(v: string) {
    setPctLucro(v);
    const x = lerDecimal(v);
    if (v.trim() !== "" && x !== null && x >= 0 && !faltaPreco) setPreco(paraCampo(Math.round((vendaSep - Math.max(lucroSep, 0) * Math.min(x, 100) / 100) * 100) / 100, 2));
  }
  const mudar = (n: number, c: Partial<Componente>) => setItens((xs) => xs.map((x, i) => (i === n ? { ...x, ...c } : x)));

  // pesquisa no estoque ativo: tocar no produto põe no combo (se já está, soma 1)
  const [busca, setBusca] = useState("");
  const achados = useMemo(
    () => (busca.trim() ? componentes.filter((c) => contemBusca(busca, c.nome, c.marca, c.codigo)).slice(0, 8) : []),
    [busca, componentes],
  );
  function adicionar(id: string) {
    setItens((xs) => {
      const ja = xs.findIndex((x) => x.produto_id === id);
      if (ja >= 0) return xs.map((x, i) => (i === ja ? { ...x, quantidade: paraCampo((lerDecimal(x.quantidade) ?? 0) + 1) } : x));
      const vazia = xs.findIndex((x) => !x.produto_id);
      if (vazia >= 0) return xs.map((x, i) => (i === vazia ? { ...x, produto_id: id } : x));
      return [...xs, { produto_id: id, quantidade: "1" }];
    });
    setBusca("");
  }

  const [confirmandoApagar, setConfirmandoApagar] = useState(false);
  async function apagar() {
    if (!combo) return;
    if (!confirmandoApagar) return setConfirmandoApagar(true);
    setSalvando(true);
    setErro(null);
    try {
      const r = await executar<{ apagado: boolean; nome: string }>("excluir_combo", { id: combo.id });
      aoSalvar(r.apagado ? `Combo “${r.nome}” apagado.` : `Combo “${r.nome}” já foi vendido: ficou desativado (sai do PDV e as vendas continuam no relatório).`);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }
  async function salvar() {
    const validos = itens.filter((i) => i.produto_id);
    if (nome.trim().length < 2) return setErro("Informe o nome do combo.");
    if (!(p > 0)) return setErro("Informe o preço final do combo.");
    if (validos.length === 0) return setErro("Escolha os produtos de dentro do combo.");
    if (validos.some((i) => !((lerDecimal(i.quantidade) ?? 0) > 0))) return setErro("Informe a quantidade de cada produto.");
    if (duplicados.size) return setErro("O mesmo produto está em duas linhas: deixe uma só e aumente a quantidade.");
    if (pct !== null && (pct < 0 || pct > 100)) return setErro("O desconto sobre o lucro vai de 0 a 100%.");
    setSalvando(true);
    setErro(null);
    try {
      await executar("salvar_combo", {
        id: combo?.id,
        nome: nome.trim(),
        grupo,
        linha,
        preco: p,
        desconto_lucro: pct,
        ativo,
        itens: validos.map((i) => ({ produto_id: i.produto_id, quantidade: lerDecimal(i.quantidade) })),
      });
      aoSalvar(`Combo “${nome.trim()}” salvo.`);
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
          {combo && (
            <Button variant="fantasma" onClick={() => void apagar()} disabled={salvando} className="sm:mr-auto">
              <Trash2 className="size-4" /> {confirmandoApagar ? "Toque de novo para apagar" : "Apagar combo"}
            </Button>
          )}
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
        </div>
        <div className="grid gap-2 rounded-xl border border-linha p-3">
          <p className="text-sm font-semibold text-verde">Produtos de dentro do combo</p>
          <CampoBusca valor={busca} aoMudar={setBusca} placeholder="Pesquisar produto no estoque" />
          {busca.trim() !== "" && (
            <div className="grid gap-1 rounded-xl border border-linha bg-offwhite/40 p-1" role="group" aria-label="Produtos encontrados no estoque">
              {achados.length === 0 ? (
                <p className="px-2 py-2 text-sm text-texto-suave">Nenhum produto do estoque com esse nome.</p>
              ) : (
                achados.map((c) => {
                  const ja = itens.find((x) => x.produto_id === c.id);
                  const pu = precoDe.get(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => adicionar(c.id)}
                      aria-label={ja ? `${c.nome}: mais 1 no combo` : `Pôr ${c.nome} no combo`}
                      className="flex min-h-11 items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-amarelo/15 focus-visible:bg-amarelo/15 focus-visible:outline-none"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium break-words text-verde">{c.nome}</span>
                        <span className="block text-xs text-texto-suave">
                          estoque {numero(saldoDe.get(c.id) ?? 0)} un{pu !== null && pu !== undefined ? ` · venda ${moeda(pu)}` : ""}
                        </span>
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amarelo/25 px-2.5 py-1 text-xs font-semibold text-marrom">
                        <Plus className="size-3.5" /> {ja ? "1" : "Pôr"}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          )}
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
              {it.produto_id && (
                <div className="col-span-3 -mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 pb-1 text-xs text-texto-suave">
                  <span>Custo {linhas[n].cu === null ? "—" : linhas[n].q !== 1 ? `${moeda(linhas[n].custo)} (${numero(linhas[n].q)} × ${moeda(linhas[n].cu)})` : moeda(linhas[n].custo)}</span>
                  <span>Venda {linhas[n].pu === null ? "—" : moeda(linhas[n].venda)}</span>
                  <span className={cn(linhas[n].venda - linhas[n].custo < 0 && "text-perigo")}>Lucro {moeda(linhas[n].venda - linhas[n].custo)}</span>
                  <AvisoItem semPreco={linhas[n].pu === null} semCusto={linhas[n].cu === null} iguais={repetidos.get(it.produto_id)} custo={linhas[n].cu} venda={linhas[n].pu} />
                  {duplicados.has(it.produto_id) && <Badge tone="perigo">escolhido duas vezes</Badge>}
                </div>
              )}
            </div>
          ))}
          <button type="button" className="self-start text-sm font-medium text-marrom underline" onClick={() => setItens((xs) => [...xs, { produto_id: "", quantidade: "1" }])}>
            + Mais um produto
          </button>
        </div>
        {/* custo, venda e lucro em 3 colunas (como o quadro de baixo): numa linha só o lucro ficava cortado */}
        <div className="rounded-xl bg-offwhite/60 p-3 text-sm">
          <p className="mb-1 font-medium">Vendendo separado</p>
          <dl className="grid grid-cols-3 gap-2">
            <div className="min-w-0">
              <dt className="text-texto-suave">Custo</dt>
              <dd className="break-words tabular-nums">{moeda(custo)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-texto-suave">Venda</dt>
              <dd className="break-words tabular-nums">{moeda(vendaSep)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-texto-suave">Lucro</dt>
              <dd className={cn("break-words font-semibold tabular-nums", lucroSep < 0 && "text-perigo")}>{moeda(lucroSep)}</dd>
            </div>
          </dl>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Desconto sobre o lucro (%)" ajuda="Com %: o preço do combo é automático e acompanha o preço dos produtos. Vazio: você digita o preço.">
            {(id) => <Input id={id} inputMode="decimal" value={pctLucro} onChange={(e) => mudarPct(e.target.value)} placeholder="Ex.: 50" />}
          </Campo>
          <Campo rotulo="Preço do combo (R$)" obrigatorio ajuda={precoPelaRegra !== null ? "Automático (pelo %)" : pct !== null && faltaPreco ? "Tem produto sem preço de venda: digite o preço (volta a ser automático quando todos tiverem preço)." : undefined}>
            {(id) => (
              <Input
                id={id}
                inputMode="decimal"
                value={precoPelaRegra !== null ? paraCampo(precoPelaRegra, 2) : preco}
                disabled={precoPelaRegra !== null}
                onChange={(e) => setPreco(e.target.value)}
              />
            )}
          </Campo>
        </div>
        <dl className="grid grid-cols-3 gap-2 rounded-xl bg-offwhite/60 p-3 text-sm">
          <div>
            <dt className="text-texto-suave">Desconto no combo</dt>
            <dd className="font-semibold tabular-nums">{moeda(vendaSep - p)}</dd>
          </div>
          <div>
            <dt className="text-texto-suave">Lucro do combo</dt>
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
  repetidos,
  aoFechar,
  aoTerminar,
}: {
  componentes: Produto[];
  existentes: Set<string>;
  repetidos: Map<string, string[]>;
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
              {escolha[t] && repetidos.get(escolha[t]) && (
                <span className="col-span-2">
                  <AvisoItem semPreco={false} semCusto={false} iguais={repetidos.get(escolha[t])} />
                </span>
              )}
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

// Colar uma lista de combos (feita à mão ou por uma IA com a instrução).
function ColarCombosDialogo({
  componentes,
  custoDe,
  precoDe,
  temCombos,
  aoFechar,
  aoTerminar,
}: {
  componentes: Produto[];
  custoDe: Map<string, number | null>;
  precoDe: Map<string, number | null>;
  temCombos: boolean;
  aoFechar: () => void;
  aoTerminar: (texto: string) => void;
}) {
  const [texto, setTexto] = useState("");
  // escolhas feitas à mão: "linha:índice" -> produto
  const [escolhas, setEscolhas] = useState<Record<string, string>>({});
  const [limparAntes, setLimparAntes] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [verInstrucao, setVerInstrucao] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);
  const { confirmarComSenha } = useSenha();
  const instrucao = useMemo(
    () => instrucaoParaIA(componentes.map((p) => ({ nome: p.nome, venda: precoDe.get(p.id) ?? null, custo: custoDe.get(p.id) ?? null }))),
    [componentes, precoDe, custoDe],
  );
  const lidos = useMemo(() => lerCombos(texto, componentes), [texto, componentes]);
  const produtoDe = (linha: number, n: number, achado: string | null) => escolhas[`${linha}:${n}`] ?? achado ?? "";
  const pronto = (c: (typeof lidos)[number]) => !c.erro && c.itens.every((it, n) => produtoDe(c.linha, n, it.produto_id));
  const repetido = (c: (typeof lidos)[number]) => {
    const ids = c.itens.map((it, n) => produtoDe(c.linha, n, it.produto_id)).filter(Boolean);
    return new Set(ids).size !== ids.length;
  };
  const aCriar = lidos.filter((c) => pronto(c) && !repetido(c));

  async function copiar() {
    try {
      await navigator.clipboard.writeText(instrucao);
      setCopiado(true);
    } catch {
      setVerInstrucao(true);
    }
  }

  function precoDoCombo(c: (typeof lidos)[number]): number | null {
    if (c.pct === null) return c.preco;
    let venda = 0;
    let custo = 0;
    // produto sem preço de venda: não dá para calcular (contaria R$ 0); vale o preço da lista
    if (c.itens.some((it, n) => (precoDe.get(produtoDe(c.linha, n, it.produto_id)) ?? null) === null)) return c.preco;
    c.itens.forEach((it, n) => {
      const id = produtoDe(c.linha, n, it.produto_id);
      venda += it.quantidade * (precoDe.get(id) ?? 0);
      custo += it.quantidade * (custoDe.get(id) ?? 0);
    });
    const p = Math.round((venda - Math.max(venda - custo, 0) * c.pct / 100) * 100) / 100;
    return p > 0 ? p : c.preco;
  }

  async function criar() {
    if (aCriar.length === 0) return setErro("Nenhum combo pronto para criar. Confira os avisos de cada linha.");
    // apagar os combos atuais pede a senha, como o botão Limpar combos
    if (limparAntes && temCombos && !(await confirmarComSenha("Apagar TODOS os combos atuais antes de criar os da lista (os produtos não mudam)"))) return;
    setCriando(true);
    setErro(null);
    let n = 0;
    try {
      if (limparAntes && temCombos) await executar("limpar_combos", {});
      for (const c of aCriar) {
        const preco = precoDoCombo(c);
        if (!preco) throw new Error(`"${c.nome}": não deu para calcular o preço (produtos sem preço de venda). Informe o preço.`);
        await executar("salvar_combo", {
          nome: c.nome,
          grupo: c.grupo,
          linha: c.linhaCombo,
          preco,
          desconto_lucro: c.pct,
          itens: c.itens.map((it, i) => ({ produto_id: produtoDe(c.linha, i, it.produto_id), quantidade: it.quantidade })),
        });
        n++;
      }
      aoTerminar(`${n} ${n === 1 ? "combo criado" : "combos criados"} pela lista colada${limparAntes && temCombos ? " (os combos antigos foram apagados)" : ""}.`);
    } catch (e) {
      setErro(`${n ? `${n} criados. ` : ""}${(e as Error).message}`);
    } finally {
      setCriando(false);
    }
  }

  return (
    <Dialogo
      aberto
      titulo="Colar lista de combos"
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
        <section className="grid gap-2 rounded-xl border border-linha p-3">
          <p className="text-sm font-semibold text-verde">1. Peça a lista para uma IA</p>
          <p className="text-xs text-texto-suave">
            Copie a instrução (já vai com os seus produtos e preços), cole no ChatGPT, Claude ou outra IA e escreva no fim os combos que você quer.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="contorno" onClick={() => void copiar()}>
              <ClipboardCopy className="size-4" /> {copiado ? "Instrução copiada!" : "Copiar instrução para a IA"}
            </Button>
            <Button variant="fantasma" onClick={() => setVerInstrucao(!verInstrucao)}>
              {verInstrucao ? "Esconder instrução" : "Ver instrução"}
            </Button>
          </div>
          {verInstrucao && <Textarea readOnly rows={8} maxLength={200000} value={instrucao} aria-label="Instrução para a IA" className="font-mono text-xs" />}
        </section>
        <section className="grid gap-2">
          <p className="text-sm font-semibold text-verde">2. Cole aqui a lista que a IA devolveu</p>
          <p className="text-xs text-texto-suave">Uma linha por combo: Nome | Tipo | Linha | Preço | % do lucro | 1x Produto + 2x Produto…</p>
          <Textarea rows={6} maxLength={50000} value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Lista de combos" placeholder="Combo Whisky Red Label + 2 Monster | Whisky | Especial | 135,00 |  | 1x Whisky Red Label 1L + 2x Energético Monster 473ml + 3x Gelo" />
        </section>
        {lidos.length > 0 && (
          <section className="grid gap-2">
            <p className="text-sm font-semibold text-verde">
              3. Confira ({aCriar.length} de {lidos.length} prontos)
            </p>
            <ul className="grid gap-2">
              {lidos.map((c) => (
                <li key={c.linha} className={cn("rounded-xl border p-3 text-sm", pronto(c) && !repetido(c) ? "border-linha" : "border-perigo/50 bg-perigo/5")}>
                  <p className="font-semibold text-verde">
                    {c.nome || `Linha ${c.linha}`}{" "}
                    <span className="font-normal text-texto-suave">
                      · {c.grupo || "—"} · {c.linhaCombo || "—"} · {c.pct !== null ? `preço automático (${numero(c.pct, 2)}% do lucro)` : c.preco !== null ? moeda(c.preco) : "sem preço"}
                    </span>
                  </p>
                  {c.erro && <p className="text-xs font-medium text-perigo">Linha {c.linha}: {c.erro}</p>}
                  {!c.erro && repetido(c) && <p className="text-xs font-medium text-perigo">O mesmo produto está duas vezes neste combo.</p>}
                  <div className="mt-2 grid gap-1">
                    {c.itens.map((it, n) => {
                      const valor = produtoDe(c.linha, n, it.produto_id);
                      return (
                        <div key={n} className="grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-2 sm:grid-cols-[3rem_12rem_minmax(0,1fr)]">
                          <span className="tabular-nums">{numero(it.quantidade)} ×</span>
                          <span className={cn("hidden truncate sm:block", !valor && "text-perigo")} title={it.texto}>
                            {it.texto}
                          </span>
                          <Select
                            aria-label={`Produto para ${it.texto}`}
                            value={valor}
                            onChange={(e) => setEscolhas((x) => ({ ...x, [`${c.linha}:${n}`]: e.target.value }))}
                          >
                            <option value="">Escolha… (não achei “{it.texto}”)</option>
                            {componentes.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.nome}
                              </option>
                            ))}
                          </Select>
                        </div>
                      );
                    })}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
        {temCombos && (
          <label className="flex items-start gap-2 text-sm text-verde">
            <input type="checkbox" className="mt-1" checked={limparAntes} onChange={(e) => setLimparAntes(e.target.checked)} />
            <span>
              <strong>Apagar os combos atuais</strong> antes de criar estes (os produtos e as vendas já feitas não mudam)
            </span>
          </label>
        )}
        {erro && <Aviso tom="erro">{erro}</Aviso>}
      </div>
    </Dialogo>
  );
}
