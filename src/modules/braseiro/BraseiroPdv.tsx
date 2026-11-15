import { useEffect, useMemo, useState } from "react";
import { Flame, Minus, Plus, Printer, Search, ShoppingCart, Trash2, X } from "lucide-react";
import { DesenhoProduto, type Desenho } from "@/modules/braseiro/ilustracoes";
import { real, type ItemCardapio } from "@/modules/braseiro/cardapio";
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
const QR_PIX = "/pix-qrcode.png";

type Linha =
  | { chave: string; tipo: "braseiro"; item: ItemCardapio; quantidade: number }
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
const precoLinha = (l: Linha): number | null => (l.tipo === "braseiro" ? Number(l.item.preco) : precoTabela(l.produto, l.unidade));
const unidadesBebida = (l: Extract<Linha, { tipo: "bebida" }>) => l.quantidade * (l.unidade === "embalagem" ? Number(l.produto.unidades_por_embalagem) || 1 : 1);

/** Desenho para a bebida, pela categoria/nome do produto da DEU SEDE!. */
function desenhoBebida(p: ProdutoPdv): Desenho {
  const t = `${p.categoria_nome} ${p.nome}`.toLowerCase();
  if (/água|agua/.test(t)) return "agua";
  if (/guaran/.test(t)) return "lata-guarana";
  if (/refri|coca|fanta|soda|refrigerante/.test(t)) return "lata-refri";
  if (/600|litr|garrafa|long neck|whisk|vodka|cacha|gin|rum|tequila|vinho|destilad|quente/.test(t)) return "garrafa-cerveja";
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

  // cardápio do Braseiro (sem as bebidas antigas: agora elas vêm da DEU SEDE!)
  const itensBraseiro = useMemo(() => cardapio.filter((i) => i.categoria !== "bebidas"), [cardapio]);
  const bebidas = useMemo(() => (produtosDeuSede ?? []).filter((p) => p.preco_venda !== null || p.preco_venda_embalagem !== null), [produtosDeuSede]);

  const mostraBraseiro = cat !== "bebidas";
  const listaBraseiro = itensBraseiro.filter((i) => (cat === "todos" || i.categoria === cat) && contemBusca(busca, i.nome, i.descricao));
  const listaBebidas = cat === "todos" || cat === "bebidas" ? bebidas.filter((p) => contemBusca(busca, p.nome, p.codigo, p.marca, p.categoria_nome)) : [];

  // totais
  const churrasco = arred(linhas.filter((l) => l.tipo === "braseiro").reduce((s, l) => s + (precoLinha(l) ?? 0) * l.quantidade, 0));
  const totalBebidas = arred(linhas.filter((l) => l.tipo === "bebida").reduce((s, l) => s + (precoLinha(l) ?? 0) * l.quantidade, 0));
  const total = arred(churrasco + totalBebidas);
  const valorRecebido = lerDecimal(recebido);
  const troco = forma === "dinheiro" && valorRecebido !== null && !Number.isNaN(valorRecebido) && valorRecebido >= total ? arred(valorRecebido - total) : null;
  const qtdItens = linhas.reduce((s, l) => s + l.quantidade, 0);

  // bebidas pedindo mais que o saldo da DEU SEDE!
  const semSaldo = useMemo(() => {
    const pedido = new Map<string, { p: ProdutoPdv; un: number }>();
    for (const l of linhas)
      if (l.tipo === "bebida") {
        const x = pedido.get(l.produto.produto_id) ?? { p: l.produto, un: 0 };
        x.un += unidadesBebida(l);
        pedido.set(l.produto.produto_id, x);
      }
    return [...pedido.values()].filter((x) => x.un > Number(x.p.saldo_unidades) + 1e-9);
  }, [linhas]);

  function adicionarBraseiro(item: ItemCardapio) {
    setErro(null);
    setLinhas((ls) => {
      const i = ls.findIndex((l) => l.tipo === "braseiro" && l.item.id === item.id);
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, quantidade: l.quantidade + 1 } : l));
      return [...ls, { chave: crypto.randomUUID(), tipo: "braseiro", item, quantidade: 1 }];
    });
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
    if (b) adicionarBraseiro(b);
    else if (listaBebidas[0] && precoTabela(listaBebidas[0], "unidade") !== null) adicionarBebida(listaBebidas[0], "unidade");
    setBusca("");
  }

  async function finalizar() {
    if (!linhas.length) return setErro("Adicione produtos ao carrinho.");
    if (semSaldo.length) return setErro(`Sem estoque na DEU SEDE!: ${semSaldo.map((s) => `${s.p.nome} (saldo ${Number(s.p.saldo_unidades)} un)`).join(", ")}.`);
    if (forma === "dinheiro" && valorRecebido !== null && valorRecebido < total) return setErro("Valor recebido menor que o total.");
    setFinalizando(true);
    setErro(null);
    const itensBr = linhas.filter((l): l is Extract<Linha, { tipo: "braseiro" }> => l.tipo === "braseiro");
    const beb = linhas.filter((l): l is Extract<Linha, { tipo: "bebida" }> => l.tipo === "bebida");
    try {
      let offline = false;
      const r = await executar<{ braseiro: { numero: number } | null; bebidas: { numero_formatado: string } | null }>("braseiro_registrar_venda_pdv", {
        chave_idempotencia: chave,
        forma_pagamento: forma === "cartao" ? "debito" : forma,
        total_previsto: total,
        itens: itensBr.map((l) => ({ item_id: l.item.id, quantidade: l.quantidade })),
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
          nome: l.tipo === "braseiro" ? l.item.nome : `${l.produto.nome}${l.unidade === "embalagem" ? ` (${descreverEmbalagem(l.produto.tipo_embalagem, l.produto.unidades_por_embalagem).toLowerCase()})` : ""}`,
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
                  <p className="text-xs text-[var(--brs-suave)]">{i.esgotado ? "Acabou por hoje" : i.categoria === "acompanhamentos" ? "Acompanhamento" : i.categoria === "combos" ? "Combo" : "Espetinho"}</p>
                </div>
                <button
                  type="button"
                  disabled={i.esgotado}
                  onClick={() => adicionarBraseiro(i)}
                  className="flex h-9 shrink-0 items-center gap-1 rounded-xl bg-[var(--brs-vermelho)] px-3 text-sm font-bold text-white hover:bg-[var(--brs-vermelho-escuro)] disabled:bg-[var(--brs-carvao-2)] disabled:text-[var(--brs-suave)]"
                >
                  <Plus className="size-3.5" /> {real(Number(i.preco))}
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
              const nome = l.tipo === "braseiro" ? l.item.nome : l.produto.nome;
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
                      {real(preco)} cada
                    </p>
                  </div>
                  <div className="flex items-center rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-preto)]">
                    <button type="button" aria-label={`Menos ${nome}`} onClick={() => mudarQtd(l.chave, -1)} className="flex size-10 items-center justify-center text-white">
                      <Minus className="size-4" />
                    </button>
                    <span className="w-8 text-center font-bold text-white tabular-nums">{l.quantidade}</span>
                    <button type="button" aria-label={`Mais ${nome}`} onClick={() => mudarQtd(l.chave, 1)} className="flex size-10 items-center justify-center text-[var(--brs-vermelho)]">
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

      {pixGrande && <PixGrande total={total} aoFechar={() => setPixGrande(false)} />}
      {recibo && <Comprovante recibo={recibo} aoFechar={() => setRecibo(null)} />}
    </div>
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
