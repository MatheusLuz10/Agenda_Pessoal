import { useMemo, useState } from "react";
import { Columns3, FileDown, FileSpreadsheet, FileText } from "lucide-react";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { CampoBusca } from "@/modules/deu-sede/components/ui/filtros";
import { Select } from "@/modules/deu-sede/components/ui/input";
import { Secao, Tabela } from "@/modules/deu-sede/components/ui/secao";
import { useConsulta } from "@/modules/deu-sede/data/cliente";
import { useCadastros } from "@/modules/deu-sede/data/hooks";
import type { Empresa, ItemEstoque } from "@/modules/deu-sede/data/tipos";
import { exportarExcel, exportarPdf, exportarWord, type Relatorio } from "@/modules/deu-sede/exportar";
import { dataHoraBR, moeda, numero } from "@/modules/deu-sede/domain/formatos";
import {
  COLUNAS_CADASTRO,
  FILTROS_CADASTRO,
  filtrarLinhas,
  montarLinhas,
  valorCelula,
  type ColunaCadastro,
  type FiltrosCadastro,
  type LinhaCadastro,
} from "@/modules/deu-sede/domain/relatorioCadastroProdutos";
import { cn } from "@/lib/utils";

const CHAVE_COLUNAS = "deusede.relatorio.produtos.colunas";

function lerColunas(): Set<string> {
  try {
    const t = localStorage.getItem(CHAVE_COLUNAS);
    if (t) return new Set(JSON.parse(t) as string[]);
  } catch {
    /* sem armazenamento */
  }
  return new Set(COLUNAS_CADASTRO.filter((c) => c.padrao).map((c) => c.chave));
}

// Tabela inteira de produtos com os complementos (estoque, custo, preço,
// margem, fornecedores…). Escolha filtros e colunas, veja a prévia e gere o
// relatório em PDF, Word ou Excel com exatamente o que está na tela.
export function RelatorioCadastroProdutos() {
  const { dados: cad, erro, categorias, fornecedores, vinculosPorProduto } = useCadastros();
  const estoque = useConsulta<ItemEstoque[]>("estoque");
  const empresa = useConsulta<Empresa | null>("empresa");
  const [f, setF] = useState<FiltrosCadastro>(FILTROS_CADASTRO);
  const [colunas, setColunas] = useState<Set<string>>(lerColunas);
  const [escolhendo, setEscolhendo] = useState(false);
  const [exportando, setExportando] = useState<string | null>(null);
  const [erroExport, setErroExport] = useState<string | null>(null);
  const mudar = (c: Partial<FiltrosCadastro>) => setF((x) => ({ ...x, ...c }));

  const linhas = useMemo(
    () => (cad ? montarLinhas(cad.produtos, categorias, fornecedores, vinculosPorProduto, Array.isArray(estoque.dados) ? estoque.dados : []) : []),
    [cad, categorias, fornecedores, vinculosPorProduto, estoque.dados],
  );
  const lista = useMemo(() => filtrarLinhas(linhas, f, vinculosPorProduto), [linhas, f, vinculosPorProduto]);
  const cols = COLUNAS_CADASTRO.filter((c) => colunas.has(c.chave));
  const soma = (c: ColunaCadastro) => lista.reduce((s, l) => s + (Number(l[c.chave]) || 0), 0);

  function alternar(chave: string) {
    setColunas((atual) => {
      const n = new Set(atual);
      if (n.has(chave)) n.delete(chave);
      else n.add(chave);
      if (n.size === 0) return atual;
      try {
        localStorage.setItem(CHAVE_COLUNAS, JSON.stringify([...n]));
      } catch {
        /* sem armazenamento */
      }
      return n;
    });
  }

  function descreverFiltros(): string[] {
    const l: string[] = [];
    l.push(f.situacao === "ativos" ? "Só ativos" : f.situacao === "inativos" ? "Só inativos" : "Ativos e inativos");
    if (f.tipo !== "todos") l.push(f.tipo === "venda" ? "Só produtos de venda" : "Só consumo interno");
    if (f.categoria) l.push(`Categoria: ${categorias.get(f.categoria)?.nome ?? ""}`);
    if (f.fornecedor) l.push(f.fornecedor === "sem" ? "Sem fornecedor" : `Fornecedor: ${fornecedores.get(f.fornecedor)?.nome ?? ""}`);
    if (f.estoque !== "todos") l.push(f.estoque === "com" ? "Com estoque" : f.estoque === "sem" ? "Sem estoque" : "Abaixo do mínimo");
    if (f.semPreco) l.push("Sem preço de venda");
    if (f.semCusto) l.push("Sem custo");
    if (f.busca.trim()) l.push(`Busca: “${f.busca.trim()}”`);
    return l;
  }

  async function exportar(tipo: "pdf" | "word" | "excel") {
    const custo = lista.reduce((s, l) => s + l.valor_custo, 0);
    const venda = lista.reduce((s, l) => s + l.valor_venda, 0);
    const rel: Relatorio = {
      titulo: "Relatório de produtos",
      subtitulo: "Cadastro de produtos",
      empresa: empresa.dados?.nome || "DEU SEDE!",
      periodo: `Posição em ${dataHoraBR(new Date().toISOString())}`,
      filtros: descreverFiltros(),
      resumo: [
        ["Produtos no relatório", String(lista.length)],
        ["Com estoque", String(lista.filter((l) => l.estoque_un > 0).length)],
        ["Estoque a preço de custo", moeda(custo)],
        ["Estoque a preço de venda", moeda(venda)],
        ["Sem preço de venda", String(lista.filter((l) => l.venda_un === null && l.tipo === "Venda").length)],
        ["Sem custo", String(lista.filter((l) => l.custo_un === null).length)],
      ],
      tabelas: [
        {
          titulo: "Produtos",
          colunas: cols.map((c) => ({ titulo: c.titulo, formato: c.formato })),
          linhas: lista.map((l) => cols.map((c) => valorCelula(l, c))),
          totais: cols.some((c) => c.somar) ? cols.map((c, i) => (c.somar ? soma(c) : i === 0 ? "Total" : null)) : undefined,
        },
      ],
    };
    setExportando(tipo);
    setErroExport(null);
    try {
      if (tipo === "pdf") await exportarPdf(rel);
      else if (tipo === "word") exportarWord(rel);
      else await exportarExcel(rel);
    } catch (e) {
      setErroExport((e as Error).message);
    } finally {
      setExportando(null);
    }
  }

  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (!cad) return <Carregando />;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <Card className="grid gap-3 p-3">
        <p className="text-sm font-semibold text-verde">Filtros do relatório</p>
        <CampoBusca valor={f.busca} aoMudar={(busca) => mudar({ busca })} placeholder="Nome, marca ou código" />
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Select aria-label="Categoria" value={f.categoria} onChange={(e) => mudar({ categoria: e.target.value })}>
            <option value="">Todas as categorias</option>
            {cad.categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </Select>
          <Select aria-label="Fornecedor" value={f.fornecedor} onChange={(e) => mudar({ fornecedor: e.target.value })}>
            <option value="">Todos os fornecedores</option>
            <option value="sem">Sem fornecedor</option>
            {cad.fornecedores.map((x) => (
              <option key={x.id} value={x.id}>
                {x.nome}
              </option>
            ))}
          </Select>
          <Select aria-label="Situação" value={f.situacao} onChange={(e) => mudar({ situacao: e.target.value as FiltrosCadastro["situacao"] })}>
            <option value="ativos">Só ativos</option>
            <option value="inativos">Só inativos</option>
            <option value="todos">Ativos e inativos</option>
          </Select>
          <Select aria-label="Tipo" value={f.tipo} onChange={(e) => mudar({ tipo: e.target.value as FiltrosCadastro["tipo"] })}>
            <option value="todos">Venda e consumo interno</option>
            <option value="venda">Só produtos de venda</option>
            <option value="interno">Só consumo interno</option>
          </Select>
          <Select aria-label="Estoque" value={f.estoque} onChange={(e) => mudar({ estoque: e.target.value as FiltrosCadastro["estoque"] })}>
            <option value="todos">Com e sem estoque</option>
            <option value="com">Só com estoque</option>
            <option value="sem">Só sem estoque</option>
            <option value="abaixo">Abaixo do mínimo</option>
          </Select>
          <Select aria-label="Ordem" value={f.ordem} onChange={(e) => mudar({ ordem: e.target.value as FiltrosCadastro["ordem"] })}>
            <option value="categoria">Ordem: categoria e nome</option>
            <option value="nome">Ordem: nome</option>
            <option value="estoque">Ordem: maior estoque</option>
            <option value="valor">Ordem: maior valor a custo</option>
            <option value="margem">Ordem: menor margem</option>
          </Select>
          <label className="flex min-h-11 items-center gap-2 text-sm text-verde">
            <input type="checkbox" checked={f.semPreco} onChange={(e) => mudar({ semPreco: e.target.checked })} /> Só sem preço de venda
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm text-verde">
            <input type="checkbox" checked={f.semCusto} onChange={(e) => mudar({ semCusto: e.target.checked })} /> Só sem custo
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-linha pt-3">
          <Button variant={escolhendo ? "secundario" : "contorno"} onClick={() => setEscolhendo(!escolhendo)} aria-expanded={escolhendo}>
            <Columns3 className="size-4" /> Colunas ({cols.length} de {COLUNAS_CADASTRO.length})
          </Button>
          <span className="min-w-0 flex-1 text-sm text-texto-suave">
            {lista.length} {lista.length === 1 ? "produto" : "produtos"} no relatório
          </span>
          <Button variant="contorno" disabled={!!exportando || lista.length === 0} onClick={() => void exportar("pdf")}>
            <FileDown className="size-4" /> {exportando === "pdf" ? "Gerando…" : "PDF"}
          </Button>
          <Button variant="contorno" disabled={!!exportando || lista.length === 0} onClick={() => void exportar("word")}>
            <FileText className="size-4" /> Word
          </Button>
          <Button variant="contorno" disabled={!!exportando || lista.length === 0} onClick={() => void exportar("excel")}>
            <FileSpreadsheet className="size-4" /> {exportando === "excel" ? "Gerando…" : "Excel"}
          </Button>
        </div>
        {escolhendo && (
          <div className="grid gap-1 rounded-xl border border-linha p-3 sm:grid-cols-2 lg:grid-cols-4" role="group" aria-label="Colunas do relatório">
            {COLUNAS_CADASTRO.map((c) => (
              <label key={c.chave} className="flex items-center gap-2 py-1 text-sm text-verde">
                <input type="checkbox" checked={colunas.has(c.chave)} onChange={() => alternar(c.chave)} /> {c.titulo}
              </label>
            ))}
            <div className="flex gap-3 pt-1 sm:col-span-2 lg:col-span-4">
              <button
                type="button"
                className="text-sm font-medium text-marrom underline"
                onClick={() => {
                  const todas = new Set<string>(COLUNAS_CADASTRO.map((c) => c.chave));
                  setColunas(todas);
                  try {
                    localStorage.setItem(CHAVE_COLUNAS, JSON.stringify([...todas]));
                  } catch {
                    /* sem armazenamento */
                  }
                }}
              >
                Marcar todas
              </button>
              <button
                type="button"
                className="text-sm font-medium text-marrom underline"
                onClick={() => {
                  const padrao = new Set<string>(COLUNAS_CADASTRO.filter((c) => c.padrao).map((c) => c.chave));
                  setColunas(padrao);
                  try {
                    localStorage.removeItem(CHAVE_COLUNAS);
                  } catch {
                    /* sem armazenamento */
                  }
                }}
              >
                Voltar ao padrão
              </button>
            </div>
          </div>
        )}
        {erroExport && <Aviso tom="erro">{erroExport}</Aviso>}
      </Card>

      <Secao titulo="Prévia do relatório" descricao="O PDF, o Word e o Excel saem com estas colunas e estes produtos." semPadding>
        <Tabela semBusca>
          <thead>
            <tr>
              {cols.map((c) => (
                <th key={c.chave} className={cn(c.formato && c.formato !== "data" && "num")}>
                  {c.titulo}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lista.slice(0, 300).map((l) => (
              <tr key={l.id} className={cn(l.situacao === "Inativo" && "text-texto-suave")}>
                {cols.map((c) => (
                  <td key={c.chave} className={cn(c.formato && c.formato !== "data" && "num", c.chave === "nome" && "font-semibold text-verde")}>
                    {mostrar(l, c)}
                  </td>
                ))}
              </tr>
            ))}
            {cols.some((c) => c.somar) && lista.length > 0 && (
              <tr className="bg-offwhite/60 font-semibold">
                {cols.map((c, i) => (
                  <td key={c.chave} className={cn(c.formato && c.formato !== "data" && "num")}>
                    {c.somar ? (c.formato === "moeda" ? moeda(soma(c)) : numero(soma(c))) : i === 0 ? "Total" : ""}
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </Tabela>
        {lista.length > 300 && <p className="px-4 pb-3 text-xs text-texto-suave">A prévia mostra 300; o relatório sai com os {lista.length}.</p>}
      </Secao>
    </div>
  );
}

function mostrar(l: LinhaCadastro, c: ColunaCadastro): string {
  const v = valorCelula(l, c);
  if (v === null || v === "") return "—";
  if (c.formato === "moeda") return moeda(Number(v));
  if (c.formato === "moeda4") return Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 4 });
  if (c.formato === "numero") return numero(Number(v));
  if (c.formato === "data") {
    const [y, m, d] = String(v).slice(0, 10).split("-");
    return `${d}/${m}/${y}`;
  }
  return String(v);
}
