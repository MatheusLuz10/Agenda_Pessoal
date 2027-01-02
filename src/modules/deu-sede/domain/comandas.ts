// COMANDAS POR MESA (0072): tipos e a passagem da comanda para o carrinho
// do PDV (ao fechar, a comanda vira uma venda normal).
import type { ProdutoPdv } from "@/modules/deu-sede/data/tipos";
import { itemOutro, precoItem, precoTabela, type ItemCarrinho, type LinhaPromocao } from "@/modules/deu-sede/domain/pdv";

export interface ItemComanda {
  id: string;
  produto_id: string | null;
  combo_id: string | null;
  descricao: string;
  unidade_venda: "unidade" | "embalagem";
  quantidade: number;
  preco_unitario: number;
  lancado_por: string | null;
  lancado_em: string;
}

export interface Comanda {
  id: string;
  numero: number;
  mesa: number | null;
  nome: string | null;
  /** fiado (0104): o cliente levou e paga depois; sai da mesa e vai para a aba Fiado */
  /** juntada (0122): os itens foram para outra conta; fica guardada, fora da lista */
  status: "aberta" | "fiado" | "fechada" | "cancelada" | "juntada";
  aberta_por: string | null;
  aberta_em: string;
  fiado_em?: string | null;
  fiado_por?: string | null;
  fiado_obs?: string | null;
  /** observação da comanda (0118): fica embaixo da comanda e vai junto para a venda */
  observacao?: string | null;
  /** DESCONTO NA COMANDA (0131): R$ ou %, sobre o total dos itens; vai para a venda que fechar a comanda toda */
  desconto?: number | null;
  desconto_tipo?: "valor" | "porcentagem" | null;
  desconto_por?: string | null;
  total: number;
  itens: ItemComanda[];
  /** pago por valor (0103) e que ainda está na comanda; vai junto na venda que fechar a comanda */
  pago?: number;
  pagamentos?: PagamentoComanda[];
  /** JUNTAR CONTAS (0122): de quais contas vieram itens para esta */
  juntadas?: JuntadaComanda[];
}

/** uma conta que foi juntada nesta (0122) */
export interface JuntadaComanda {
  numero: number;
  mesa: number | null;
  nome: string | null;
  /** como estava: aberta (mesa/comanda) ou fiado */
  status: "aberta" | "fiado";
  total: number;
  feita_por: string | null;
  feita_em: string;
}

/** PAGAR POR VALOR (0103): "toma R$ 50 por conta" */
export interface PagamentoComanda {
  id: string;
  forma: "dinheiro" | "pix" | "debito" | "credito" | "outro";
  valor: number;
  feito_por: string | null;
  feito_em: string;
}

export type ParteDoPagamento = { forma: PagamentoComanda["forma"]; valor: number };

/**
 * Venda que fecha a comanda com valor já pago (0103): o pagamento da venda é
 * o que já foi pago na comanda + o que se cobra agora. Partes sem valor saem.
 */
export function juntarPagamentos(jaPago: ParteDoPagamento[], agora: ParteDoPagamento[]): ParteDoPagamento[] {
  return [...jaPago, ...agora]
    .map((x) => ({ forma: x.forma, valor: Math.round(Number(x.valor) * 100) / 100 }))
    .filter((x) => x.valor > 0);
}

/** quanto já foi pago por valor nesta comanda */
export function pagoComanda(c: Pick<Comanda, "pago" | "pagamentos">): number {
  const soma = (c.pagamentos ?? []).reduce((s, g) => s + Number(g.valor), 0);
  return Math.round((c.pagamentos ? soma : Number(c.pago ?? 0)) * 100) / 100;
}

/**
 * COMANDA VAZIA: aberta, sem nenhum produto e sem nada pago por valor.
 * Não conta como aberta (tenha nome ou não): a mesa aparece livre, não entra
 * no número de comandas nem na lista de juntar. Nada é apagado no banco; ao
 * tocar de novo na mesa (ou no mesmo nome), o app usa essa mesma comanda.
 */
export function comandaVazia(c: Comanda): boolean {
  return c.status === "aberta" && (c.itens ?? []).length === 0 && pagoComanda(c) <= 0;
}

/** comandas abertas que contam (têm produto ou valor pago) */
export function comandasComAlgo(comandas: Comanda[]): Comanda[] {
  return comandas.filter((c) => c.status === "aberta" && !comandaVazia(c));
}

/** comanda vazia que já está na mesa (para usar de novo em vez de abrir outra) */
export function vaziaDaMesa(comandas: Comanda[], mesa: number): Comanda | undefined {
  return comandas.find((c) => c.mesa === mesa && comandaVazia(c));
}

/** comanda vazia sem mesa com o mesmo nome (para usar de novo em vez de abrir outra) */
export function vaziaComNome(comandas: Comanda[], nome: string): Comanda | undefined {
  const n = nome.trim().toLocaleLowerCase("pt-BR");
  return comandas.find((c) => !c.mesa && comandaVazia(c) && (c.nome ?? "").trim().toLocaleLowerCase("pt-BR") === n);
}

export interface ListaComandas {
  qtd_mesas: number;
  /** ordem das mesas na tela (0115); null = 1, 2, 3... */
  ordem_mesas?: number[] | null;
  comandas: Comanda[];
}

/** Fiado (0104): os fiados, do mais antigo para o mais novo */
export function listaFiados(comandas: Comanda[]): Comanda[] {
  return comandas
    .filter((c) => c.status === "fiado")
    .sort((a, b) => (a.fiado_em ?? a.aberta_em).localeCompare(b.fiado_em ?? b.aberta_em));
}

/**
 * JUNTAR CONTAS (0122): as outras contas abertas que podem vir para esta.
 * Mesas primeiro (pelo número), depois comandas com nome e, por último, os fiados.
 */
export function contasParaJuntar(comandas: Comanda[], destinoId: string): Comanda[] {
  const grupo = (c: Comanda) => (c.status === "fiado" ? 2 : c.mesa ? 0 : 1);
  return comandas
    .filter((c) => c.id !== destinoId && (c.status === "aberta" || c.status === "fiado") && !comandaVazia(c))
    .sort((a, b) => grupo(a) - grupo(b) || (a.mesa ?? 0) - (b.mesa ?? 0) || (a.nome ?? "").localeCompare(b.nome ?? "", "pt-BR"));
}

/** "Mesa 3 · Carlos", "Fiado · Seu Zé" ou "João": como a conta aparece na lista de juntar */
export function rotuloConta(c: Pick<Comanda, "mesa" | "nome" | "status">): string {
  return c.status === "fiado" ? `Fiado · ${c.nome ?? "sem nome"}` : rotuloComanda(c);
}

/** MESA POR MESA (0132): uma conta que veio para esta, com os ids dos itens que trouxe */
export interface MesaOrigem {
  origem_id: string;
  destino_id: string;
  numero: number;
  mesa: number | null;
  nome: string | null;
  status: "aberta" | "fiado";
  feita_por: string | null;
  feita_em: string;
  total: number;
  itens_ids: string[];
}

/** os itens de uma mesa dentro da conta juntada */
export interface GrupoMesa {
  chave: string;
  rotulo: string;
  /** true = a própria conta (o que já era dela e o que foi lançado depois de juntar) */
  propria: boolean;
  itens: ItemComanda[];
  subtotal: number;
}

function rotuloOrigem(o: Pick<MesaOrigem, "mesa" | "nome" | "status" | "numero">): string {
  if (o.status === "fiado") return `Fiado · ${o.nome ?? "sem nome"}`;
  return o.mesa || o.nome ? rotuloComanda(o) : `Comanda nº ${o.numero}`;
}

/**
 * MESA POR MESA (0132): separa os itens da conta pela mesa de onde vieram.
 * Primeiro a própria conta, depois as que foram juntadas, na ordem da junção.
 * Se A foi para B e depois B veio para esta, o item de A fica com A (a junção
 * mais antiga que tem o item). Mesa sem item nenhum agora não aparece.
 * null = nada foi juntado (a tela mostra a lista normal).
 */
export function separarPorMesa(c: Pick<Comanda, "id" | "mesa" | "nome" | "status" | "numero" | "itens">, origens: MesaOrigem[] | null | undefined): GrupoMesa[] | null {
  if (!origens || origens.length === 0) return null;
  const ordenadas = [...origens].sort((a, b) => a.feita_em.localeCompare(b.feita_em) || a.numero - b.numero);
  const dono = new Map<string, string>();
  for (const o of ordenadas) for (const id of o.itens_ids ?? []) if (!dono.has(id)) dono.set(id, o.origem_id);
  const propria: GrupoMesa = {
    chave: c.id,
    rotulo: c.status === "fiado" ? `Fiado · ${c.nome ?? "sem nome"}` : c.mesa ? `Mesa ${c.mesa}` : (c.nome ?? `Comanda nº ${c.numero}`),
    propria: true,
    itens: [],
    subtotal: 0,
  };
  const grupos = new Map<string, GrupoMesa>([[c.id, propria]]);
  for (const o of ordenadas) if (!grupos.has(o.origem_id)) grupos.set(o.origem_id, { chave: o.origem_id, rotulo: rotuloOrigem(o), propria: false, itens: [], subtotal: 0 });
  for (const i of c.itens) {
    const g = grupos.get(dono.get(i.id) ?? c.id) ?? propria;
    g.itens.push(i);
    g.subtotal += Number(i.quantidade) * Number(i.preco_unitario);
  }
  const r = [...grupos.values()].filter((g) => g.itens.length > 0).map((g) => ({ ...g, subtotal: Math.round(g.subtotal * 100) / 100 }));
  return r.length > 0 ? r : null;
}

export function rotuloComanda(c: Pick<Comanda, "mesa" | "nome">): string {
  if (c.mesa && c.nome) return `Mesa ${c.mesa} · ${c.nome}`;
  return c.mesa ? `Mesa ${c.mesa}` : (c.nome ?? "Comanda");
}

/**
 * Itens da comanda -> carrinho do PDV. Junta o que é igual (mesmo produto,
 * unidade e preço). Se o preço lançado for diferente do preço de agora,
 * fica o preço lançado (preço manual). Produto que não existe mais vira "Outro".
 */
export function comandaParaCarrinho(c: Comanda, produtos: ProdutoPdv[]): ItemCarrinho[] {
  const porId = new Map(produtos.map((p) => [p.produto_id, p]));
  const juntos = new Map<string, ItemCarrinho>();
  const r: ItemCarrinho[] = [];
  for (const i of c.itens) {
    const qtd = Number(i.quantidade);
    const preco = Number(i.preco_unitario);
    const p = porId.get(i.produto_id ?? i.combo_id ?? "");
    if (!p) {
      r.push(itemOutro(i.descricao, preco, qtd, null));
      continue;
    }
    const chave = `${p.produto_id}|${i.unidade_venda}|${preco}`;
    const ja = juntos.get(chave);
    if (ja) {
      ja.quantidade += qtd;
      continue;
    }
    const tabela = precoTabela(p, i.unidade_venda);
    const item: ItemCarrinho = {
      chave: crypto.randomUUID(),
      produto: p,
      unidade_venda: i.unidade_venda,
      quantidade: qtd,
      preco_manual: tabela !== null && Math.abs(tabela - preco) < 0.005 ? null : preco,
      desconto: 0,
      desconto_tipo: "valor",
    };
    juntos.set(chave, item);
    r.push(item);
  }
  return r;
}

/**
 * Itens da comanda que entram na promoção (0083): unidade avulsa lançada no
 * preço normal de agora. Os itens continuam como foram lançados; a promoção
 * só aparece no total e entra como desconto quando a comanda é recebida.
 */
export function linhasPromocaoComanda(c: Pick<Comanda, "itens">, produtos: ProdutoPdv[]): LinhaPromocao[] {
  const porId = new Map(produtos.map((p) => [p.produto_id, p]));
  const r: LinhaPromocao[] = [];
  for (const i of c.itens) {
    const p = i.produto_id ? porId.get(i.produto_id) : undefined;
    if (!p || p.combo || i.unidade_venda !== "unidade") continue;
    const normal = precoTabela(p, "unidade");
    if (normal === null || Math.abs(normal - Number(i.preco_unitario)) >= 0.005) continue;
    r.push({ produto_id: p.produto_id, quantidade: Number(i.quantidade), preco_normal: normal });
  }
  return r;
}

/** Linhas iguais da comanda juntas (como no carrinho do PDV: "2 × gelo"). Só para mostrar. */
export interface GrupoComanda {
  chave: string;
  item: ItemComanda;
  quantidade: number;
  /** linhas do banco, da mais nova para a mais antiga (tirar = a mais nova) */
  linhas: ItemComanda[];
}
export function agruparItensComanda(itens: ItemComanda[]): GrupoComanda[] {
  const m = new Map<string, GrupoComanda>();
  for (const i of itens) {
    const chave = [i.produto_id ?? "", i.combo_id ?? "", i.produto_id || i.combo_id ? "" : i.descricao.trim().toLowerCase(), i.unidade_venda, Number(i.preco_unitario)].join("|");
    const g = m.get(chave);
    if (g) {
      g.quantidade += Number(i.quantidade);
      g.linhas.unshift(i);
    } else m.set(chave, { chave, item: i, quantidade: Number(i.quantidade), linhas: [i] });
  }
  return [...m.values()];
}

/** Itens do carrinho do PDV no formato da comanda (venda que vira comanda). Sem preço: fica de fora (avisa). */
export function carrinhoParaComanda(carrinho: ItemCarrinho[]): { itens: object[]; semPreco: string[] } {
  const itens: object[] = [];
  const semPreco: string[] = [];
  for (const i of carrinho) {
    const preco = precoItem(i);
    if (preco === null) {
      semPreco.push(i.produto.nome);
      continue;
    }
    if (i.avulso) itens.push({ descricao: i.produto.nome, quantidade: i.quantidade, preco_unitario: preco });
    else if (i.produto.combo) itens.push({ combo_id: i.produto.produto_id, quantidade: i.quantidade, preco_unitario: preco });
    else itens.push({ produto_id: i.produto.produto_id, unidade_venda: i.unidade_venda, quantidade: i.quantidade, preco_unitario: preco });
  }
  return { itens, semPreco };
}

/**
 * RECEBER PARTE (0088): quantos de cada grupo serão pagos agora -> linhas da
 * comanda e quanto tirar de cada uma (da mais nova para a mais antiga).
 * Devolve também a "comanda só com esses itens", para montar o carrinho.
 */
export function separarParte(c: Comanda, escolhidos: Map<string, number>): { parte: { item_id: string; quantidade: number }[]; itens: ItemComanda[] } {
  const parte: { item_id: string; quantidade: number }[] = [];
  const itens: ItemComanda[] = [];
  for (const g of agruparItensComanda(c.itens)) {
    let falta = Math.min(escolhidos.get(g.chave) ?? 0, g.quantidade);
    for (const linha of g.linhas) {
      if (falta <= 0) break;
      const q = Math.min(falta, Number(linha.quantidade));
      parte.push({ item_id: linha.id, quantidade: q });
      itens.push({ ...linha, quantidade: q });
      falta -= q;
    }
  }
  return { parte, itens };
}

/**
 * ORGANIZAR MESAS (0115): a ordem em que as mesas aparecem na tela.
 * Usa a ordem guardada; mesa que não está nela (ex.: mesas novas) vem no fim,
 * pelo número; mesa acima da quantidade sai.
 */
export function ordenarMesas(qtd: number, ordem?: number[] | null): number[] {
  const n = Math.max(0, Math.floor(Number(qtd) || 0));
  const vistas = new Set<number>();
  const lista: number[] = [];
  for (const m of ordem ?? []) {
    if (Number.isInteger(m) && m >= 1 && m <= n && !vistas.has(m)) {
      vistas.add(m);
      lista.push(m);
    }
  }
  for (let m = 1; m <= n; m++) if (!vistas.has(m)) lista.push(m);
  return lista;
}

/** tira a mesa do lugar dela e põe no lugar de "para" (as outras andam uma casa) */
export function moverMesa(lista: number[], mesa: number, para: number): number[] {
  const de = lista.indexOf(mesa);
  if (de < 0) return lista;
  const destino = Math.max(0, Math.min(lista.length - 1, para));
  if (de === destino) return lista;
  const nova = lista.slice();
  nova.splice(de, 1);
  nova.splice(destino, 0, mesa);
  return nova;
}

/** a ordem é a de sempre (1, 2, 3...)? */
export function ordemPadrao(lista: number[]): boolean {
  return lista.every((m, i) => m === i + 1);
}

/**
 * DESCONTO NA COMANDA (0131): quanto sai em R$. A porcentagem é sobre o total
 * dos itens, como o "Desconto" da venda no PDV (assim o valor é o mesmo quando
 * a comanda vira venda). Nunca passa do que sobra depois das promoções.
 */
export function valorDescontoComanda(c: Pick<Comanda, "desconto" | "desconto_tipo" | "total">, jaDescontado = 0): number {
  const d = Number(c.desconto ?? 0);
  if (!(d > 0)) return 0;
  const total = Number(c.total) || 0;
  const valor = c.desconto_tipo === "porcentagem" ? (total * Math.min(100, d)) / 100 : d;
  return Math.round(Math.max(0, Math.min(valor, total - jaDescontado)) * 100) / 100;
}

/** "10%" ou "R$ 5,00" */
export function rotuloDescontoComanda(c: Pick<Comanda, "desconto" | "desconto_tipo">): string {
  const d = Number(c.desconto ?? 0);
  return c.desconto_tipo === "porcentagem" ? `${d.toString().replace(".", ",")}%` : `R$ ${d.toFixed(2).replace(".", ",")}`;
}

/** o desconto da comanda no formato da venda aberta do PDV ("5,00" e o tipo); null = sem desconto */
export function descontoComandaParaVenda(c: Pick<Comanda, "desconto" | "desconto_tipo">): { desconto: string; descontoTipo: "valor" | "porcentagem" } | null {
  const d = Number(c.desconto ?? 0);
  if (!(d > 0)) return null;
  const tipo = c.desconto_tipo === "porcentagem" ? "porcentagem" : "valor";
  return { desconto: (tipo === "porcentagem" ? d.toString() : d.toFixed(2)).replace(".", ","), descontoTipo: tipo };
}
