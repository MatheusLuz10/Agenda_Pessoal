import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ChevronDown, Coffee, Merge, ShoppingCart, SlidersHorizontal, EyeOff, Eye, Package, Pencil, Plus, Tag, Trash2, X } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { Button, LinkBotao } from "@/modules/deu-sede/components/ui/button";
import { Aviso, Carregando, Vazio } from "@/modules/deu-sede/components/ui/aviso";
import { CampoBusca, Segmentado } from "@/modules/deu-sede/components/ui/filtros";
import { Campo, Input, Interruptor, Select } from "@/modules/deu-sede/components/ui/input";
import { Confirmar } from "@/modules/deu-sede/components/ui/dialogo";
import { PrecoVendaDialogo } from "@/modules/deu-sede/components/PrecoVendaDialogo";
import { rota } from "@/modules/deu-sede/config/modules";
import { chamar, executar, invalidar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { useCadastros } from "@/modules/deu-sede/data/hooks";
import type { Embalagem, ItemEstoque, Produto } from "@/modules/deu-sede/data/tipos";
import { arredondar, contemBusca, descreverEmbalagem, descreverVolume, lerDecimal, moeda, moedaUnitaria, numero } from "@/modules/deu-sede/domain/formatos";
import { cn } from "@/lib/utils";
import { ChurrasquinhoPainel } from "@/modules/deu-sede/pages/produtos/ChurrasquinhoPainel";
import { CopaoPainel } from "@/modules/deu-sede/pages/produtos/CopaoPainel";
import { EditarEmGrupo } from "./EditarEmGrupo";
import { CombosPainel } from "./CombosPainel";
import { AvisoDaAba } from "@/modules/deu-sede/components/AvisoDaAba";
import { totaisProdutos } from "@/modules/deu-sede/domain/totaisProdutos";

type FiltroStatus = "ativos" | "inativos" | "todos";
type FiltroEstoque = "todos" | "com" | "sem" | "abaixo" | "sem_preco";
/** Abas: produtos de venda ou de consumo interno (0046). Marcar "Consumo
 *  interno" tira o produto da aba Produtos e o leva para a aba própria. */
type Aba = "produtos" | "interno" | "combo" | "churrasquinho" | "copao";
/** na URL: ?aba=consumo-interno */
const ABA_INTERNO = "consumo-interno";
/** ?aba=combos: combos de bebidas (0064; desde a 0068 não são produtos) */
const ABA_COMBO = "combos";
/** ?aba=churrasquinho: produto especial (0077), sem estoque */
const ABA_CHURRAS = "churrasquinho";
/** ?aba=copao: copão (teste, sem estoque; contagem de ml) */
const ABA_COPAO = "copao";
/** Onde a margem de venda é aplicada: todos os ativos, uma categoria ou os marcados. */
type EscopoMargem = "todos" | "categoria" | "selecionados";

const semPrecoDeVenda = (p: Produto) => p.preco_venda === null && p.preco_venda_embalagem === null;

/** Venda da embalagem fechada: o preço próprio dela ou unidade × quantidade. */
function vendaEmbalagem(p: Produto): number | null {
  if (p.preco_venda_embalagem !== null) return Number(p.preco_venda_embalagem);
  return p.preco_venda === null ? null : arredondar(Number(p.preco_venda) * p.unidades_por_embalagem);
}

/** Margem atual sobre o custo (%), ou null sem preço de venda ou sem custo. */
function margemAtual(p: Produto, custoUn: number | null): number | null {
  if (p.preco_venda === null || custoUn === null || custoUn <= 0) return null;
  return (Number(p.preco_venda) / custoUn - 1) * 100;
}

interface LinhaProduto {
  p: Produto;
  categoria: string;
  estoque: ItemEstoque | undefined;
  /** custo por unidade (valor da embalagem ÷ unidades) */
  menorCusto: number | null;
  /** custo da embalagem e qual embalagem (a do preço do fornecedor ou a do produto) */
  custoEmbalagem: number | null;
  embalagemCusto: { tipo: Embalagem; unidades: number };
  fornecedores: number;
}

// Ordenar a lista: o que não tem o valor (sem custo, sem preço…) vai para o fim.
type Ordem =
  | "nome" | "nome_desc" | "codigo" | "categoria" | "embalagem"
  | "estoque_maior" | "estoque_menor" | "custo_un_menor" | "custo_un_maior" | "custo_emb_menor" | "custo_emb_maior"
  | "venda_un_menor" | "venda_un_maior" | "venda_emb_menor" | "venda_emb_maior" | "margem_maior" | "margem_menor" | "recentes";

const ORDENS: { valor: Ordem; rotulo: string }[] = [
  { valor: "nome", rotulo: "Nome (A → Z)" },
  { valor: "nome_desc", rotulo: "Nome (Z → A)" },
  { valor: "codigo", rotulo: "Código" },
  { valor: "categoria", rotulo: "Categoria" },
  { valor: "embalagem", rotulo: "Embalagem" },
  { valor: "estoque_maior", rotulo: "Estoque (maior primeiro)" },
  { valor: "estoque_menor", rotulo: "Estoque (menor primeiro)" },
  { valor: "custo_un_menor", rotulo: "Custo da unidade (menor)" },
  { valor: "custo_un_maior", rotulo: "Custo da unidade (maior)" },
  { valor: "custo_emb_menor", rotulo: "Custo da embalagem (menor)" },
  { valor: "custo_emb_maior", rotulo: "Custo da embalagem (maior)" },
  { valor: "venda_un_menor", rotulo: "Venda da unidade (menor)" },
  { valor: "venda_un_maior", rotulo: "Venda da unidade (maior)" },
  { valor: "venda_emb_menor", rotulo: "Venda da embalagem (menor)" },
  { valor: "venda_emb_maior", rotulo: "Venda da embalagem (maior)" },
  { valor: "margem_maior", rotulo: "Margem (maior)" },
  { valor: "margem_menor", rotulo: "Margem (menor)" },
  { valor: "recentes", rotulo: "Cadastrados por último" },
];
const CHAVE_ORDEM = "deusede:produtos-ordem";

function lerOrdem(): Ordem {
  try {
    const v = localStorage.getItem(CHAVE_ORDEM);
    return ORDENS.some((o) => o.valor === v) ? (v as Ordem) : "nome";
  } catch {
    return "nome";
  }
}

const porNome = (a: LinhaProduto, b: LinhaProduto) => a.p.nome.localeCompare(b.p.nome, "pt-BR");
/** número com os vazios no fim (nos dois sentidos) */
function porNumero(valor: (l: LinhaProduto) => number | null, maiorPrimeiro: boolean) {
  return (a: LinhaProduto, b: LinhaProduto) => {
    const va = valor(a);
    const vb = valor(b);
    if (va === null && vb === null) return porNome(a, b);
    if (va === null) return 1;
    if (vb === null) return -1;
    return (maiorPrimeiro ? vb - va : va - vb) || porNome(a, b);
  };
}

function comparador(ordem: Ordem): (a: LinhaProduto, b: LinhaProduto) => number {
  const estoque = (l: LinhaProduto) => Number(l.estoque?.saldo_unidades ?? 0);
  const vendaUn = (l: LinhaProduto) => (l.p.preco_venda === null ? null : Number(l.p.preco_venda));
  const margem = (l: LinhaProduto) => margemAtual(l.p, l.menorCusto);
  switch (ordem) {
    case "nome_desc":
      return (a, b) => porNome(b, a);
    case "codigo":
      return (a, b) => {
        if (!a.p.codigo || !b.p.codigo) return a.p.codigo ? -1 : b.p.codigo ? 1 : porNome(a, b);
        return a.p.codigo.localeCompare(b.p.codigo, "pt-BR", { numeric: true }) || porNome(a, b);
      };
    case "categoria":
      return (a, b) => a.categoria.localeCompare(b.categoria, "pt-BR") || porNome(a, b);
    case "embalagem":
      return (a, b) => a.p.tipo_embalagem.localeCompare(b.p.tipo_embalagem, "pt-BR") || a.p.unidades_por_embalagem - b.p.unidades_por_embalagem || porNome(a, b);
    case "estoque_maior":
      return porNumero(estoque, true);
    case "estoque_menor":
      return porNumero(estoque, false);
    case "custo_un_menor":
      return porNumero((l) => l.menorCusto, false);
    case "custo_un_maior":
      return porNumero((l) => l.menorCusto, true);
    case "custo_emb_menor":
      return porNumero((l) => l.custoEmbalagem, false);
    case "custo_emb_maior":
      return porNumero((l) => l.custoEmbalagem, true);
    case "venda_un_menor":
      return porNumero(vendaUn, false);
    case "venda_un_maior":
      return porNumero(vendaUn, true);
    case "venda_emb_menor":
      return porNumero((l) => vendaEmbalagem(l.p), false);
    case "venda_emb_maior":
      return porNumero((l) => vendaEmbalagem(l.p), true);
    case "margem_maior":
      return porNumero(margem, true);
    case "margem_menor":
      return porNumero(margem, false);
    case "recentes":
      return (a, b) => (b.p.created_at ?? "").localeCompare(a.p.created_at ?? "") || porNome(a, b);
    default:
      return porNome;
  }
}

/** Linha da lista → entrada dos totais (custo, venda e lucro do estoque). */
function paraTotal({ p, estoque: e, menorCusto }: LinhaProduto) {
  return {
    saldo: Number(e?.saldo_unidades ?? 0),
    // custo do que entrou (última entrada); sem ela, o custo da linha
    custoUnitario: e?.ultimo_custo_unitario != null ? Number(e.ultimo_custo_unitario) : menorCusto,
    precoVenda: p.preco_venda,
    precoVendaEmbalagem: p.preco_venda_embalagem,
    unidadesPorEmbalagem: p.unidades_por_embalagem,
    consumoInterno: !!p.consumo_interno,
  };
}

/** "+42%" (quanto a venda está acima do custo). */
function textoMargem(m: number): string {
  return `${m > 0 ? "+" : ""}${m.toLocaleString("pt-BR", { maximumFractionDigits: m >= 100 || m <= -100 ? 0 : 1 })}%`;
}

/** Margem na tabela: vermelho abaixo do custo, marrom até 15%, verde acima. */
function Margem({ valor }: { valor: number | null }) {
  if (valor === null) return <span className="text-texto-suave">—</span>;
  return (
    <span className={cn("font-semibold", valor < 0 ? "text-perigo" : valor < 15 ? "text-marrom" : "text-sucesso")} title="Venda acima do custo">
      {textoMargem(valor)}
    </span>
  );
}

// "CX", "FD", "PCT"… para o custo da embalagem na linha.
function rotuloEmbalagemCurto(tipo: Embalagem): string {
  return ({ caixa: "cx", fardo: "fd", pack: "pct", engradado: "eng", garrafao: "gf", carteira: "cart", maco: "mç", unidade: "un" } as Record<string, string>)[tipo] ?? tipo;
}

// Guarda o valor enquanto o app está aberto (sessionStorage): sair para
// editar um produto e voltar mantém os filtros. Sem armazenamento, vale só agora.
function useGuardado<T>(nome: string, inicial: T): [T, (v: T) => void] {
  const chave = `deusede.produtos.filtro.${nome}`;
  const [valor, setValor] = useState<T>(() => {
    try {
      const salvo = sessionStorage.getItem(chave);
      return salvo === null ? inicial : (JSON.parse(salvo) as T);
    } catch {
      return inicial;
    }
  });
  function mudar(v: T) {
    setValor(v);
    try {
      sessionStorage.setItem(chave, JSON.stringify(v));
    } catch {
      /* sem armazenamento */
    }
  }
  return [valor, mudar];
}

// Produtos em lista enxuta (nome, código, estoque e custo), sem rolagem
// lateral: tocar no produto abre o resto das informações e as ações.
// Caixas de marcar para desativar/excluir vários de uma vez. "sem preço"
// abre o preço de venda ali mesmo. (O "Colar lista" fica só na entrada de
// estoque: Entrada por nota e Conferir entrega.)
export function ProdutosPage() {
  const { dados, erro, categorias, fornecedores, vinculosPorProduto } = useCadastros();
  const navigate = useNavigate();
  const estoque = useConsulta<ItemEstoque[]>("estoque");
  // filtros e pesquisa ficam guardados: ao voltar de uma alteração, continuam iguais
  const [busca, setBusca] = useGuardado("busca", "");
  const [categoria, setCategoria] = useGuardado("categoria", "");
  const [status, setStatus] = useGuardado<FiltroStatus>("status", "ativos");
  const [filtroEstoque, setFiltroEstoque] = useGuardado<FiltroEstoque>("estoque", "todos");
  const [params, setParams] = useSearchParams();
  // a aba Consumo interno saiu do app: ?aba=consumo-interno abre a aba Produtos
  const aba = (params.get("aba") === ABA_COMBO ? "combo" : params.get("aba") === ABA_CHURRAS ? "churrasquinho" : params.get("aba") === ABA_COPAO ? "copao" : "produtos") as Aba;
  const [novoCombo, setNovoCombo] = useState(false);
  const [filtrosAbertos, setFiltrosAbertos] = useGuardado("abertos", false);
  // fornecedor: "" = todos, "sem" = sem fornecedor, ou o id (classificar por fornecedor)
  const [filtroFornecedor, setFiltroFornecedor] = useGuardado("fornecedor", "");
  const [ordem, setOrdemEstado] = useState<Ordem>(lerOrdem);
  function setOrdem(o: Ordem) {
    setOrdemEstado(o);
    try {
      localStorage.setItem(CHAVE_ORDEM, o);
    } catch {
      /* sem armazenamento: vale só agora */
    }
  }
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const [excluindo, setExcluindo] = useState<string[] | null>(null);
  // 2 marcados: juntar o repetido no original (0057); guarda o id do que FICA
  const [juntando, setJuntando] = useState<string | null>(null);
  // ao excluir: só desativar (guarda o histórico) ou apagar de vez do banco (0049)
  const [modoExclusao, setModoExclusao] = useState<"desativar" | "apagar">("desativar");
  const [resultado, setResultado] = useState<{ tom: "sucesso" | "atencao"; texto: string } | null>(null);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  // produto do "sem preço" tocado: abre o preço de venda rápido
  const [precoDe, setPrecoDe] = useState<LinhaProduto | null>(null);
  const [precificando, setPrecificando] = useState(false);
  const [margem, setMargem] = useState("30");
  const [escopoMargem, setEscopoMargem] = useState<EscopoMargem>("todos");
  const [categoriaMargem, setCategoriaMargem] = useState("");
  const [soSemPreco, setSoSemPreco] = useState(false);
  // 2 ou mais marcados: editar fornecedor, categoria, embalagem, marca e observação juntos
  const [editandoGrupo, setEditandoGrupo] = useState(false);

  // trocar de aba limpa a seleção (os marcados da outra aba não aparecem)
  function mudarAba(nova: Aba) {
    if (nova === aba) return;
    setSelecionados(new Set());
    setAbertos(new Set());
    setParams(
      (atual) => {
        const n = new URLSearchParams(atual);
        if (nova === "interno") n.set("aba", ABA_INTERNO);
        else if (nova === "combo") n.set("aba", ABA_COMBO);
        else if (nova === "churrasquinho") n.set("aba", ABA_CHURRAS);
        else if (nova === "copao") n.set("aba", ABA_COPAO);
        else n.delete("aba");
        return n;
      },
      { replace: true },
    );
  }

  // combos (0068) não são produtos: só a contagem da aba
  const combosLista = useConsulta<{ id: string; ativo: boolean }[]>("listar_combos");
  const qtdCombos = (Array.isArray(combosLista.dados) ? combosLista.dados : []).filter((c) => status === "todos" || c.ativo === (status === "ativos")).length;
  const estoquePorProduto = useMemo(() => new Map((estoque.dados ?? []).map((e) => [e.produto_id, e])), [estoque.dados]);

  const todas: LinhaProduto[] = useMemo(
    () =>
      (dados?.produtos ?? [])
        .map((p) => {
          const precos = (vinculosPorProduto.get(p.id) ?? []).filter((v) => v.ativo && v.preco_unitario !== null);
          const e = estoquePorProduto.get(p.id);
          const melhor = precos.length ? precos.reduce((a, b) => (Number(b.preco_unitario) < Number(a.preco_unitario) ? b : a)) : null;
          const custoUn = melhor
            ? Number(melhor.preco_unitario)
            : e?.ultimo_custo_unitario != null
              ? Number(e.ultimo_custo_unitario)
              : p.custo_referencia != null
                ? Number(p.custo_referencia)
                : null;
          const embalagemCusto = melhor
            ? { tipo: melhor.tipo_embalagem, unidades: melhor.unidades_por_embalagem }
            : { tipo: p.tipo_embalagem, unidades: p.unidades_por_embalagem };
          return {
            p,
            categoria: categorias.get(p.categoria_id)?.nome ?? "—",
            estoque: e,
            // menor preço atual entre os fornecedores; sem fornecedor com preço,
            // o custo da última entrada (nota colada ou recebimento); sem ela,
            // o preço de custo do cadastro
            menorCusto: custoUn,
            custoEmbalagem: melhor?.preco_atual != null ? Number(melhor.preco_atual) : custoUn === null ? null : arredondar(custoUn * embalagemCusto.unidades),
            embalagemCusto,
            fornecedores: (vinculosPorProduto.get(p.id) ?? []).filter((v) => v.ativo).length,
          };
        })
        .sort((a, b) => a.p.nome.localeCompare(b.p.nome, "pt-BR")),
    [dados, categorias, vinculosPorProduto, estoquePorProduto],
  );

  const lista = useMemo(
    () =>
      todas.filter(({ p, estoque: e }) => {
        const saldo = Number(e?.saldo_unidades ?? 0);
        return (
          contemBusca(busca, p.nome, p.marca, p.codigo) &&
          (!categoria || p.categoria_id === categoria) &&
          (status === "todos" || p.ativo === (status === "ativos")) &&
          // a aba Consumo interno saiu: produto antigo de consumo interno aparece aqui com o selo "uso interno"
          // (abre o cadastro e desliga o interruptor para voltar a vender)
          (!filtroFornecedor ||
            (filtroFornecedor === "sem"
              ? !(vinculosPorProduto.get(p.id) ?? []).some((v) => v.ativo)
              : (vinculosPorProduto.get(p.id) ?? []).some((v) => v.ativo && v.fornecedor_id === filtroFornecedor))) &&
          (filtroEstoque === "todos" ||
            (filtroEstoque === "com" && saldo > 0) ||
            (filtroEstoque === "sem" && saldo <= 0) ||
            (filtroEstoque === "abaixo" && !!e?.abaixo_minimo) ||
            // bolinha vermelha de Produtos: tem estoque e está sem preço de venda
            (filtroEstoque === "sem_preco" && saldo > 0 && p.preco_venda === null && p.preco_venda_embalagem === null))
        );
      })
        .sort(comparador(ordem)),
    [todas, busca, categoria, status, filtroEstoque, ordem, filtroFornecedor, vinculosPorProduto],
  );

  // custo, venda e lucro do que está em estoque (dos produtos na lista)
  const totais = useMemo(() => totaisProdutos(lista.map(paraTotal)), [lista]);

  // quantos há em cada aba (na situação escolhida: ativos, inativos ou todos)
  // e o custo do estoque de consumo interno (lembrado na aba Produtos)
  const porAba = useMemo(() => {
    const naSituacao = todas.filter(({ p }) => status === "todos" || p.ativo === (status === "ativos"));
    const internos = naSituacao.filter(({ p }) => p.consumo_interno);
    return { produtos: naSituacao.length, interno: internos.length, custoInterno: totaisProdutos(internos.map(paraTotal)).custo };
  }, [todas, status]);

  // quantos filtros (fora a busca) estão mudados: aparece no botão "Filtros"
  const qtdFiltros = [categoria !== "", status !== "ativos", filtroEstoque !== "todos", filtroFornecedor !== ""].filter(Boolean).length;
  const filtrando = busca !== "" || categoria !== "" || status !== "ativos" || filtroEstoque !== "todos" || filtroFornecedor !== "";
  const marcados = todas.filter(({ p }) => selecionados.has(p.id));
  const algumAtivo = marcados.some(({ p }) => p.ativo);
  const todosMarcados = lista.length > 0 && lista.every(({ p }) => selecionados.has(p.id));

  function limparFiltros() {
    setBusca("");
    setCategoria("");
    setStatus("ativos");
    setFiltroEstoque("todos");
    setFiltroFornecedor("");
  }

  // Pedido de compra com os produtos marcados: leva o fornecedor do filtro
  // ou, se todos os marcados têm um fornecedor em comum, esse.
  function fazerPedido() {
    let forn = filtroFornecedor && filtroFornecedor !== "sem" ? filtroFornecedor : "";
    if (!forn) {
      const listas = marcados.map(({ p }) => new Set((vinculosPorProduto.get(p.id) ?? []).filter((v) => v.ativo).map((v) => v.fornecedor_id)));
      const comum = listas.length ? [...listas[0]].filter((f) => listas.every((l) => l.has(f))) : [];
      forn = comum.length === 1 ? comum[0] : "";
    }
    const q = new URLSearchParams({ produtos: marcados.map(({ p }) => p.id).join(",") });
    if (forn) q.set("fornecedor", forn);
    navigate(`${rota("pedidos", "montar")}?${q.toString()}`);
  }

  const alternar = (conjunto: Set<string>, id: string) => {
    const novo = new Set(conjunto);
    if (novo.has(id)) novo.delete(id);
    else novo.add(id);
    return novo;
  };

  async function confirmarExclusao() {
    if (!excluindo) return;
    if (modoExclusao === "apagar") {
      const r = await executar<{ excluidos: string[]; bloqueados: { nome: string; motivo: string }[] }>("excluir_produtos_de_vez", { ids: excluindo });
      const partes: string[] = [];
      if (r.excluidos.length) partes.push(`${r.excluidos.length} ${r.excluidos.length === 1 ? "produto excluído de vez" : "produtos excluídos de vez"} do banco de dados.`);
      if (r.bloqueados.length)
        partes.push(
          `${r.bloqueados.length === 1 ? "Não foi excluído" : "Não foram excluídos"} (dá para desativar): ${r.bloqueados.map((b) => `${b.nome} (${b.motivo})`).join("; ")}.`,
        );
      setResultado({ tom: r.bloqueados.length ? "atencao" : "sucesso", texto: partes.join(" ") || "Nada a excluir." });
      setSelecionados(new Set());
      setExcluindo(null);
      return;
    }
    const r = await executar<{ excluidos: string[]; inativados: string[] }>("excluir_produtos", { ids: excluindo });
    const partes: string[] = [];
    if (r.excluidos.length) partes.push(`${r.excluidos.length} ${r.excluidos.length === 1 ? "produto excluído" : "produtos excluídos"}.`);
    if (r.inativados.length)
      partes.push(
        `${r.inativados.length} ${r.inativados.length === 1 ? "foi desativado" : "foram desativados"} porque já ${r.inativados.length === 1 ? "tem" : "têm"} histórico (compras, estoque, vendas ou preço registrado): ${r.inativados.join(", ")}.`,
      );
    setResultado({ tom: r.inativados.length ? "atencao" : "sucesso", texto: partes.join(" ") || "Nada a excluir." });
    setSelecionados(new Set());
    setExcluindo(null);
  }

  async function alternarAtivo() {
    setErroAcao(null);
    const ativo = !algumAtivo;
    try {
      for (const { p } of marcados) {
        if (p.ativo !== ativo) await executar("definir_ativo", { tabela: "produtos", id: p.id, ativo });
      }
      setResultado({ tom: "sucesso", texto: `${marcados.length} ${marcados.length === 1 ? "produto" : "produtos"} ${ativo ? "reativado(s)" : "desativado(s)"}.` });
      setSelecionados(new Set());
    } catch (e) {
      setErroAcao((e as Error).message);
    }
  }

  // Margem de venda: preço de venda por unidade = custo por unidade + margem
  // (%), em todos os produtos ativos, numa categoria ou nos marcados. Produto
  // sem custo (sem preço de fornecedor nem entrada) fica de fora e é avisado.
  const alvoMargem = (
    escopoMargem === "selecionados"
      ? marcados
      : todas.filter((l) => l.p.ativo && (escopoMargem === "todos" || (!!categoriaMargem && l.p.categoria_id === categoriaMargem)))
  ).filter((l) => !l.p.consumo_interno && (!soSemPreco || semPrecoDeVenda(l.p)));
  const alvoComCusto = alvoMargem.filter((l) => l.menorCusto !== null);
  const alvoSemCusto = alvoMargem.filter((l) => l.menorCusto === null);
  const alvoTrocaPreco = alvoComCusto.filter((l) => !semPrecoDeVenda(l.p)).length;

  function abrirMargem(escopo: EscopoMargem) {
    setResultado(null);
    setEscopoMargem(escopo);
    if (escopo === "categoria" && !categoriaMargem) setCategoriaMargem(categoria);
    setPrecificando(true);
  }

  async function aplicarMargem() {
    const m = lerDecimal(margem);
    if (m === null || Number.isNaN(m) || m < 0) throw new Error("Informe a margem em % (ex.: 30).");
    if (escopoMargem === "categoria" && !categoriaMargem) throw new Error("Escolha a categoria.");
    if (alvoComCusto.length === 0) throw new Error("Nenhum produto com custo para calcular o preço.");
    let feitos = 0;
    try {
      // alguns de cada vez, para não demorar com centenas de produtos
      for (let i = 0; i < alvoComCusto.length; i += 6) {
        await Promise.all(
          alvoComCusto.slice(i, i + 6).map(async (l) => {
            await chamar("salvar_produto", { ...l.p, preco_venda: arredondar(l.menorCusto! * (1 + m / 100)), preco_venda_embalagem: null });
            feitos++;
          }),
        );
      }
    } finally {
      invalidar();
    }
    const onde =
      escopoMargem === "categoria" ? ` na categoria ${categorias.get(categoriaMargem)?.nome ?? ""}` : escopoMargem === "todos" ? " em todos os produtos ativos" : "";
    const fora = alvoSemCusto.length
      ? ` Ficaram de fora ${alvoSemCusto.length} sem custo: ${alvoSemCusto
          .slice(0, 5)
          .map((l) => l.p.nome)
          .join(", ")}${alvoSemCusto.length > 5 ? "…" : ""}.`
      : "";
    setResultado({
      tom: alvoSemCusto.length ? "atencao" : "sucesso",
      texto: `Margem de ${numero(m)}% aplicada${onde}: ${feitos} ${feitos === 1 ? "preço de venda definido" : "preços de venda definidos"}.${fora}`,
    });
    if (escopoMargem === "selecionados") setSelecionados(new Set());
    setPrecificando(false);
  }

  const seletorAba = (
    <Segmentado<Aba>
      rotulo="Aba"
      valor={aba}
      aoMudar={mudarAba}
      opcoes={[
        { valor: "produtos", rotulo: `Produtos (${porAba.produtos})` },
        { valor: "combo", rotulo: `COMBO (${qtdCombos})` },
        { valor: "churrasquinho", rotulo: "Churrasquinho" },
        { valor: "copao", rotulo: "Copão" },
      ]}
    />
  );

  return (
    <>
      <PageHeader
        title="Produtos"
        description={
          aba === "copao"
            ? "Copão: tipos, preço, bebida e ml de cada um. Teste sem baixar estoque: o relatório de ml fica em Gestão de vendas."
            : aba === "churrasquinho"
            ? "Churrasquinho: produto especial, sem estoque, com tipos (cada um com o seu preço) e sabores."
            : aba === "combo"
            ? "Combos de bebidas: custo, preço final, contribuição e margem. Vendidos no PDV; o estoque sai de cada produto de dentro."
            : aba === "interno"
            ? "Produtos de consumo interno: ficam no estoque, mas não são vendidos (não aparecem no PDV)."
            : "Toque no produto para ver tudo. Em “sem preço”, toque para definir o preço de venda."
        }
        actions={
          <>
            {!!dados?.produtos.length && aba === "produtos" && (
              <Button variant="contorno" onClick={() => abrirMargem(selecionados.size ? "selecionados" : categoria ? "categoria" : "todos")}>
                <Tag className="size-4" /> Margem de venda
              </Button>
            )}
            {aba === "churrasquinho" || aba === "copao" ? null : aba === "combo" ? (
              <Button onClick={() => setNovoCombo(true)}>
                <Plus className="size-4" /> Novo combo
              </Button>
            ) : (
              <LinkBotao to={aba === "interno" ? `${rota("produtos", "novo")}?consumo_interno=1` : rota("produtos", "novo")}>
                <Plus className="size-4" /> Novo produto
              </LinkBotao>
            )}
          </>
        }
      />
      {aba === "produtos" && (
        <AvisoDaAba
          chave="produtos"
          mostrando={filtroEstoque === "sem_preco"}
          aoMostrar={() => {
            setFiltroEstoque("sem_preco");
            setStatus("ativos");
          }}
        />
      )}

      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {!dados && !erro && <Carregando />}
      {resultado && dados?.produtos.length === 0 && <Aviso tom={resultado.tom}>{resultado.texto}</Aviso>}

      {dados && dados.produtos.length === 0 && (
        <Vazio icone={Package} titulo="Nenhum produto cadastrado">
          Toque em “Novo produto”, ou dê entrada de uma nota em Estoque → Entrada por nota: os produtos que não existirem são cadastrados na hora.
        </Vazio>
      )}

      {dados && aba === "copao" && (
        <div className="grid gap-3">
          {seletorAba}
          <CopaoPainel />
        </div>
      )}
      {dados && aba === "churrasquinho" && (
        <div className="grid gap-3">
          {seletorAba}
          <ChurrasquinhoPainel />
        </div>
      )}
      {dados && dados.produtos.length > 0 && aba === "combo" && (
        <div className="grid gap-3">
          {seletorAba}
          <CombosPainel produtos={dados.produtos} estoque={estoque.dados ?? []} abrirNovo={novoCombo} aoFecharNovo={() => setNovoCombo(false)} />
        </div>
      )}
      {dados && dados.produtos.length > 0 && aba !== "combo" && aba !== "churrasquinho" && aba !== "copao" && (
        <div className="grid gap-3">
          {seletorAba}
          {/* Busca fixa no topo (compacta); os filtros abrem e fecham */}
          <div className="sticky top-0 z-20 -mx-4 flex items-center gap-2 bg-fundo/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
            <CampoBusca valor={busca} aoMudar={setBusca} placeholder="Pesquisar nome, marca ou código" className="min-w-0 flex-1" />
            <Button variant={filtrosAbertos ? "secundario" : "contorno"} aria-label={qtdFiltros ? `Filtros (${qtdFiltros})` : "Filtros"} aria-expanded={filtrosAbertos} onClick={() => setFiltrosAbertos(!filtrosAbertos)}>
              <SlidersHorizontal className="size-4" />
              <span className="hidden sm:inline">Filtros</span>
              {qtdFiltros > 0 && <span className="rounded-full bg-amarelo px-1.5 text-xs font-bold text-verde">{qtdFiltros}</span>}
            </Button>
            {filtrando && (
              <Button variant="fantasma" onClick={limparFiltros} aria-label="Limpar filtros" title="Limpar filtros">
                <X className="size-4" /> <span className="hidden sm:inline">Limpar</span>
              </Button>
            )}
          </div>
          {filtrosAbertos && (
            <div className="grid gap-2 rounded-2xl border border-linha bg-superficie p-3 sm:grid-cols-2 lg:grid-cols-5" aria-label="Filtros dos produtos" role="group">
              <Select value={filtroFornecedor} onChange={(e) => setFiltroFornecedor(e.target.value)} aria-label="Fornecedor">
                <option value="">Todos os fornecedores</option>
                <option value="sem">Sem fornecedor</option>
                {(dados?.fornecedores ?? [])
                  .filter((f) => f.ativo)
                  .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.nome}
                    </option>
                  ))}
              </Select>
              <Select value={categoria} onChange={(e) => setCategoria(e.target.value)} aria-label="Categoria">
                <option value="">Todas as categorias</option>
                {dados.categorias.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </Select>
              <Select value={status} onChange={(e) => setStatus(e.target.value as FiltroStatus)} aria-label="Situação">
                <option value="ativos">Ativos</option>
                <option value="inativos">Inativos</option>
                <option value="todos">Ativos e inativos</option>
              </Select>
              <Select value={filtroEstoque} onChange={(e) => setFiltroEstoque(e.target.value as FiltroEstoque)} aria-label="Estoque">
                <option value="todos">Qualquer estoque</option>
                <option value="com">Com estoque</option>
                <option value="sem">Sem estoque</option>
                <option value="abaixo">Abaixo do mínimo</option>
                <option value="sem_preco">Com estoque e sem preço</option>
              </Select>
              <Select value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)} aria-label="Ordenar por">
                {ORDENS.map((o) => (
                  <option key={o.valor} value={o.valor}>
                    Ordenar: {o.rotulo}
                  </option>
                ))}
              </Select>
            </div>
          )}

          {/* Totais do estoque (na aba Consumo interno: só o custo) */}
          {aba === "interno" ? (
            <section aria-label="Total do consumo interno" className="grid gap-2">
              <div className="rounded-2xl border border-linha bg-superficie p-3 sm:max-w-sm">
                <p className="text-xs font-semibold tracking-wide text-texto-suave uppercase">Custo do consumo interno</p>
                <p className="text-xl font-black text-verde tabular-nums">{moeda(totais.custo)}</p>
                <p className="text-xs text-texto-suave">o que está no estoque, pelo custo (não é vendido)</p>
              </div>
              <p className="text-xs text-texto-suave">
                {totais.comEstoque} {totais.comEstoque === 1 ? "produto com estoque" : "produtos com estoque"}
                {filtrando && " (só os da lista, pelos filtros)"}. Para voltar a vender, marque o produto e toque em “Voltar a vender”.
              </p>
            </section>
          ) : (
          <section aria-label="Totais do estoque" className="grid gap-2">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="rounded-2xl border border-linha bg-superficie p-3">
                <p className="text-xs font-semibold tracking-wide text-texto-suave uppercase">Custo das mercadorias</p>
                <p className="text-xl font-black text-verde tabular-nums">{moeda(totais.custo)}</p>
                <p className="text-xs text-texto-suave">o que está no estoque, pelo custo</p>
              </div>
              <div className="rounded-2xl border border-linha bg-superficie p-3">
                <p className="text-xs font-semibold tracking-wide text-texto-suave uppercase">Total em venda</p>
                <p className="text-xl font-black text-verde tabular-nums">{moeda(totais.venda)}</p>
                <p className="text-xs text-texto-suave">vendendo tudo pelo preço de venda</p>
              </div>
              <div className={cn("rounded-2xl border p-3", totais.lucro < 0 ? "border-perigo/50 bg-perigo/5" : "border-amarelo bg-offwhite")}>
                <p className="text-xs font-semibold tracking-wide text-texto-suave uppercase">Lucro (sem despesas)</p>
                <p className={cn("text-xl font-black tabular-nums", totais.lucro < 0 ? "text-perigo" : "text-verde")}>{moeda(totais.lucro)}</p>
                <p className="text-xs text-texto-suave">
                  venda − custo{totais.margem !== null && ` · ${numero(arredondar(totais.margem, 1))}% da venda`}
                </p>
              </div>
            </div>
            <p className="text-xs text-texto-suave">
              {totais.comEstoque} {totais.comEstoque === 1 ? "produto com estoque" : "produtos com estoque"}
              {filtrando && " (só os da lista, pelos filtros)"}.
              {totais.semVenda > 0 && ` ${totais.semVenda} sem preço de venda (custo de ${moeda(totais.custoSemVenda)} fora do lucro).`}
              {totais.semCusto > 0 && ` ${totais.semCusto} sem custo (venda de ${moeda(totais.vendaSemCusto)} fora do lucro).`}
            </p>
          </section>
          )}

          {resultado && <Aviso tom={resultado.tom}>{resultado.texto}</Aviso>}
          {erroAcao && <Aviso tom="erro">{erroAcao}</Aviso>}

          {/* Barra de seleção */}
          {selecionados.size > 0 ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amarelo bg-offwhite px-3 py-2" role="region" aria-label="Produtos selecionados">
              <span className="mr-auto font-semibold text-verde">
                {selecionados.size} {selecionados.size === 1 ? "selecionado" : "selecionados"}
              </span>
              {marcados.length === 1 && (
                <LinkBotao to={rota("produtos", marcados[0].p.id, "editar")} variant="contorno" size="sm">
                  <Pencil className="size-4" /> Editar
                </LinkBotao>
              )}
              {marcados.length === 2 && (
                <Button
                  variant="contorno"
                  size="sm"
                  title="Os dois são o mesmo produto: junta tudo (estoque, notas, vendas, preços) num só"
                  onClick={() => {
                    setResultado(null);
                    // sugere manter o que não veio da lista colada
                    const doColar = (x: LinhaProduto) => /lista colada/i.test(x.p.observacoes ?? "");
                    setJuntando((doColar(marcados[0]) && !doColar(marcados[1]) ? marcados[1] : marcados[0]).p.id);
                  }}
                >
                  <Merge className="size-4" /> Juntar repetidos
                </Button>
              )}
              {marcados.length > 1 && (
                <Button
                  variant="contorno"
                  size="sm"
                  onClick={() => {
                    setResultado(null);
                    setEditandoGrupo(true);
                  }}
                >
                  <Pencil className="size-4" /> Editar juntos
                </Button>
              )}
              {aba === "produtos" && (
                <Button variant="contorno" size="sm" onClick={() => abrirMargem("selecionados")}>
                  <Tag className="size-4" /> Margem de venda
                </Button>
              )}
              <Button size="sm" onClick={fazerPedido} title="Abre o pedido de compra já com os produtos marcados">
                <ShoppingCart className="size-4" /> Fazer pedido
              </Button>
              <Button variant="contorno" size="sm" onClick={alternarAtivo}>
                {algumAtivo ? <EyeOff className="size-4" /> : <Eye className="size-4" />} {algumAtivo ? "Desativar" : "Reativar"}
              </Button>
              <Button
                variant="perigo"
                size="sm"
                onClick={() => {
                  setResultado(null);
                  setModoExclusao("desativar");
                  setExcluindo([...selecionados]);
                }}
              >
                <Trash2 className="size-4" /> Excluir
              </Button>
              <Button variant="fantasma" size="sm" onClick={() => setSelecionados(new Set())}>
                Limpar seleção
              </Button>
            </div>
          ) : (
            <p className="text-sm text-texto-suave">
              {lista.length} {lista.length === 1 ? "produto" : "produtos"}
            </p>
          )}

          {lista.length === 0 && aba === "interno" && porAba.interno === 0 ? (
            <Vazio icone={Coffee} titulo="Nenhum produto de consumo interno">
              Na aba Produtos, marque os produtos e toque em “Consumo interno”, ou ligue “Consumo interno” no cadastro do produto. Eles saem da lista de venda e
              aparecem aqui.
            </Vazio>
          ) : lista.length === 0 ? (
            <Vazio icone={Package} titulo="Nenhum produto encontrado">
              Mude a busca ou os filtros.
            </Vazio>
          ) : (
            <div className="overflow-hidden rounded-xl border border-linha bg-superficie">
              <div className="flex items-center gap-3 border-b border-linha bg-fundo px-3 py-2 text-xs font-semibold tracking-wide text-texto-suave uppercase">
                <input
                  type="checkbox"
                  className="size-5 shrink-0 accent-verde"
                  aria-label="Selecionar todos os produtos da lista"
                  checked={todosMarcados}
                  onChange={() => setSelecionados(todosMarcados ? new Set() : new Set(lista.map(({ p }) => p.id)))}
                />
                <span className="flex-1">Produto</span>
                <span className="hidden w-20 text-right sm:block">Estoque</span>
                <span className="hidden w-28 text-right sm:block">Custo</span>
                <span className="w-24 text-right sm:w-28">Venda</span>
                {aba !== "interno" && (
                  <span className="hidden w-16 text-right sm:block" title="Quanto o preço de venda está acima do custo">
                    Margem
                  </span>
                )}
                <span className="w-5" />
              </div>
              <ul className="divide-y divide-linha">
                {lista.map((l) => {
                  const { p } = l;
                  const aberto = abertos.has(p.id);
                  const saldo = Number(l.estoque?.saldo_unidades ?? 0);
                  return (
                    <li key={p.id} className={cn(selecionados.has(p.id) && "bg-offwhite")}>
                      {/* A linha toda abre as informações (botão por baixo do
                          conteúdo); a caixa de marcar e o "sem preço" ficam por
                          cima e respondem ao toque deles. */}
                      <div className="relative flex items-center gap-3 px-3 py-2.5">
                        <button
                          type="button"
                          aria-expanded={aberto}
                          aria-label={`${p.nome}: ${aberto ? "esconder" : "ver"} informações`}
                          onClick={() => setAbertos((s) => alternar(s, p.id))}
                          className="absolute inset-0 w-full"
                        />
                        <input
                          type="checkbox"
                          className="relative size-5 shrink-0 accent-verde"
                          aria-label={`Selecionar ${p.nome}`}
                          checked={selecionados.has(p.id)}
                          onChange={() => setSelecionados((s) => alternar(s, p.id))}
                        />
                        <span className="pointer-events-none flex min-w-0 flex-1 items-center gap-3 text-left">
                          <span className="min-w-0 flex-1">
                            <span className={cn("block font-semibold break-words", p.ativo ? "text-verde" : "text-texto-suave")}>{p.nome}</span>
                            <span className="block text-xs text-texto-suave">
                              {[
                                p.codigo,
                                descreverEmbalagem(p.tipo_embalagem, p.unidades_por_embalagem),
                                (vinculosPorProduto.get(p.id) ?? [])
                                  .filter((v) => v.ativo)
                                  .map((v) => fornecedores.get(v.fornecedor_id)?.nome)
                                  .filter(Boolean)
                                  .join(", "),
                                !p.ativo && "Inativo",
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                              <span className="sm:hidden"> · estoque {numero(saldo)} un</span>
                            </span>
                          </span>
                          <span className={cn("hidden w-20 shrink-0 text-right font-semibold tabular-nums sm:block", saldo < 0 ? "text-perigo" : "text-verde")}>
                            {numero(saldo)} <span className="text-xs font-normal text-texto-suave">un</span>
                          </span>
                          <span className="hidden w-28 shrink-0 text-right tabular-nums sm:block">
                            <span className="block font-semibold text-verde">
                              {moedaUnitaria(l.menorCusto)}
                              {l.menorCusto !== null && <span className="text-xs font-normal text-texto-suave">/un</span>}
                            </span>
                            {l.custoEmbalagem !== null && l.embalagemCusto.unidades > 1 && (
                              <span className="block text-xs text-texto-suave">
                                {moeda(l.custoEmbalagem)}/{rotuloEmbalagemCurto(l.embalagemCusto.tipo)} {l.embalagemCusto.unidades}
                              </span>
                            )}
                          </span>
                          {(() => {
                            const vendaEmb = vendaEmbalagem(p);
                            return (
                              <span className="w-24 shrink-0 text-right tabular-nums sm:w-28">
                                {p.preco_venda !== null ? (
                                  <span className="block font-semibold text-verde">
                                    {moeda(p.preco_venda)}
                                    <span className="text-xs font-normal text-texto-suave">/un</span>
                                  </span>
                                ) : p.consumo_interno ? (
                                  <span className="inline-flex h-8 items-center gap-1 rounded-lg border border-linha bg-offwhite px-2 text-xs font-semibold whitespace-nowrap text-texto-suave" title="Consumo interno: não é vendido">
                                    <Coffee className="size-3.5 shrink-0" /> uso interno
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setPrecoDe(l)}
                                    aria-label={`Definir o preço de venda de ${p.nome}`}
                                    title="Definir o preço de venda"
                                    className="pointer-events-auto relative inline-flex h-8 items-center gap-1 rounded-lg border border-amarelo bg-amarelo/15 px-2 text-xs font-semibold text-marrom hover:bg-amarelo/30"
                                  >
                                    <Pencil className="size-3.5 shrink-0" /> sem preço
                                  </button>
                                )}
                                {vendaEmb !== null && p.unidades_por_embalagem > 1 && (
                                  <span className="hidden text-xs text-texto-suave sm:block">
                                    {moeda(vendaEmb)}/{rotuloEmbalagemCurto(p.tipo_embalagem)} {p.unidades_por_embalagem}
                                  </span>
                                )}
                                {/* no celular o custo e a margem ficam embaixo da venda (sem coluna própria) */}
                                <span className="block text-xs text-texto-suave sm:hidden">
                                  custo {moedaUnitaria(l.menorCusto)}
                                  {margemAtual(p, l.menorCusto) !== null && <> · {textoMargem(margemAtual(p, l.menorCusto)!)}</>}
                                </span>
                              </span>
                            );
                          })()}
                          {aba !== "interno" && (
                            <span className="hidden w-16 shrink-0 text-right tabular-nums sm:block">
                              <Margem valor={margemAtual(p, l.menorCusto)} />
                            </span>
                          )}
                          <ChevronDown className={cn("size-5 shrink-0 text-texto-suave transition-transform", aberto && "rotate-180")} />
                        </span>
                      </div>
                      {aberto && (
                        <div className="border-t border-linha/60 bg-fundo px-3 py-3 sm:pl-11">
                          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
                            {(
                              [
                                ["Categoria", l.categoria],
                                ["Marca", p.marca || "—"],
                                ["Volume", descreverVolume(p.volume_por_unidade, p.unidade_medida) || "—"],
                                ["Embalagem", descreverEmbalagem(p.tipo_embalagem, p.unidades_por_embalagem)],
                                ["Estoque", `${numero(saldo)} un · ${numero(l.estoque?.saldo_embalagens ?? 0, 2)} emb.`],
                                ["Mínimo", p.estoque_minimo === null ? "—" : `${numero(p.estoque_minimo)} emb.${l.estoque?.abaixo_minimo ? " (abaixo)" : ""}`],
                                [
                                  `Custo ${descreverEmbalagem(l.embalagemCusto.tipo, l.embalagemCusto.unidades).toLowerCase()}`,
                                  l.custoEmbalagem === null ? "—" : moeda(l.custoEmbalagem),
                                ],
                                ["Custo por unidade", l.menorCusto === null ? "—" : `${moedaUnitaria(l.menorCusto)}${l.embalagemCusto.unidades > 1 ? ` (÷ ${l.embalagemCusto.unidades})` : ""}`],
                                ["Venda por unidade", moedaUnitaria(p.preco_venda)],
                                [
                                  "Margem",
                                  (() => {
                                    const mg = margemAtual(p, l.menorCusto);
                                    // inteiro: o preço vai a centavos, então 25% pode voltar como 25,07%
                                    return mg === null ? "—" : `${numero(mg, 0)}%`;
                                  })(),
                                ],
                                [`Venda ${descreverEmbalagem(p.tipo_embalagem, p.unidades_por_embalagem).toLowerCase()}`, moeda(vendaEmbalagem(p))],
                                ["Fornecedores", numero(l.fornecedores)],
                                ["Situação", p.ativo ? "Ativo" : "Inativo"],
                              ] as const
                            ).map(([rotulo, valor]) => (
                              <div key={rotulo} className="min-w-0">
                                <dt className="text-xs text-texto-suave">{rotulo}</dt>
                                <dd className="font-medium break-words text-verde">{valor}</dd>
                              </div>
                            ))}
                          </dl>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <LinkBotao to={rota("produtos", p.id)} variant="contorno" size="sm">
                              Ver tudo
                            </LinkBotao>
                            <LinkBotao to={rota("produtos", p.id, "editar")} variant="contorno" size="sm">
                              <Pencil className="size-4" /> Editar
                            </LinkBotao>
                            <Button
                              variant="fantasma"
                              size="sm"
                              className="text-perigo"
                              onClick={() => {
                                setResultado(null);
                                setModoExclusao("desativar");
                                setExcluindo([p.id]);
                              }}
                            >
                              <Trash2 className="size-4" /> Excluir
                            </Button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}

      <PrecoVendaDialogo
        produto={precoDe?.p ?? null}
        custoUnitario={precoDe?.menorCusto ?? null}
        aoFechar={() => setPrecoDe(null)}
        aoSalvar={(p) => setResultado({ tom: "sucesso", texto: `Preço de venda de ${p.nome}: ${moeda(p.preco_venda)} por unidade.` })}
      />
      {editandoGrupo && dados && (
        <EditarEmGrupo
          produtos={marcados}
          categorias={dados.categorias}
          fornecedores={dados.fornecedores.filter((f) => f.ativo)}
          vinculosPorProduto={vinculosPorProduto}
          aoFechar={() => setEditandoGrupo(false)}
          aoConcluir={(r) => {
            setResultado(r);
            setEditandoGrupo(false);
            setSelecionados(new Set());
          }}
        />
      )}
      <Confirmar
        aberto={precificando}
        titulo="Margem de venda"
        mensagem={
          <div className="flex flex-col gap-3">
            <p>O preço de venda por unidade (usado no PDV) vira o custo por unidade mais a margem.</p>
            <Campo rotulo="Aplicar em">
              {(id) => (
                <Select id={id} value={escopoMargem} onChange={(e) => setEscopoMargem(e.target.value as EscopoMargem)}>
                  <option value="todos">Todos os produtos ativos</option>
                  <option value="categoria">Uma categoria</option>
                  {marcados.length > 0 && (
                    <option value="selecionados">
                      {marcados.length} {marcados.length === 1 ? "produto selecionado" : "produtos selecionados"}
                    </option>
                  )}
                </Select>
              )}
            </Campo>
            {escopoMargem === "categoria" && (
              <Campo rotulo="Categoria">
                {(id) => (
                  <Select id={id} value={categoriaMargem} onChange={(e) => setCategoriaMargem(e.target.value)}>
                    <option value="">Escolha…</option>
                    {(dados?.categorias ?? []).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome}
                      </option>
                    ))}
                  </Select>
                )}
              </Campo>
            )}
            <Campo rotulo="Margem sobre o custo (%)">
              {(id) => <Input id={id} inputMode="decimal" value={margem} onChange={(e) => setMargem(e.target.value)} className="w-32" />}
            </Campo>
            <Interruptor ligado={soSemPreco} aoMudar={setSoSemPreco} rotulo="Só nos produtos sem preço de venda" />
            {(() => {
              const ex = alvoComCusto[0];
              const m = lerDecimal(margem);
              if (!ex || m === null || Number.isNaN(m)) return null;
              return (
                <p className="text-sm text-texto-suave">
                  Ex.: {ex.p.nome}: custo {moedaUnitaria(ex.menorCusto)}/un + {numero(m)}% = <strong className="text-verde">{moeda(arredondar(ex.menorCusto! * (1 + m / 100)))}/un</strong>
                </p>
              );
            })()}
            {(escopoMargem !== "categoria" || categoriaMargem) && (
              <p className="text-sm font-medium text-verde">
                {alvoComCusto.length} {alvoComCusto.length === 1 ? "produto recebe" : "produtos recebem"} o preço
                {alvoTrocaPreco > 0 && ` (${alvoTrocaPreco} já ${alvoTrocaPreco === 1 ? "tinha preço e será trocado" : "tinham preço e serão trocados"})`}.
              </p>
            )}
            {alvoSemCusto.length > 0 && (
              <p className="text-sm text-marrom">
                {alvoSemCusto.length} sem custo {alvoSemCusto.length === 1 ? "fica" : "ficam"} de fora (dê entrada da nota ou informe o preço de custo no produto antes).
              </p>
            )}
          </div>
        }
        textoConfirmar="Aplicar margem"
        aoFechar={() => setPrecificando(false)}
        aoConfirmar={aplicarMargem}
      />
      <Confirmar
        aberto={!!excluindo}
        perigo
        titulo={excluindo && excluindo.length > 1 ? `Excluir ${excluindo.length} produtos?` : "Excluir produto?"}
        mensagem={
          <div className="flex flex-col gap-3">
            {excluindo && excluindo.length <= 5 && (
              <ul className="list-disc pl-5 font-medium text-verde">
                {excluindo.map((id) => (
                  <li key={id}>{todas.find((l) => l.p.id === id)?.p.nome}</li>
                ))}
              </ul>
            )}
            <p className="font-medium text-verde">O que você quer fazer?</p>
            <div role="radiogroup" aria-label="Como excluir" className="flex flex-col gap-2">
              {(
                [
                  ["desativar", "Desativar", "Sai das listas, do PDV e das buscas, mas o histórico fica guardado (compras, estoque, vendas e preços). Dá para reativar depois. Produto sem histórico nenhum é apagado."],
                  ["apagar", "Excluir de vez do banco de dados", "Apaga o produto e tudo o que é só dele: entradas e saídas de estoque, itens das notas, preços e o vínculo com fornecedores. Não dá para desfazer. Produto já vendido no PDV ou que está em pedido de compra não pode ser apagado (pode desativar)."],
                ] as const
              ).map(([valor, rotulo, texto]) => (
                <label
                  key={valor}
                  className={cn(
                    "flex cursor-pointer gap-3 rounded-xl border p-3",
                    modoExclusao === valor ? (valor === "apagar" ? "border-perigo bg-perigo/5" : "border-amarelo bg-offwhite") : "border-linha",
                  )}
                >
                  <input type="radio" name="modo-exclusao" className="mt-1 size-4 accent-verde" checked={modoExclusao === valor} onChange={() => setModoExclusao(valor)} />
                  <span>
                    <span className={cn("block font-semibold", valor === "apagar" ? "text-perigo" : "text-verde")}>{rotulo}</span>
                    <span className="block text-sm text-texto-suave">{texto}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        }
        textoConfirmar={modoExclusao === "apagar" ? "Excluir de vez" : "Desativar"}
        aoFechar={() => setExcluindo(null)}
        aoConfirmar={confirmarExclusao}
      />
      <Confirmar
        aberto={juntando !== null && marcados.length === 2}
        titulo="Juntar produtos repetidos"
        mensagem={
          juntando && marcados.length === 2 && (
            <div className="flex flex-col gap-3">
              <p>Use quando os dois são o mesmo produto (ex.: a nota criou “CERV SKOL LT 350ML” e você já tinha “Cerveja Skol Lata 350 ml”).</p>
              <p className="font-medium text-verde">Qual nome fica?</p>
              <div role="radiogroup" aria-label="Qual produto fica" className="flex flex-col gap-2">
                {marcados.map((l) => (
                  <label key={l.p.id} className={cn("flex cursor-pointer gap-3 rounded-xl border p-3", juntando === l.p.id ? "border-amarelo bg-offwhite" : "border-linha")}>
                    <input type="radio" name="fica" className="mt-1 size-4 accent-verde" checked={juntando === l.p.id} onChange={() => setJuntando(l.p.id)} />
                    <span className="min-w-0">
                      <span className="block font-semibold break-words text-verde">{l.p.nome}</span>
                      <span className="block text-sm text-texto-suave">
                        {[l.p.codigo, descreverEmbalagem(l.p.tipo_embalagem, l.p.unidades_por_embalagem), `estoque ${numero(Number(l.estoque?.saldo_unidades ?? 0))} un`].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              <p className="text-sm text-texto-suave">
                O outro é apagado e tudo dele passa para o que fica: estoque, notas de entrada, vendas, pedidos e preços dos fornecedores. Não dá para desfazer.
              </p>
            </div>
          )
        }
        textoConfirmar="Juntar"
        aoFechar={() => setJuntando(null)}
        aoConfirmar={async () => {
          const fica = marcados.find((l) => l.p.id === juntando);
          const sai = marcados.find((l) => l.p.id !== juntando);
          if (!fica || !sai) return;
          const r = await executar<{ movimentos: number; notas: number; vendas: number }>("juntar_produtos", { origem_id: sai.p.id, destino_id: fica.p.id });
          setResultado({
            tom: "sucesso",
            texto: `“${sai.p.nome}” foi juntado em “${fica.p.nome}”: ${r.movimentos} ${r.movimentos === 1 ? "movimento" : "movimentos"} de estoque, ${r.notas} ${r.notas === 1 ? "item de nota" : "itens de nota"} e ${r.vendas} ${r.vendas === 1 ? "venda" : "vendas"} passaram para ele.`,
          });
          setSelecionados(new Set());
          setJuntando(null);
        }}
      />
    </>
  );
}
