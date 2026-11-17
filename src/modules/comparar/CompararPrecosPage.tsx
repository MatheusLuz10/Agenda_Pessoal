import { useMemo, useState } from "react";
import { ChevronDown, Copy, FileSpreadsheet, FileText, MessageSquareText, Scale, Trash2, TrendingDown, TrendingUp } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { Aviso, Carregando, Vazio } from "@/modules/deu-sede/components/ui/aviso";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { CampoBusca, Segmentado } from "@/modules/deu-sede/components/ui/filtros";
import { Select } from "@/modules/deu-sede/components/ui/input";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { exportarExcel, exportarPdf, type Relatorio } from "@/modules/deu-sede/exportar";
import { cn } from "@/lib/utils";
import {
  COLUNAS_RELATORIO,
  compararPrecos,
  dataCp,
  descreverEmbalagem,
  linhasRelatorio,
  moedaCp,
  pctCp,
  resumoComparacao,
  textoComparacao,
  unitario,
  type CpDados,
  type Filtros,
  type LinhaComparacao,
} from "@/modules/comparar/comparacao";
import { Categorias, Fornecedores, LancarPrecos, Produtos } from "@/modules/comparar/cadastros";

// ABA "COMPARAR PREÇOS" (feita do zero, migração 0037): cadastros próprios
// de fornecedores, categorias e produtos; preços lançados aqui; comparação
// por filtros com Excel, PDF e texto na tela.

type Parte = "comparar" | "lancar" | "fornecedores" | "produtos" | "categorias";

export function CompararPrecosPage() {
  const { dados, erro } = useConsulta<CpDados>("cp_dados");
  const [parte, setParte] = useState<Parte>("comparar");
  return (
    <>
      <PageHeader title="Comparar preços" description="Cadastre fornecedores e produtos, lance os preços e veja quem vende mais barato. Compara pelo preço por unidade." />
      <div className="mb-4">
        <Segmentado
          rotulo="Partes da comparação"
          valor={parte}
          aoMudar={setParte}
          opcoes={[
            { valor: "comparar", rotulo: "Comparar" },
            { valor: "lancar", rotulo: "Lançar preços" },
            { valor: "fornecedores", rotulo: "Fornecedores" },
            { valor: "produtos", rotulo: "Produtos" },
            { valor: "categorias", rotulo: "Categorias" },
          ]}
        />
      </div>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {!dados && !erro && <Carregando />}
      {dados && parte === "comparar" && <Comparar dados={dados} irPara={setParte} />}
      {dados && parte === "lancar" && <LancarPrecos dados={dados} />}
      {dados && parte === "fornecedores" && <Fornecedores dados={dados} />}
      {dados && parte === "produtos" && <Produtos dados={dados} />}
      {dados && parte === "categorias" && <Categorias dados={dados} />}
    </>
  );
}

function Comparar({ dados, irPara }: { dados: CpDados; irPara: (p: Parte) => void }) {
  const [f, setF] = useState<Filtros>({ variacao: "todas" });
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const [texto, setTexto] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [exportando, setExportando] = useState(false);
  const linhas = useMemo(() => compararPrecos(dados, f), [dados, f]);
  const resumo = resumoComparacao(linhas);
  const ativos = dados.fornecedores.filter((x) => x.ativo);

  const grupos = useMemo(() => {
    const m = new Map<string, LinhaComparacao[]>();
    for (const l of linhas) m.set(l.produto.id, [...(m.get(l.produto.id) ?? []), l]);
    return [...m.values()];
  }, [linhas]);

  function descreverFiltros(): string[] {
    const out: string[] = [];
    const cat = (id?: string) => dados.categorias.find((c) => c.id === id)?.nome;
    if (f.categoriaProduto) out.push(`Categoria do produto: ${cat(f.categoriaProduto)}`);
    if (f.categoriaFornecedor) out.push(`Categoria do fornecedor: ${cat(f.categoriaFornecedor)}`);
    if (f.fornecedores?.length) out.push(`Fornecedores: ${f.fornecedores.map((id) => dados.fornecedores.find((x) => x.id === id)?.nome).join(", ")}`);
    if (f.busca) out.push(`Busca: ${f.busca}`);
    if (f.soDoisOuMais) out.push("Só produtos com 2 ou mais fornecedores");
    if (f.variacao === "subiu") out.push("Só os que subiram");
    if (f.variacao === "baixou") out.push("Só os que baixaram");
    return out;
  }
  function relatorio(): Relatorio {
    return {
      titulo: "Comparação de preços",
      empresa: "Distribuidora DEU SEDE!",
      subtitulo: "Comparação de fornecedores",
      periodo: `Preços atuais em ${new Date().toLocaleDateString("pt-BR")}`,
      filtros: descreverFiltros(),
      resumo: [
        ["Produtos", String(resumo.produtos)],
        ["Com 2 ou mais fornecedores", String(resumo.comConcorrencia)],
        ["Preços que subiram", String(resumo.subiram)],
        ["Preços que baixaram", String(resumo.baixaram)],
        ...(resumo.vencedores[0]
          ? ([["Mais barato em mais produtos", `${resumo.vencedores.filter((v) => v[1] === resumo.vencedores[0][1]).map((v) => v[0]).join(", ")} (${resumo.vencedores[0][1]} cada)`]] as [string, string][])
          : []),
      ],
      tabelas: [{ titulo: "Preços por fornecedor", colunas: COLUNAS_RELATORIO, linhas: linhasRelatorio(linhas) }],
      observacao: "Comparação pelo preço por unidade. Variação: preço atual sobre o anterior do mesmo fornecedor.",
    };
  }
  async function exportar(tipo: "excel" | "pdf") {
    setErro(null);
    setExportando(true);
    try {
      await (tipo === "pdf" ? exportarPdf(relatorio()) : exportarExcel(relatorio()));
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setExportando(false);
    }
  }
  async function apagarPreco(id: string) {
    if (!window.confirm("Apagar este preço lançado?")) return;
    try {
      await executar("cp_excluir_preco", { id });
    } catch (e) {
      setErro((e as Error).message);
    }
  }
  const alternar = (id: string) =>
    setAbertos((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  if (!dados.fornecedores.length || !dados.produtos.length || !dados.precos.length)
    return (
      <Vazio icone={Scale} titulo="Ainda não há o que comparar">
        <span className="flex flex-col items-center gap-2">
          Cadastre os fornecedores e os produtos e lance os preços.
          <span className="flex flex-wrap justify-center gap-2">
            <Button variant="contorno" onClick={() => irPara("fornecedores")}>
              Fornecedores
            </Button>
            <Button variant="contorno" onClick={() => irPara("produtos")}>
              Produtos
            </Button>
            <Button onClick={() => irPara("lancar")}>Lançar preços</Button>
          </span>
        </span>
      </Vazio>
    );

  return (
    <div>
      {/* filtros */}
      <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <CampoBusca valor={f.busca ?? ""} aoMudar={(v) => setF({ ...f, busca: v })} placeholder="Produto" />
        <Select aria-label="Categoria do produto" value={f.categoriaProduto ?? ""} onChange={(e) => setF({ ...f, categoriaProduto: e.target.value || undefined })}>
          <option value="">Categoria do produto</option>
          {dados.categorias.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
        </Select>
        <Select aria-label="Categoria do fornecedor" value={f.categoriaFornecedor ?? ""} onChange={(e) => setF({ ...f, categoriaFornecedor: e.target.value || undefined })}>
          <option value="">Categoria do fornecedor</option>
          {dados.categorias.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
        </Select>
        <Select aria-label="Variação de preço" value={f.variacao ?? "todas"} onChange={(e) => setF({ ...f, variacao: e.target.value as Filtros["variacao"] })}>
          <option value="todas">Subiu ou baixou</option>
          <option value="subiu">Só os que subiram</option>
          <option value="baixou">Só os que baixaram</option>
        </Select>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-sm text-texto-suave">Fornecedores:</span>
        {ativos.map((x) => {
          const on = f.fornecedores?.includes(x.id);
          return (
            <button
              key={x.id}
              type="button"
              aria-pressed={!!on}
              onClick={() => setF({ ...f, fornecedores: on ? f.fornecedores!.filter((i) => i !== x.id) : [...(f.fornecedores ?? []), x.id] })}
              className={cn("h-8 rounded-full border px-3 text-sm", on ? "border-verde bg-verde text-creme" : "border-linha bg-superficie text-verde hover:bg-offwhite")}
            >
              {x.nome}
            </button>
          );
        })}
        {!!f.fornecedores?.length && (
          <button type="button" onClick={() => setF({ ...f, fornecedores: [] })} className="text-sm text-texto-suave underline">
            todos
          </button>
        )}
        <label className="ml-auto flex items-center gap-2 text-sm text-verde">
          <input type="checkbox" className="size-4 accent-verde" checked={!!f.soDoisOuMais} onChange={(e) => setF({ ...f, soDoisOuMais: e.target.checked })} />
          Só com 2 ou mais fornecedores
        </label>
      </div>

      {/* resumo e saídas */}
      <div className="mb-3 flex flex-col gap-3 rounded-2xl border border-linha bg-superficie p-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-texto-suave">
          <strong className="text-verde">{resumo.produtos}</strong> produtos · <strong className="text-verde">{resumo.comConcorrencia}</strong> com 2+ fornecedores ·{" "}
          <span className="text-perigo">{resumo.subiram} subiram</span> · <span className="text-sucesso">{resumo.baixaram} baixaram</span>
          {resumo.vencedores[0] && (
            <>
              {" "}
              · mais barato em mais produtos:{" "}
              <strong className="text-verde">
                {resumo.vencedores
                  .filter((v) => v[1] === resumo.vencedores[0][1])
                  .map((v) => v[0])
                  .join(", ")}
              </strong>{" "}
              ({resumo.vencedores[0][1]} cada)
            </>
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="contorno" size="sm" onClick={() => setTexto(textoComparacao(linhas))} disabled={!linhas.length}>
            <MessageSquareText className="size-4" /> Ver em texto
          </Button>
          <Button variant="contorno" size="sm" onClick={() => void exportar("excel")} disabled={!linhas.length || exportando}>
            <FileSpreadsheet className="size-4" /> Excel
          </Button>
          <Button variant="contorno" size="sm" onClick={() => void exportar("pdf")} disabled={!linhas.length || exportando}>
            <FileText className="size-4" /> PDF
          </Button>
        </div>
      </div>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {!linhas.length && <Vazio icone={Scale} titulo="Nada com esses filtros">Mude ou limpe os filtros.</Vazio>}

      {/* tabela agrupada por produto */}
      <div className="flex flex-col gap-3">
        {grupos.map((g) => (
          <section key={g[0].produto.id} className="overflow-hidden rounded-2xl border border-linha bg-superficie">
            <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-linha bg-offwhite px-4 py-2">
              <h3 className="font-bold text-verde">
                {g[0].produto.nome} {g[0].categoria && <span className="text-xs font-normal text-texto-suave">· {g[0].categoria}</span>}
              </h3>
              {g.length >= 2 && (
                <span className="text-xs text-texto-suave">
                  de {moedaCp(g[0].menorMercado, 4)} a {moedaCp(g[0].maiorMercado, 4)} por unidade · diferença {pctCp(((g[0].maiorMercado - g[0].menorMercado) / g[0].menorMercado) * 100)}
                </span>
              )}
            </header>
            <div className="hidden grid-cols-[minmax(0,1.3fr)_7rem_6.5rem_7rem_8.5rem_7rem_7.5rem_1.5rem] gap-2 px-4 pt-2 text-[11px] font-semibold tracking-wide text-texto-suave uppercase lg:grid">
              <span>Fornecedor</span>
              <span>Embalagem</span>
              <span className="text-right">Preço</span>
              <span className="text-right">Por unidade</span>
              <span className="text-right">Menor / maior já cobrado</span>
              <span className="text-right">Desde o anterior</span>
              <span className="text-right">Vs mais barato</span>
              <span />
            </div>
            <ul className="divide-y divide-linha">
              {g.map((l) => {
                const chave = `${l.produto.id}|${l.fornecedor.id}`;
                const aberto = abertos.has(chave);
                const historico = dados.precos
                  .filter((p) => p.produto_id === l.produto.id && p.fornecedor_id === l.fornecedor.id)
                  .sort((a, b) => b.data.localeCompare(a.data) || b.criado_em.localeCompare(a.criado_em));
                return (
                  <li key={chave} className={cn(l.maisBarato && l.nFornecedores >= 2 && "bg-amarelo/10")}>
                    <button
                      type="button"
                      onClick={() => alternar(chave)}
                      aria-expanded={aberto}
                      className="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 px-4 py-2.5 text-left text-sm hover:bg-offwhite lg:grid-cols-[minmax(0,1.3fr)_7rem_6.5rem_7rem_8.5rem_7rem_7.5rem_1.5rem] lg:items-center lg:gap-2"
                    >
                      <span className="min-w-0 font-semibold text-verde">
                        {l.fornecedor.nome}
                        {l.maisBarato && l.nFornecedores >= 2 && (
                          <Badge tone="verde" className="ml-2">
                            Mais barato
                          </Badge>
                        )}
                        <span className="block text-xs font-normal text-texto-suave">
                          {dataCp(l.atual.data)}
                          {l.fornecedor.prazo_entrega_dias !== null && ` · entrega ${l.fornecedor.prazo_entrega_dias} d`}
                          {l.fornecedor.pedido_minimo !== null && ` · mín. ${moedaCp(Number(l.fornecedor.pedido_minimo))}`}
                        </span>
                      </span>
                      <span className="text-right font-bold text-verde tabular-nums lg:hidden">{moedaCp(unitario(l.atual), 4)}/un</span>
                      <span className="text-xs text-texto-suave lg:text-sm">{descreverEmbalagem(l.atual)}</span>
                      <span className="text-right text-xs tabular-nums lg:text-sm">{moedaCp(Number(l.atual.preco))}</span>
                      <span className="hidden text-right font-bold text-verde tabular-nums lg:block">{moedaCp(unitario(l.atual), 4)}</span>
                      <span className="text-xs text-texto-suave tabular-nums lg:text-right lg:text-sm">
                        <span className="lg:hidden">já cobrou </span>
                        {moedaCp(l.menorHistorico, 4)} / {moedaCp(l.maiorHistorico, 4)}
                      </span>
                      <span
                        className={cn(
                          "flex items-center gap-1 text-xs font-semibold tabular-nums lg:justify-end lg:text-sm",
                          l.variacaoAnterior === null ? "text-texto-suave" : l.variacaoAnterior > 0 ? "text-perigo" : l.variacaoAnterior < 0 ? "text-sucesso" : "text-texto-suave",
                        )}
                      >
                        {l.variacaoAnterior !== null && l.variacaoAnterior > 0 && <TrendingUp className="size-3.5" />}
                        {l.variacaoAnterior !== null && l.variacaoAnterior < 0 && <TrendingDown className="size-3.5" />}
                        {l.variacaoAnterior === null ? "1º preço" : pctCp(l.variacaoAnterior)}
                      </span>
                      <span className={cn("text-right text-xs font-semibold tabular-nums lg:text-sm", l.acimaDoMenor > 0 ? "text-perigo" : "text-sucesso")}>
                        {l.nFornecedores < 2 ? "único" : l.acimaDoMenor > 0 ? pctCp(l.acimaDoMenor) : "—"}
                      </span>
                      <ChevronDown className={cn("hidden size-4 text-texto-suave transition-transform lg:block", aberto && "rotate-180")} />
                    </button>
                    {aberto && (
                      <div className="border-t border-linha bg-fundo px-4 py-2">
                        <p className="mb-1 text-xs font-semibold text-texto-suave uppercase">Preços lançados ({historico.length})</p>
                        <ul className="text-sm">
                          {historico.map((h) => (
                            <li key={h.id} className="flex flex-wrap items-center gap-x-3 py-1">
                              <span className="w-20 tabular-nums">{dataCp(h.data)}</span>
                              <span>
                                {moedaCp(Number(h.preco))} {descreverEmbalagem(h)}
                              </span>
                              <span className="text-texto-suave tabular-nums">{moedaCp(unitario(h), 4)}/un</span>
                              {h.autor && <span className="text-xs text-texto-suave">por {h.autor}</span>}
                              {h.observacao && <span className="text-xs text-texto-suave">· {h.observacao}</span>}
                              <button type="button" aria-label="Apagar este preço" onClick={() => void apagarPreco(h.id)} className="ml-auto text-texto-suave hover:text-perigo">
                                <Trash2 className="size-4" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      {texto !== null && (
        <Dialogo aberto titulo="Comparação em texto" aoFechar={() => setTexto(null)}>
          <pre className="max-h-[55vh] overflow-auto rounded-xl bg-offwhite p-3 text-xs whitespace-pre-wrap text-texto">{texto}</pre>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <Button
              variant="contorno"
              onClick={() => {
                void navigator.clipboard?.writeText(texto).catch(() => undefined);
              }}
            >
              <Copy className="size-4" /> Copiar
            </Button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(texto)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-verde px-4 text-sm font-semibold text-creme"
            >
              <MessageSquareText className="size-4" /> Mandar no WhatsApp
            </a>
          </div>
        </Dialogo>
      )}
    </div>
  );
}
