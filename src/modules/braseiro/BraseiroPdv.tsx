import { useEffect, useMemo, useState } from "react";
import { Flame, Minus, Plus, Printer, Search, ShoppingCart, Trash2, X } from "lucide-react";
import { DesenhoProduto, type Desenho } from "@/modules/braseiro/ilustracoes";
import { descreverComposicao, FORMATOS, menorPreco, precoNoFormato, real, ROTULO_GRUPO, rotuloFormato, type Formato, type ItemCardapio } from "@/modules/braseiro/cardapio";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { PendenteOffline } from "@/modules/deu-sede/data/offline";
import type { ProdutoPdv } from "@/modules/deu-sede/data/tipos";
import { precoTabela } from "@/modules/deu-sede/domain/pdv";
import { contemBusca, descreverEmbalagem, lerDecimal } from "@/modules/deu-sede/domain/formatos";

// PDV DO CHURRASQUINHO (BRASEIRO): a mesma estrutura do PDV da DEU SEDE!
// (categorias, produtos, carrinho, pagamento, comprovante), no visual do
// Braseiro.
//   * Espetinhos, acompanhamentos e combos: cardápio do Braseiro.
//   * Bebidas: produtos do ESTOQUE DA DEU SEDE! (preço e saldo de lá). Na
//     venda, viram uma venda da DEU SEDE! com a observação "Vendida no
//     churrasquinho" (migração 0031); o painel do Braseiro não as soma.
//   * Sabores: o espeto é vendido num FORMATO (simples, jantinha, coberto ou
//     só o espeto), cada um com o seu preço (migração 0033).
//   * Combos: na hora pergunta os sabores e as bebidas; as bebidas vão para a
//     DEU SEDE! pelo preço normal e o resto do combo fica com o Braseiro.

type Cat = "todos" | "espetinhos" | "acompanhamentos" | "combos" | "bebidas";
const CATS: { valor: Cat; rotulo: string }[] = [
  { valor: "todos", rotulo: "Todos" },
  { valor: "espetinhos", rotulo: "Espetinhos" },
  { valor: "acompanhamentos", rotulo: "Acompanhamentos" },
  { valor: "combos", rotulo: "Combos" },
  { valor: "bebidas", rotulo: "Bebidas" },
];

type Forma = "dinheiro" | "cartao" | "pix";
const FORMAS: { valor: Forma; rotulo: string }[] = [
  { valor: "dinheiro", rotulo: "Dinheiro" },
  { valor: "cartao", rotulo: "Cartão" },
  { valor: "pix", rotulo: "Pix" },
];
const QR_PIX = "/pix-qrcode-deusede.png";

interface EscolhaCombo {
  item: ItemCardapio;
  formato: Formato;
}
type Linha =
  | { chave: string; tipo: "braseiro"; item: ItemCardapio; formato: Formato | null; quantidade: number }
  | { chave: string; tipo: "combo"; item: ItemCardapio; escolhas: EscolhaCombo[]; bebidas: ProdutoPdv[]; quantidade: number }
  | { chave: string; tipo: "bebida"; produto: ProdutoPdv; unidade: "unidade" | "embalagem"; quantidade: number };

/** O que vai para a aba "Na brasa" depois da venda. */
export interface VendaFeita {
  numero: number | null;
  itens: { item: ItemCardapio; qtd: number }[];
  total: number;
  forma: string;
}

interface Recibo {
  numero: string;
  bebidasNumero: string | null;
  linhas: { nome: string; qtd: number; subtotal: number; deuSede: boolean }[];
  churrasco: number;
  bebidas: number;
  total: number;
  forma: string;
  recebido: number | null;
  troco: number | null;
  offline: boolean;
  hora: string;
}

const arred = (v: number) => Math.round(v * 100) / 100;
const precoLinha = (l: Linha): number | null =>
  l.tipo === "braseiro" ? precoNoFormato(l.item, l.formato) : l.tipo === "combo" ? Number(l.item.preco) : precoTabela(l.produto, l.unidade);
/** Parte do combo que vai para a DEU SEDE! (bebidas pelo preço normal). */
const bebidasDoCombo = (l: Linha) => (l.tipo === "combo" ? arred(l.bebidas.reduce((s, b) => s + (precoTabela(b, "unidade") ?? 0), 0)) : 0);
const nomeLinha = (l: Linha) =>
  l.tipo === "braseiro" ? `${l.item.nome}${l.formato ? ` · ${rotuloFormato(l.formato)}` : ""}` : l.tipo === "combo" ? `Combo ${l.item.nome}` : l.produto.nome;
const detalheCombo = (l: Extract<Linha, { tipo: "combo" }>) =>
  [...l.escolhas.map((e) => `${e.item.nome} (${rotuloFormato(e.formato).toLowerCase()})`), ...l.bebidas.map((b) => b.nome)].join(", ");
const unidadesBebida = (l: Extract<Linha, { tipo: "bebida" }>) => l.quantidade * (l.unidade === "embalagem" ? Number(l.produto.unidades_por_embalagem) || 1 : 1);

/** Desenho para a bebida, pela categoria/nome do produto da DEU SEDE!. */
function desenhoBebida(p: ProdutoPdv): Desenho {
  const t = `${p.categoria_nome} ${p.nome}`.toLowerCase();
  if (/água|agua/.test(t)) return "agua";
  if (/guaran/.test(t)) return "lata-guarana";
  if (/refri|coca|fanta|soda|refrigerante/.test(t)) return "lata-refri";
  if (/whisk|vodka|cacha|gin\b|rum\b|tequila|vinho|destilad|quente|conhaque|licor/.test(t)) return "destilado";
  if (/600|litr|garrafa|long neck/.test(t)) return "garrafa-cerveja";
  if (/energ/.test(t)) return "lata-guarana";
  return "lata-cerveja";
}

export function BraseiroPdv({ cardapio, aoVender }: { cardapio: ItemCardapio[]; aoVender: (v: VendaFeita) => void }) {
  const { dados: produtosDeuSede, erro: erroBebidas } = useConsulta<ProdutoPdv[]>("pdv_produtos");
  const [cat, setCat] = useState<Cat>("todos");
  const [busca, setBusca] = useState("");
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [forma, setForma] = useState<Forma>("dinheiro");
  const [recebido, setRecebido] = useState("");
  const [chave, setChave] = useState(() => crypto.randomUUID());
  const [finalizando, setFinalizando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [recibo, setRecibo] = useState<Recibo | null>(null);
  const [pixGrande, setPixGrande] = useState(false);
  const [carrinhoAberto, setCarrinhoAberto] = useState(false);
  const [escolhendoFormato, setEscolhendoFormato] = useState<ItemCardapio | null>(null);
  const [montandoCombo, setMontandoCombo] = useState<ItemCardapio | null>(null);

  // cardápio do Braseiro (sem as bebidas antigas: agora elas vêm da DEU SEDE!)
  const itensBraseiro = useMemo(() => cardapio.filter((i) => i.categoria !== "bebidas"), [cardapio]);
  const bebidas = useMemo(() => (produtosDeuSede ?? []).filter((p) => p.preco_venda !== null || p.preco_venda_embalagem !== null), [produtosDeuSede]);

  const mostraBraseiro = cat !== "bebidas";
  const listaBraseiro = itensBraseiro.filter((i) => (cat === "todos" || i.categoria === cat) && contemBusca(busca, i.nome, i.descricao));
  const listaBebidas = cat === "todos" || cat === "bebidas" ? bebidas.filter((p) => contemBusca(busca, p.nome, p.codigo, p.marca, p.categoria_nome)) : [];

  // totais
  const churrasco = arred(linhas.filter((l) => l.tipo !== "bebida").reduce((s, l) => s + ((precoLinha(l) ?? 0) - bebidasDoCombo(l)) * l.quantidade, 0));
  const totalBebidas = arred(linhas.reduce((s, l) => s + (l.tipo === "bebida" ? (precoLinha(l) ?? 0) * l.quantidade : bebidasDoCombo(l) * l.quantidade), 0));
  const total = arred(churrasco + totalBebidas);
  const valorRecebido = lerDecimal(recebido);
  const troco = forma === "dinheiro" && valorRecebido !== null && !Number.isNaN(valorRecebido) && valorRecebido >= total ? arred(valorRecebido - total) : null;
  const qtdItens = linhas.reduce((s, l) => s + l.quantidade, 0);

  // bebidas pedindo mais que o saldo da DEU SEDE!
  const semSaldo = useMemo(() => {
    const pedido = new Map<string, { p: ProdutoPdv; un: number }>();
    const somar = (p: ProdutoPdv, un: number) => {
      const x = pedido.get(p.produto_id) ?? { p, un: 0 };
      x.un += un;
      pedido.set(p.produto_id, x);
    };
    for (const l of linhas) {
      if (l.tipo === "bebida") somar(l.produto, unidadesBebida(l));
      if (l.tipo === "combo") for (const b of l.bebidas) somar(b, l.quantidade);
    }
    return [...pedido.values()].filter((x) => x.un > Number(x.p.saldo_unidades) + 1e-9);
  }, [linhas]);

  // sabor com formatos pergunta o formato; combo pergunta sabores e bebidas
  function tocarItem(item: ItemCardapio) {
    if (item.categoria === "combos" && item.composicao?.length) return setMontandoCombo(item);
    if (item.formatos) return setEscolhendoFormato(item);
    adicionarBraseiro(item, null);
  }
  function adicionarBraseiro(item: ItemCardapio, formato: Formato | null) {
    setErro(null);
    setLinhas((ls) => {
      const i = ls.findIndex((l) => l.tipo === "braseiro" && l.item.id === item.id && l.formato === formato);
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, quantidade: l.quantidade + 1 } : l));
      return [...ls, { chave: crypto.randomUUID(), tipo: "braseiro", item, formato, quantidade: 1 }];
    });
  }
  function adicionarCombo(item: ItemCardapio, escolhas: EscolhaCombo[], bebidasCombo: ProdutoPdv[]) {
    setErro(null);
    setLinhas((ls) => [...ls, { chave: crypto.randomUUID(), tipo: "combo", item, escolhas, bebidas: bebidasCombo, quantidade: 1 }]);
  }
  function adicionarBebida(produto: ProdutoPdv, unidade: "unidade" | "embalagem") {
    setErro(null);
    setLinhas((ls) => {
      const i = ls.findIndex((l) => l.tipo === "bebida" && l.produto.produto_id === produto.produto_id && l.unidade === unidade);
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, quantidade: l.quantidade + 1 } : l));
      return [...ls, { chave: crypto.randomUUID(), tipo: "bebida", produto, unidade, quantidade: 1 }];
    });
  }
  const mudarQtd = (chaveLinha: string, delta: number) =>
    setLinhas((ls) => ls.flatMap((l) => (l.chave !== chaveLinha ? [l] : l.quantidade + delta <= 0 ? [] : [{ ...l, quantidade: l.quantidade + delta }])));

  // Enter na busca adiciona o primeiro produto encontrado
  function aoTeclarBusca(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    const b = listaBraseiro.find((i) => !i.esgotado);
    if (b) tocarItem(b);
    else if (listaBebidas[0] && precoTabela(listaBebidas[0], "unidade") !== null) adicionarBebida(listaBebidas[0], "unidade");
    setBusca("");
  }

  async function finalizar() {
    if (!linhas.length) return setErro("Adicione produtos ao carrinho.");
    if (semSaldo.length) return setErro(`Sem estoque na DEU SEDE!: ${semSaldo.map((s) => `${s.p.nome} (saldo ${Number(s.p.saldo_unidades)} un)`).join(", ")}.`);
    if (forma === "dinheiro" && valorRecebido !== null && valorRecebido < total) return setErro("Valor recebido menor que o total.");
    setFinalizando(true);
    setErro(null);
    const itensBr = linhas.filter((l): l is Exclude<Linha, { tipo: "bebida" }> => l.tipo !== "bebida");
    const beb = linhas.filter((l): l is Extract<Linha, { tipo: "bebida" }> => l.tipo === "bebida");
    try {
      let offline = false;
      const r = await executar<{ braseiro: { numero: number } | null; bebidas: { numero_formatado: string } | null }>("braseiro_registrar_venda_pdv", {
        chave_idempotencia: chave,
        forma_pagamento: forma === "cartao" ? "debito" : forma,
        total_previsto: total,
        itens: itensBr.flatMap((l): object[] =>
          l.tipo === "braseiro"
            ? [{ item_id: l.item.id, quantidade: l.quantidade, ...(l.formato ? { formato: l.formato } : {}) }]
            : Array.from({ length: l.quantidade }, () => ({
                item_id: l.item.id,
                quantidade: 1,
                escolhas: l.escolhas.map((e) => ({ item_id: e.item.id, formato: e.formato, quantidade: 1 })),
                bebidas: l.bebidas.map((b) => ({ produto_id: b.produto_id, quantidade: 1 })),
              })),
        ),
        bebidas: beb.map((l) => ({ produto_id: l.produto.produto_id, unidade_venda: l.unidade, quantidade: l.quantidade })),
      }).catch((e) => {
        // sem internet: guardada no aparelho, enviada sozinha depois
        if (e instanceof PendenteOffline) {
          offline = true;
          return { braseiro: null, bebidas: null };
        }
        throw e;
      });
      const numero = r.braseiro?.numero ?? null;
      setRecibo({
        numero: numero !== null ? `#${String(numero).padStart(3, "0")}` : offline ? "(aguardando envio)" : "só bebidas",
        bebidasNumero: r.bebidas?.numero_formatado ?? null,
        linhas: linhas.map((l) => ({
          nome:
            l.tipo === "bebida"
              ? `${l.produto.nome}${l.unidade === "embalagem" ? ` (${descreverEmbalagem(l.produto.tipo_embalagem, l.produto.unidades_por_embalagem).toLowerCase()})` : ""}`
              : l.tipo === "combo"
                ? `${nomeLinha(l)}: ${detalheCombo(l)}`
                : nomeLinha(l),
          qtd: l.quantidade,
          subtotal: arred((precoLinha(l) ?? 0) * l.quantidade),
          deuSede: l.tipo === "bebida",
        })),
        churrasco,
        bebidas: totalBebidas,
        total,
        forma: FORMAS.find((f) => f.valor === forma)!.rotulo,
        recebido: forma === "dinheiro" ? valorRecebido : null,
        troco,
        offline,
        hora: new Date().toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }),
      });
      if (itensBr.length)
        aoVender({ numero, itens: itensBr.map((l) => ({ item: l.item, qtd: l.quantidade })), total: churrasco, forma: FORMAS.find((f) => f.valor === forma)!.rotulo });
      setLinhas([]);
      setRecebido("");
      setChave(crypto.randomUUID());
      setCarrinhoAberto(false); // celular: o carrinho vazio não fica por cima depois da venda
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setFinalizando(false);
    }
  }

  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-3 lg:grid-cols-[11rem_minmax(0,1fr)_23rem] lg:grid-rows-1 lg:gap-4">
      {/* categorias */}
      <nav aria-label="Categorias" className="min-w-0 lg:col-start-1 lg:row-start-1">
        <p className="mb-2 hidden px-1 text-xs font-bold tracking-widest text-[var(--brs-suave)] uppercase lg:block">Categorias</p>
        <ul className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
          {CATS.map((c) => (
            <li key={c.valor} className="shrink-0">
              <button
                type="button"
                onClick={() => setCat(c.valor)}
                aria-pressed={cat === c.valor}
                className={`h-10 w-full rounded-xl px-4 text-left text-sm font-semibold whitespace-nowrap ${
                  cat === c.valor ? "bg-[var(--brs-vermelho)] text-white" : "border border-[var(--brs-linha)] text-[var(--brs-suave)] hover:text-white lg:border-0"
                }`}
              >
                {c.rotulo}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      {/* produtos */}
      <section aria-label="Produtos" className="flex min-h-0 min-w-0 flex-col lg:col-start-3 lg:row-start-1">
        <label className="relative mb-3 block shrink-0">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--brs-suave)]" />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            onKeyDown={aoTeclarBusca}
            placeholder="Produto ou código (Enter adiciona)"
            aria-label="Pesquisar produto"
            className="h-11 w-full rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] pr-3 pl-9 text-base text-white placeholder:text-[var(--brs-suave)] focus:border-[var(--brs-vermelho)] focus:outline-none sm:text-sm"
          />
        </label>
        <ul className="min-h-0 flex-1 divide-y divide-[var(--brs-linha)] overflow-y-auto overscroll-contain rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] pb-20 lg:pb-0">
          {mostraBraseiro &&
            listaBraseiro.map((i) => (
              <li key={i.id} className={`flex items-center gap-3 px-3 py-2 ${i.esgotado ? "opacity-50" : ""}`}>
                <DesenhoProduto desenho={i.desenho} className="h-auto w-14 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-tight font-semibold break-words text-white">{i.nome}</p>
                  <p className="text-xs text-[var(--brs-suave)]">
                    {i.esgotado
                      ? "Acabou por hoje"
                      : i.categoria === "combos"
                        ? descreverComposicao(i.composicao, cardapio) || i.descricao || "Combo"
                        : i.formatos
                          ? "Simples, jantinha ou coberto"
                          : i.categoria === "acompanhamentos"
                            ? "Acompanhamento"
                            : "Espetinho"}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={i.esgotado}
                  onClick={() => tocarItem(i)}
                  aria-label={`Adicionar ${i.nome}`}
                  className="flex h-9 shrink-0 items-center gap-1 rounded-xl bg-[var(--brs-vermelho)] px-3 text-sm font-bold text-white hover:bg-[var(--brs-vermelho-escuro)] disabled:bg-[var(--brs-carvao-2)] disabled:text-[var(--brs-suave)]"
                >
                  <Plus className="size-3.5" />
                  {i.formatos ? (
                    <span className="flex flex-col items-start leading-none">
                      <span className="text-[10px] font-semibold opacity-80">a partir de</span>
                      {real(menorPreco(i))}
                    </span>
                  ) : (
                    real(menorPreco(i))
                  )}
                </button>
              </li>
            ))}
          {listaBebidas.map((p) => {
            const pu = precoTabela(p, "unidade");
            const pe = Number(p.unidades_por_embalagem) > 1 ? precoTabela(p, "embalagem") : null;
            const saldo = Number(p.saldo_unidades);
            return (
              <li key={p.produto_id} className={`flex items-center gap-3 px-3 py-2 ${saldo <= 0 ? "opacity-50" : ""}`}>
                <DesenhoProduto desenho={desenhoBebida(p)} className="h-auto w-14 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-tight font-semibold break-words text-white">{p.nome}</p>
                  <p className="text-xs text-[var(--brs-suave)]">
                    <span className="font-semibold text-[var(--brs-chama)]">DEU SEDE!</span> · estoque {saldo > 0 ? `${saldo} un` : "zerado"}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {pu !== null && (
                    <button
                      type="button"
                      disabled={saldo <= 0}
                      onClick={() => adicionarBebida(p, "unidade")}
                      className="flex h-9 items-center gap-1 rounded-xl bg-[var(--brs-vermelho)] px-3 text-sm font-bold text-white hover:bg-[var(--brs-vermelho-escuro)] disabled:bg-[var(--brs-carvao-2)] disabled:text-[var(--brs-suave)]"
                    >
                      <Plus className="size-3.5" /> 1 un · {real(pu)}
                    </button>
                  )}
                  {pe !== null && (
                    <button
                      type="button"
                      disabled={saldo < Number(p.unidades_por_embalagem)}
                      onClick={() => adicionarBebida(p, "embalagem")}
                      className="flex h-8 items-center gap-1 rounded-xl border border-[var(--brs-linha)] px-2.5 text-xs font-semibold text-white hover:border-[var(--brs-vermelho)] disabled:opacity-40"
                    >
                      <Plus className="size-3" /> {descreverEmbalagem(p.tipo_embalagem, p.unidades_por_embalagem).toLowerCase()} · {real(pe)}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
          {(cat === "bebidas" || cat === "todos") && erroBebidas && <li className="px-3 py-3 text-sm text-[var(--brs-vermelho)]">{erroBebidas}</li>}
          {(cat === "bebidas" || cat === "todos") && !produtosDeuSede && !erroBebidas && <li className="px-3 py-3 text-sm text-[var(--brs-suave)]">Carregando as bebidas da DEU SEDE!…</li>}
          {!listaBebidas.length && !(mostraBraseiro && listaBraseiro.length) && (produtosDeuSede || cat !== "bebidas") && (
            <li className="px-3 py-6 text-center text-sm text-[var(--brs-suave)]">Nenhum produto encontrado.</li>
          )}
        </ul>
        {cat === "bebidas" && (
          <p className="mt-2 px-1 text-xs text-[var(--brs-suave)]">As bebidas saem do estoque da DEU SEDE! e o valor delas vai para o caixa da DEU SEDE!.</p>
        )}
      </section>

      {/* carrinho */}
      {carrinhoAberto && <button type="button" aria-label="Fechar carrinho" onClick={() => setCarrinhoAberto(false)} className="fixed inset-0 z-30 bg-black/70 lg:hidden" />}
      <section aria-label="Carrinho" className={`min-w-0 flex-col overflow-hidden rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] ${carrinhoAberto ? "fixed inset-3 z-40 flex max-h-[calc(100dvh-1.5rem)]" : "hidden lg:flex"} lg:static lg:col-start-2 lg:row-start-1 lg:max-h-none`}>
        <div className="flex items-baseline justify-between gap-3 border-b border-[var(--brs-linha)] px-4 py-3">
          <h2 className="text-xl font-black text-white">Carrinho</h2>
          <span className="text-sm text-[var(--brs-suave)]">
            {qtdItens} {qtdItens === 1 ? "item" : "itens"}
          </span>
        </div>
        {!linhas.length ? (
          <div className="flex flex-col items-center gap-2 px-6 py-10 text-center text-[var(--brs-suave)]">
            <ShoppingCart className="size-10" aria-hidden />
            <p>Toque nos produtos para adicionar.</p>
          </div>
        ) : (
          <ul className="min-h-0 flex-1 divide-y divide-[var(--brs-linha)] overflow-y-auto overscroll-contain px-4">
            {linhas.map((l) => {
              const preco = precoLinha(l) ?? 0;
              const nome = nomeLinha(l);
              return (
                <li key={l.chave} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                  <div className="min-w-[9rem] flex-1">
                    <p className="leading-tight font-semibold break-words text-white">{nome}</p>
                    <p className="text-xs text-[var(--brs-suave)]">
                      {l.tipo === "bebida" ? (
                        <>
                          <span className="font-semibold text-[var(--brs-chama)]">DEU SEDE!</span>
                          {l.unidade === "embalagem" ? ` · ${descreverEmbalagem(l.produto.tipo_embalagem, l.produto.unidades_por_embalagem).toLowerCase()}` : " · unidade"} ·{" "}
                        </>
                      ) : null}
                      {l.tipo === "combo" ? (
                        <>
                          {detalheCombo(l)}
                          {l.bebidas.length > 0 && <span className="text-[var(--brs-chama)]"> · {real(bebidasDoCombo(l))} das bebidas vão para a DEU SEDE!</span>}
                        </>
                      ) : (
                        <>{real(preco)} cada</>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-preto)]">
                    <button type="button" aria-label={`Menos ${nome}`} onClick={() => mudarQtd(l.chave, -1)} className="flex size-10 items-center justify-center text-white">
                      <Minus className="size-4" />
                    </button>
                    <span className="w-8 text-center font-bold text-white tabular-nums">{l.quantidade}</span>
                    <button type="button" aria-label={`Mais ${nome}`} disabled={l.tipo === "combo"} onClick={() => mudarQtd(l.chave, 1)} className="flex size-10 items-center justify-center text-[var(--brs-vermelho)] disabled:opacity-30">
                      <Plus className="size-4" />
                    </button>
                  </div>
                  <span className="w-20 text-right font-bold text-white tabular-nums">{real(preco * l.quantidade)}</span>
                  <button type="button" aria-label={`Tirar ${nome}`} onClick={() => mudarQtd(l.chave, -l.quantidade)} className="flex size-9 items-center justify-center rounded-lg text-[var(--brs-suave)] hover:text-[var(--brs-vermelho)]">
                    <Trash2 className="size-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <div className="shrink-0 border-t border-[var(--brs-linha)] px-4 pt-4 pb-4">
          <div className="mb-3 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Forma de pagamento">
            {FORMAS.map((f) => (
              <button
                key={f.valor}
                type="button"
                role="radio"
                aria-checked={forma === f.valor}
                onClick={() => setForma(f.valor)}
                className={`h-11 rounded-xl border text-sm font-semibold ${forma === f.valor ? "border-[var(--brs-vermelho)] bg-[var(--brs-vermelho)]/15 text-white" : "border-[var(--brs-linha)] text-[var(--brs-suave)]"}`}
              >
                {f.rotulo}
              </button>
            ))}
          </div>
          {forma === "dinheiro" && (
            <label className="mb-3 flex items-center justify-between gap-3 text-sm text-[var(--brs-suave)]">
              Valor recebido
              <input
                inputMode="decimal"
                value={recebido}
                onChange={(e) => setRecebido(e.target.value)}
                placeholder="0,00"
                className="h-11 w-32 rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-preto)] px-3 text-right text-base font-bold text-white focus:border-[var(--brs-vermelho)] focus:outline-none"
              />
            </label>
          )}
          {forma === "pix" && (
            <div className="mb-3 flex items-center gap-3 rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-preto)] p-3">
              <span className="shrink-0 rounded-lg bg-white p-1.5">
                <img src={QR_PIX} alt="QR code do PIX" width={400} height={400} className="size-24" />
              </span>
              <div className="flex min-w-0 flex-col gap-1 text-sm">
                <p className="font-bold text-white">Pague com PIX</p>
                <p className="text-[var(--brs-suave)]">
                  Leia o QR code e pague <strong className="text-[var(--brs-chama)] tabular-nums">{real(total)}</strong>.
                </p>
                <button type="button" onClick={() => setPixGrande(true)} className="self-start font-semibold text-[var(--brs-chama)] underline">
                  Mostrar grande
                </button>
              </div>
            </div>
          )}
          <dl className="grid gap-1 rounded-xl bg-[var(--brs-preto)] p-3 text-sm">
            <div className="flex justify-between text-[var(--brs-suave)]">
              <dt>Churrasquinho e acompanhamentos</dt>
              <dd className="tabular-nums">{real(churrasco)}</dd>
            </div>
            <div className="flex justify-between text-[var(--brs-suave)]">
              <dt>Bebidas (vão para a DEU SEDE!)</dt>
              <dd className="tabular-nums">{real(totalBebidas)}</dd>
            </div>
            <div className="mt-1 flex items-baseline justify-between text-2xl font-black text-white">
              <dt>Total</dt>
              <dd className="text-[var(--brs-chama)] tabular-nums">{real(total)}</dd>
            </div>
            {troco !== null && (
              <div className="flex justify-between text-lg font-bold text-[var(--brs-chama)]">
                <dt>Troco</dt>
                <dd className="tabular-nums">{real(troco)}</dd>
              </div>
            )}
          </dl>
          {erro && (
            <p role="alert" className={`mt-3 rounded-xl border px-3 py-2 text-sm font-semibold ${erro.startsWith("Sem internet") ? "border-[var(--brs-chama)]/50 text-[var(--brs-chama)]" : "border-[var(--brs-vermelho)]/60 bg-[var(--brs-vermelho)]/10 text-white"}`}>
              {erro}
            </p>
          )}
          <button
            type="button"
            onClick={() => void finalizar()}
            disabled={finalizando || !linhas.length}
            className="mt-3 flex h-13 w-full items-center justify-center gap-2 rounded-xl bg-[var(--brs-vermelho)] text-lg font-black text-white hover:bg-[var(--brs-vermelho-escuro)] disabled:opacity-50"
          >
            <Flame className="size-5" /> {finalizando ? "Finalizando…" : `Finalizar venda · ${real(total)}`}
          </button>
        </div>
      </section>

      {/* celular: atalho fixo para o carrinho */}
      {linhas.length > 0 && (
        <button
          type="button"
          onClick={() => setCarrinhoAberto(true)}
          className="fixed inset-x-4 bottom-4 z-30 mx-auto flex h-14 max-w-md items-center justify-between rounded-2xl bg-[var(--brs-vermelho)] px-5 font-bold text-white shadow-[0_8px_30px_rgba(215,38,30,0.45)] lg:hidden"
        >
          <span className="flex items-center gap-2">
            <ShoppingCart className="size-5" /> Carrinho ({qtdItens})
          </span>
          <span className="tabular-nums">{real(total)}</span>
        </button>
      )}

      {escolhendoFormato && (
        <EscolherFormato
          item={escolhendoFormato}
          aoEscolher={(f) => {
            adicionarBraseiro(escolhendoFormato, f);
            setEscolhendoFormato(null);
          }}
          aoFechar={() => setEscolhendoFormato(null)}
        />
      )}
      {montandoCombo && (
        <MontarCombo
          combo={montandoCombo}
          cardapio={cardapio}
          bebidas={bebidas}
          aoConfirmar={(esc, bebs) => {
            adicionarCombo(montandoCombo, esc, bebs);
            setMontandoCombo(null);
          }}
          aoFechar={() => setMontandoCombo(null)}
        />
      )}
      {pixGrande && <PixGrande total={total} aoFechar={() => setPixGrande(false)} />}
      {recibo && <Comprovante recibo={recibo} aoFechar={() => setRecibo(null)} />}
    </div>
  );
}

function EscolherFormato({ item, aoEscolher, aoFechar }: { item: ItemCardapio; aoEscolher: (f: Formato) => void; aoFechar: () => void }) {
  return (
    <Janela titulo={item.nome} aoFechar={aoFechar}>
      <p className="mb-3 text-sm text-[var(--brs-suave)]">Como vai ser?</p>
      <ul className="grid gap-2">
        {FORMATOS.map((f) => {
          const preco = precoNoFormato(item, f.valor);
          if (preco === null) return null;
          return (
            <li key={f.valor}>
              <button
                type="button"
                onClick={() => aoEscolher(f.valor)}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-preto)] px-4 py-3 text-left hover:border-[var(--brs-vermelho)]"
              >
                <span className="min-w-0">
                  <span className="block font-bold text-white">{f.rotulo}</span>
                  <span className="block text-xs text-[var(--brs-suave)]">{f.descricao}</span>
                </span>
                <span className="shrink-0 text-lg font-black text-[var(--brs-chama)] tabular-nums">{real(preco)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </Janela>
  );
}

const COBERTURAS: Formato[] = ["coberto_alho", "coberto_verde", "coberto_crocante"];

function MontarCombo({
  combo, cardapio, bebidas, aoConfirmar, aoFechar,
}: {
  combo: ItemCardapio; cardapio: ItemCardapio[]; bebidas: ProdutoPdv[];
  aoConfirmar: (escolhas: EscolhaCombo[], bebidas: ProdutoPdv[]) => void; aoFechar: () => void;
}) {
  const sabores = cardapio.filter((i) => i.formatos && !i.esgotado);
  // no combo entram as bebidas de lata / 350 ml (refri, cerveja, água...), não garrafas e destilados
  const latas = bebidas.filter((b) => precoTabela(b, "unidade") !== null && Number(b.saldo_unidades) > 0 && !["garrafa-cerveja", "destilado"].includes(desenhoBebida(b)));
  // cada espeto do combo vira uma escolha (sabor + formato)
  const vagas = (combo.composicao ?? []).flatMap((p) =>
    p.tipo === "espeto" ? Array.from({ length: p.quantidade }, () => p.formato) : [],
  );
  const nBebidas = (combo.composicao ?? []).reduce((s, p) => s + (p.tipo === "bebida" ? p.quantidade : 0), 0);
  const fixos = (combo.composicao ?? []).flatMap((p) => (p.tipo === "item" ? [p] : []));
  const [escolhas, setEscolhas] = useState<{ item: string; formato: Formato }[]>(() =>
    vagas.map((g) => ({ item: sabores[0]?.id ?? "", formato: g === "coberto" ? "coberto_alho" : g })),
  );
  const [bebs, setBebs] = useState<string[]>(() => Array.from({ length: nBebidas }, () => ""));
  const pronto = escolhas.every((e) => e.item) && bebs.every(Boolean);
  const valorBebidas = arred(
    bebs.reduce((s, id) => {
      const b = latas.find((x) => x.produto_id === id);
      return s + (b ? (precoTabela(b, "unidade") ?? 0) : 0);
    }, 0),
  );
  const campoSel = "h-11 w-full rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-preto)] px-3 text-sm text-white focus:border-[var(--brs-vermelho)] focus:outline-none";
  return (
    <Janela titulo={`Combo ${combo.nome} · ${real(Number(combo.preco))}`} aoFechar={aoFechar}>
      <div className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto pr-1">
        {vagas.map((g, n) => (
          <fieldset key={n} className="rounded-xl border border-[var(--brs-linha)] p-3">
            <legend className="px-1 text-xs font-bold tracking-wide text-[var(--brs-chama)] uppercase">
              {n + 1}º · {ROTULO_GRUPO[g]}
            </legend>
            <div className={`grid gap-2 ${g === "coberto" ? "grid-cols-[minmax(0,1fr)_8.5rem]" : ""}`}>
              <select
                aria-label={`Sabor do ${n + 1}º espeto`}
                value={escolhas[n].item}
                onChange={(e) => setEscolhas((es) => es.map((x, j) => (j === n ? { ...x, item: e.target.value } : x)))}
                className={campoSel}
              >
                {sabores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nome}
                  </option>
                ))}
              </select>
              {g === "coberto" && (
                <select
                  aria-label={`Cobertura do ${n + 1}º espeto`}
                  value={escolhas[n].formato}
                  onChange={(e) => setEscolhas((es) => es.map((x, j) => (j === n ? { ...x, formato: e.target.value as Formato } : x)))}
                  className={campoSel}
                >
                  {COBERTURAS.map((c) => (
                    <option key={c} value={c}>
                      {rotuloFormato(c).replace("Coberto ", "")}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </fieldset>
        ))}
        {bebs.map((b, n) => (
          <label key={`b${n}`} className="text-xs font-bold tracking-wide text-[var(--brs-chama)] uppercase">
            {n + 1}ª bebida (DEU SEDE!)
            <select aria-label={`${n + 1}ª bebida`} value={b} onChange={(e) => setBebs((bs) => bs.map((x, j) => (j === n ? e.target.value : x)))} className={`${campoSel} mt-1 normal-case`}>
              <option value="">Escolha a bebida…</option>
              {latas.map((l) => (
                <option key={l.produto_id} value={l.produto_id}>
                  {l.nome} · {real(precoTabela(l, "unidade") ?? 0)}
                </option>
              ))}
            </select>
          </label>
        ))}
        {fixos.length > 0 && (
          <p className="text-sm text-[var(--brs-suave)]">
            Já vem: {fixos.map((f) => `${f.quantidade > 1 ? `${f.quantidade} × ` : ""}${cardapio.find((i) => i.id === f.item_id)?.nome ?? "item"}`).join(", ")}.
          </p>
        )}
        {nBebidas > 0 && (
          <p className="text-xs text-[var(--brs-suave)]">
            Das {real(Number(combo.preco))}, {real(valorBebidas)} das bebidas vão para a DEU SEDE! e {real(Number(combo.preco) - valorBebidas)} ficam com o Braseiro.
          </p>
        )}
      </div>
      <button
        type="button"
        disabled={!pronto || Number(combo.preco) < valorBebidas}
        onClick={() =>
          aoConfirmar(
            escolhas.map((e) => ({ item: sabores.find((s) => s.id === e.item)!, formato: e.formato })),
            bebs.map((id) => latas.find((l) => l.produto_id === id)!),
          )
        }
        className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--brs-vermelho)] text-base font-black text-white disabled:opacity-50"
      >
        <Plus className="size-5" /> Pôr no carrinho
      </button>
    </Janela>
  );
}

function textoRecibo(r: Recibo): string {
  const l: string[] = ["BRASEIRO — espetinhos na brasa", `Comanda ${r.numero} · ${r.hora}`, ""];
  for (const x of r.linhas) l.push(`${x.qtd} × ${x.nome}${x.deuSede ? " *" : ""}`.padEnd(30) + real(x.subtotal).padStart(12));
  l.push("", `Churrasquinho: ${real(r.churrasco)}`, `Bebidas*: ${real(r.bebidas)}`, `TOTAL: ${real(r.total)}`, `Pagamento: ${r.forma}`);
  if (r.recebido !== null) l.push(`Recebido: ${real(r.recebido)}`);
  if (r.troco !== null) l.push(`Troco: ${real(r.troco)}`);
  l.push("", `* bebidas da DEU SEDE!${r.bebidasNumero ? ` (venda ${r.bebidasNumero})` : ""}`);
  if (r.offline) l.push("Venda feita sem internet: será enviada quando a conexão voltar.");
  return l.join("\n");
}

function Comprovante({ recibo, aoFechar }: { recibo: Recibo; aoFechar: () => void }) {
  function imprimir() {
    const w = window.open("", "_blank", "width=380,height=600");
    if (!w) return;
    w.document.write(`<pre style="font:13px monospace;white-space:pre-wrap">${textoRecibo(recibo).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!)}</pre>`);
    w.document.close();
    w.focus();
    w.print();
  }
  return (
    <Janela titulo={recibo.offline ? "Venda guardada (sem internet)" : `Venda ${recibo.numero} concluída`} aoFechar={aoFechar}>
      <pre className="max-h-[50vh] overflow-auto rounded-xl bg-[var(--brs-preto)] p-3 font-mono text-xs whitespace-pre-wrap text-white">{textoRecibo(recibo)}</pre>
      <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={imprimir} className="flex h-11 items-center justify-center gap-2 rounded-xl border border-[var(--brs-linha)] px-4 font-semibold text-white">
          <Printer className="size-4" /> Imprimir
        </button>
        <button type="button" onClick={aoFechar} className="h-11 rounded-xl bg-[var(--brs-vermelho)] px-5 font-bold text-white">
          Nova venda
        </button>
      </div>
    </Janela>
  );
}

function PixGrande({ total, aoFechar }: { total: number; aoFechar: () => void }) {
  return (
    <Janela titulo="Pague com PIX" aoFechar={aoFechar}>
      <div className="flex flex-col items-center gap-3 text-center">
        <span className="rounded-2xl bg-white p-3">
          <img src={QR_PIX} alt="QR code do PIX" width={400} height={400} className="size-[min(72vw,20rem)]" />
        </span>
        <p className="text-[var(--brs-suave)]">Leia o QR code no app do banco e pague:</p>
        <p className="text-3xl font-black text-[var(--brs-chama)] tabular-nums">{real(total)}</p>
      </div>
    </Janela>
  );
}

function Janela({ titulo, aoFechar, children }: { titulo: string; aoFechar: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => e.key === "Escape" && aoFechar();
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [aoFechar]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={titulo}>
      <button type="button" className="absolute inset-0 bg-black/75" aria-label="Fechar" onClick={aoFechar} />
      <div className="relative w-full rounded-t-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] px-5 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:max-w-md sm:rounded-2xl">
        <div className="mb-3 flex items-center justify-between gap-2">
          <p className="text-lg font-black text-white">{titulo}</p>
          <button type="button" onClick={aoFechar} aria-label="Fechar" className="flex size-10 items-center justify-center rounded-xl text-[var(--brs-suave)] hover:bg-[var(--brs-carvao-2)] hover:text-white">
            <X className="size-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
