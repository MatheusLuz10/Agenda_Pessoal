import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, ChevronLeft, Loader2, LocateFixed, MapPin, MessageCircle, Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { IconeChama } from "@/modules/braseiro/ilustracoes";
import { FORMATOS } from "@/modules/braseiro/cardapio";
import {
  chamarPublico,
  linkMapa,
  linkWhats,
  moeda,
  pegarLocalizacao,
  precoItem,
  ROTULO_FORMA,
  ROTULO_STATUS,
  soDigitos,
  totaisPedido,
  type CardapioPedido,
  type FormaEntrega,
  type Formato,
  type ItemPedidoCardapio,
  type PedidoCliente,
  type StatusPedido,
} from "@/modules/braseiro/entregas";
import "@/modules/braseiro/braseiro.css";

// PEDIR NO BRASEIRO (/pedir): página pública do cliente (sem login).
// Escolhe a comida, toca em "Adicionar local automaticamente" (o destino),
// escolhe como paga e acompanha o pedido. O Braseiro aceita e o pedido vai
// para os motoboys (/entregador). Migração 0074.

const CHAVE_PEDIDO = "braseiro.meu-pedido";
const CHAVE_CLIENTE = "braseiro.cliente";
const QR_PIX = "/pix-qrcode-deusede.png";

interface Linha {
  chave: string;
  item: ItemPedidoCardapio;
  formato: Formato | null;
  quantidade: number;
}

const ler = <T,>(k: string): T | null => {
  try {
    const t = localStorage.getItem(k);
    return t ? (JSON.parse(t) as T) : null;
  } catch {
    return null;
  }
};
const gravar = (k: string, v: unknown) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* sem armazenamento: só não lembra */
  }
};

const campo =
  "h-12 w-full rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-preto)] px-3 text-base text-white placeholder:text-[var(--brs-suave)] focus:border-[var(--brs-brasa)] focus:outline-none";

export function PedirPage() {
  const [cardapio, setCardapio] = useState<CardapioPedido | null>(null);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [meu, setMeu] = useState<{ id: string; token: string } | null>(() => ler(CHAVE_PEDIDO));

  useEffect(() => {
    const antes = document.title;
    document.title = "Pedir — BRASEIRO";
    return () => {
      document.title = antes;
    };
  }, []);
  useEffect(() => {
    chamarPublico<CardapioPedido>("braseiro_pedido_cardapio").then(setCardapio, (e: Error) => setErroCarga(e.message));
  }, []);

  if (meu) {
    return (
      <Acompanhar
        pedido={meu}
        whatsapp={cardapio?.whatsapp ?? null}
        aoNovo={() => {
          gravar(CHAVE_PEDIDO, null);
          setMeu(null);
        }}
      />
    );
  }
  if (!cardapio)
    return (
      <Tela>
        <Topo />
        <p className={`mt-10 text-center text-sm ${erroCarga ? "text-white" : "text-[var(--brs-suave)]"}`}>{erroCarga ?? "Abrindo o cardápio…"}</p>
      </Tela>
    );
  if (!cardapio.aceitando)
    return (
      <Tela>
        <Topo />
        <div className="mt-8 rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-5 text-center">
          <p className="text-lg font-bold text-white">Não estamos recebendo pedidos agora.</p>
          {cardapio.whatsapp && (
            <a href={linkWhats(cardapio.whatsapp)} className="mt-3 inline-flex items-center gap-2 font-semibold text-[var(--brs-chama)] underline">
              <MessageCircle className="size-4" /> Falar no WhatsApp
            </a>
          )}
        </div>
      </Tela>
    );
  return (
    <FazerPedido
      cardapio={cardapio}
      aoPedir={(p) => {
        gravar(CHAVE_PEDIDO, p);
        setMeu(p);
      }}
    />
  );
}

function Tela({ children }: { children: React.ReactNode }) {
  return <div className="braseiro min-h-dvh bg-[var(--brs-preto)] px-4 pt-4 pb-32 text-white">{<div className="mx-auto max-w-xl">{children}</div>}</div>;
}

function Topo() {
  return (
    <header className="flex items-center gap-2">
      <IconeChama className="h-9 w-7" />
      <div>
        <p className="text-2xl leading-none font-black tracking-[0.2em] text-[var(--brs-vermelho)]">BRASEIRO</p>
        <p className="text-xs text-[var(--brs-suave)]">Pedido para entrega</p>
      </div>
    </header>
  );
}

function FazerPedido({ cardapio, aoPedir }: { cardapio: CardapioPedido; aoPedir: (p: { id: string; token: string }) => void }) {
  const salvo = ler<{ nome: string; whatsapp: string; referencia: string }>(CHAVE_CLIENTE);
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [escolhendo, setEscolhendo] = useState<ItemPedidoCardapio | null>(null);
  const [etapa, setEtapa] = useState<"cardapio" | "dados">("cardapio");
  const [nome, setNome] = useState(salvo?.nome ?? "");
  const [whatsapp, setWhatsapp] = useState(salvo?.whatsapp ?? "");
  const [referencia, setReferencia] = useState(salvo?.referencia ?? "");
  const [obs, setObs] = useState("");
  const [local, setLocal] = useState<{ lat: number; lng: number; precisao: number } | null>(null);
  const [buscandoLocal, setBuscandoLocal] = useState(false);
  const [pagamento, setPagamento] = useState<"antecipado" | "entrega" | null>(null);
  const [forma, setForma] = useState<FormaEntrega | null>(null);
  const [troco, setTroco] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [chave] = useState(() => crypto.randomUUID());

  const subtotal = linhas.reduce((s, l) => s + (precoItem(l.item, l.formato) ?? 0) * l.quantidade, 0);
  const qtd = linhas.reduce((s, l) => s + l.quantidade, 0);
  const formaFinal: FormaEntrega | null = pagamento === "antecipado" ? "pix" : forma;
  const t = totaisPedido(subtotal, cardapio, formaFinal);
  const espetos = cardapio.itens.filter((i) => i.categoria === "espetinhos");
  const acomp = cardapio.itens.filter((i) => i.categoria === "acompanhamentos");

  function adicionar(item: ItemPedidoCardapio, formato: Formato | null) {
    setLinhas((ls) => {
      const achou = ls.find((l) => l.item.id === item.id && l.formato === formato);
      if (achou) return ls.map((l) => (l === achou ? { ...l, quantidade: Math.min(l.quantidade + 1, 50) } : l));
      return [...ls, { chave: `${item.id}-${formato ?? ""}`, item, formato, quantidade: 1 }];
    });
    setEscolhendo(null);
  }
  const mudarQtd = (chaveL: string, d: number) => setLinhas((ls) => ls.map((l) => (l.chave === chaveL ? { ...l, quantidade: Math.max(0, Math.min(50, l.quantidade + d)) } : l)).filter((l) => l.quantidade > 0));

  async function pegarLocal() {
    setErro(null);
    setBuscandoLocal(true);
    try {
      setLocal(await pegarLocalizacao());
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setBuscandoLocal(false);
    }
  }

  async function enviar() {
    setErro(null);
    if (nome.trim().length < 2) return setErro("Escreva o seu nome.");
    if (soDigitos(whatsapp).length < 10) return setErro("Informe o WhatsApp com DDD.");
    if (!local) return setErro('Toque em "Adicionar local automaticamente" para o motoboy achar você.');
    if (!pagamento || !formaFinal) return setErro("Escolha como vai pagar.");
    const trocoN = troco.trim() ? Number(troco.replace(/\./g, "").replace(",", ".")) : null;
    if (formaFinal === "dinheiro" && trocoN !== null && (Number.isNaN(trocoN) || trocoN < t.total)) return setErro("O troco precisa ser para um valor maior que o total.");
    setEnviando(true);
    try {
      const r = await chamarPublico<{ id: string; token: string }>("braseiro_pedido_criar", {
        chave_idempotencia: chave,
        cliente_nome: nome.trim(),
        cliente_whatsapp: whatsapp,
        destino_texto: referencia.trim(),
        destino_lat: local.lat,
        destino_lng: local.lng,
        destino_precisao: local.precisao,
        itens: linhas.map((l) => ({ item_id: l.item.id, formato: l.formato, quantidade: l.quantidade })),
        observacoes: obs.trim(),
        pagamento,
        forma: formaFinal,
        troco_para: formaFinal === "dinheiro" ? trocoN : null,
      });
      gravar(CHAVE_CLIENTE, { nome: nome.trim(), whatsapp, referencia: referencia.trim() });
      aoPedir({ id: r.id, token: r.token });
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Tela>
      <Topo />
      {etapa === "cardapio" ? (
        <>
          <Grupo titulo="Espetinhos" itens={espetos} aoEscolher={(i) => (i.formatos ? setEscolhendo(i) : adicionar(i, null))} />
          <Grupo titulo="Acompanhamentos" itens={acomp} aoEscolher={(i) => adicionar(i, null)} />
          {!cardapio.itens.length && <p className="mt-8 text-center text-sm text-[var(--brs-suave)]">O cardápio ainda está vazio.</p>}
          {linhas.length > 0 && (
            <section className="mt-6 rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4" aria-label="Seu pedido">
              <h2 className="mb-2 font-bold">Seu pedido</h2>
              <ul className="divide-y divide-[var(--brs-linha)]">
                {linhas.map((l) => (
                  <li key={l.chave} className="flex items-center gap-2 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">{l.item.nome}</p>
                      <p className="text-xs text-[var(--brs-suave)]">
                        {l.formato ? `${FORMATOS.find((f) => f.valor === l.formato)?.curto} · ` : ""}
                        {moeda(precoItem(l.item, l.formato))}
                      </p>
                    </div>
                    <button type="button" aria-label={`Menos ${l.item.nome}`} onClick={() => mudarQtd(l.chave, -1)} className="flex size-9 items-center justify-center rounded-lg border border-[var(--brs-linha)]">
                      {l.quantidade === 1 ? <Trash2 className="size-4" /> : <Minus className="size-4" />}
                    </button>
                    <span className="w-6 text-center font-bold tabular-nums">{l.quantidade}</span>
                    <button type="button" aria-label={`Mais ${l.item.nome}`} onClick={() => mudarQtd(l.chave, 1)} className="flex size-9 items-center justify-center rounded-lg border border-[var(--brs-linha)]">
                      <Plus className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {linhas.length > 0 && (
            <BarraFixa>
              <button type="button" onClick={() => setEtapa("dados")} className="flex h-13 w-full items-center justify-between rounded-2xl bg-[var(--brs-vermelho)] px-5 py-3 font-bold">
                <span className="flex items-center gap-2">
                  <ShoppingBag className="size-5" /> {qtd} {qtd === 1 ? "item" : "itens"} · continuar
                </span>
                <span className="tabular-nums">{moeda(subtotal)}</span>
              </button>
            </BarraFixa>
          )}
        </>
      ) : (
        <div className="mt-4 grid gap-4">
          <button type="button" onClick={() => setEtapa("cardapio")} className="flex items-center gap-1 self-start text-sm font-semibold text-[var(--brs-chama)]">
            <ChevronLeft className="size-4" /> Voltar ao cardápio
          </button>

          <Caixa titulo="Seus dados">
            <label className="text-xs text-[var(--brs-suave)]">
              Nome
              <input className={`${campo} mt-1`} value={nome} maxLength={80} onChange={(e) => setNome(e.target.value)} autoComplete="name" />
            </label>
            <label className="text-xs text-[var(--brs-suave)]">
              WhatsApp (com DDD)
              <input className={`${campo} mt-1`} value={whatsapp} inputMode="tel" maxLength={20} onChange={(e) => setWhatsapp(e.target.value)} placeholder="(93) 99999-9999" autoComplete="tel" />
            </label>
          </Caixa>

          <Caixa titulo="Destino">
            <button
              type="button"
              onClick={() => void pegarLocal()}
              disabled={buscandoLocal}
              className={`flex h-14 items-center justify-center gap-2 rounded-xl text-base font-bold ${local ? "border border-[var(--brs-brasa)] text-[var(--brs-chama)]" : "bg-[var(--brs-brasa)] text-black"} disabled:opacity-60`}
            >
              {buscandoLocal ? <Loader2 className="size-5 animate-spin" /> : local ? <Check className="size-5" /> : <LocateFixed className="size-5" />}
              {buscandoLocal ? "Pegando o local…" : local ? "Local adicionado (atualizar)" : "Adicionar local automaticamente"}
            </button>
            {local && (
              <p className="flex flex-wrap items-center gap-x-2 text-xs text-[var(--brs-suave)]">
                <MapPin className="size-3.5" /> precisão de uns {local.precisao} m ·
                <a href={linkMapa(local.lat, local.lng)} target="_blank" rel="noreferrer" className="font-semibold text-[var(--brs-chama)] underline">
                  ver no mapa
                </a>
              </p>
            )}
            <label className="text-xs text-[var(--brs-suave)]">
              Ponto de referência (opcional)
              <input className={`${campo} mt-1`} value={referencia} maxLength={300} onChange={(e) => setReferencia(e.target.value)} placeholder="Ex.: casa azul, portão preto" />
            </label>
          </Caixa>

          <Caixa titulo="Pagamento">
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Quando paga">
              {(
                [
                  ["antecipado", "Pagar agora (PIX)"],
                  ["entrega", "Pagar na entrega"],
                ] as const
              ).map(([v, r]) => (
                <Opcao key={v} ativo={pagamento === v} onClick={() => setPagamento(v)}>
                  {r}
                </Opcao>
              ))}
            </div>
            {pagamento === "entrega" && (
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Forma na entrega">
                {(["dinheiro", "pix", "debito", "credito"] as const).map((f) => {
                  const pct = f === "debito" ? Number(cardapio.acrescimo_debito_pct) : f === "credito" ? Number(cardapio.acrescimo_credito_pct) : 0;
                  return (
                    <Opcao key={f} ativo={forma === f} onClick={() => setForma(f)}>
                      {ROTULO_FORMA[f]}
                      {pct > 0 && <span className="block text-xs font-normal opacity-80">+{pct.toLocaleString("pt-BR")}% da maquininha</span>}
                    </Opcao>
                  );
                })}
              </div>
            )}
            {pagamento === "entrega" && forma === "dinheiro" && (
              <label className="text-xs text-[var(--brs-suave)]">
                Troco para quanto? (opcional)
                <input className={`${campo} mt-1`} value={troco} inputMode="decimal" onChange={(e) => setTroco(e.target.value)} placeholder="Ex.: 100" />
              </label>
            )}
            {pagamento === "antecipado" && <p className="text-xs text-[var(--brs-suave)]">Depois de confirmar, aparece o QR code do PIX. O Braseiro aceita o pedido quando o PIX cair.</p>}
          </Caixa>

          <label className="text-xs text-[var(--brs-suave)]">
            Observação (opcional)
            <input className={`${campo} mt-1`} value={obs} maxLength={300} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: sem vinagrete" />
          </label>

          <dl className="grid gap-1 rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4 text-sm">
            <Valor rotulo={`Itens (${qtd})`} valor={t.subtotal} />
            <Valor rotulo="Taxa de entrega" valor={t.taxa} />
            {t.acrescimo > 0 && <Valor rotulo={`Acréscimo do cartão (${t.pct.toLocaleString("pt-BR")}%)`} valor={t.acrescimo} />}
            <div className="mt-1 flex justify-between border-t border-[var(--brs-linha)] pt-2 text-lg font-black">
              <dt>Total</dt>
              <dd className="text-[var(--brs-chama)] tabular-nums">{moeda(t.total)}</dd>
            </div>
          </dl>
          {erro && (
            <p role="alert" className="rounded-xl border border-[var(--brs-vermelho)]/60 bg-[var(--brs-vermelho)]/10 p-3 text-sm">
              {erro}
            </p>
          )}
          <BarraFixa>
            <button type="button" onClick={() => void enviar()} disabled={enviando} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--brs-vermelho)] px-5 py-3.5 text-base font-bold disabled:opacity-60">
              {enviando ? <Loader2 className="size-5 animate-spin" /> : <Check className="size-5" />} {enviando ? "Enviando…" : `Fazer pedido · ${moeda(t.total)}`}
            </button>
          </BarraFixa>
        </div>
      )}
      {erro && etapa === "cardapio" && <p className="mt-3 text-sm text-[var(--brs-vermelho)]">{erro}</p>}

      {escolhendo && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70" role="dialog" aria-modal="true" aria-label={`Como quer o ${escolhendo.nome}`} onClick={() => setEscolhendo(null)}>
          <div className="w-full max-w-xl rounded-t-3xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()}>
            <p className="text-lg font-black">{escolhendo.nome}</p>
            <p className="mb-3 text-sm text-[var(--brs-suave)]">Como você quer?</p>
            <div className="grid gap-2">
              {FORMATOS.map((f) => {
                const pr = precoItem(escolhendo, f.valor);
                if (pr === null) return null;
                return (
                  <button key={f.valor} type="button" onClick={() => adicionar(escolhendo, f.valor)} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--brs-linha)] px-4 py-3 text-left hover:border-[var(--brs-brasa)]">
                    <span>
                      <span className="block font-semibold">{f.rotulo}</span>
                      <span className="block text-xs text-[var(--brs-suave)]">{f.descricao}</span>
                    </span>
                    <span className="font-bold text-[var(--brs-chama)] tabular-nums">{moeda(pr)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </Tela>
  );
}

function Grupo({ titulo, itens, aoEscolher }: { titulo: string; itens: ItemPedidoCardapio[]; aoEscolher: (i: ItemPedidoCardapio) => void }) {
  if (!itens.length) return null;
  return (
    <section className="mt-6">
      <h2 className="mb-2 text-xs font-bold tracking-widest text-[var(--brs-chama)] uppercase">{titulo}</h2>
      <ul className="grid gap-2">
        {itens.map((i) => {
          const precos = i.formatos ? FORMATOS.map((f) => precoItem(i, f.valor)).filter((v): v is number => v !== null) : [Number(i.preco)];
          return (
            <li key={i.id}>
              <button
                type="button"
                disabled={i.esgotado}
                onClick={() => aoEscolher(i)}
                className="flex w-full items-center gap-3 rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] px-4 py-3 text-left hover:border-[var(--brs-brasa)] disabled:opacity-50"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{i.nome}</span>
                  {i.descricao && <span className="block text-xs text-[var(--brs-suave)]">{i.descricao}</span>}
                </span>
                <span className="shrink-0 text-right text-sm font-bold text-[var(--brs-chama)] tabular-nums">
                  {i.esgotado ? "esgotado" : precos.length > 1 ? `a partir de ${moeda(Math.min(...precos))}` : moeda(precos[0])}
                </span>
                {!i.esgotado && <Plus className="size-5 shrink-0 text-[var(--brs-brasa)]" />}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Caixa({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-3 rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4">
      <h2 className="font-bold">{titulo}</h2>
      {children}
    </section>
  );
}

function Opcao({ ativo, onClick, children }: { ativo: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={ativo}
      onClick={onClick}
      className={`min-h-12 rounded-xl border px-3 py-2 text-sm font-semibold ${ativo ? "border-[var(--brs-brasa)] bg-[var(--brs-brasa)] text-black" : "border-[var(--brs-linha)] text-white"}`}
    >
      {children}
    </button>
  );
}

function Valor({ rotulo, valor }: { rotulo: string; valor: number }) {
  return (
    <div className="flex justify-between text-[var(--brs-suave)]">
      <dt>{rotulo}</dt>
      <dd className="text-white tabular-nums">{moeda(valor)}</dd>
    </div>
  );
}

function BarraFixa({ children }: { children: React.ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--brs-linha)] bg-[var(--brs-preto)]/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur">
      <div className="mx-auto max-w-xl">{children}</div>
    </div>
  );
}

// ---------- acompanhar o pedido
const PASSOS: StatusPedido[] = ["recebido", "aceito", "em_entrega", "entregue"];

function Acompanhar({ pedido, whatsapp, aoNovo }: { pedido: { id: string; token: string }; whatsapp: string | null; aoNovo: () => void }) {
  const [d, setD] = useState<PedidoCliente | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const carregar = useCallback(() => {
    chamarPublico<PedidoCliente>("braseiro_pedido_acompanhar", pedido).then(
      (x) => {
        setD(x);
        setErro(null);
      },
      (e: Error) => setErro(e.message),
    );
  }, [pedido]);
  useEffect(() => {
    carregar();
    const t = setInterval(carregar, 15000);
    return () => clearInterval(t);
  }, [carregar]);
  const fim = d && ["entregue", "recusado", "cancelado"].includes(d.status);
  const passo = d ? PASSOS.indexOf(d.status) : -1;
  const itens = useMemo(() => d?.itens ?? [], [d]);

  return (
    <Tela>
      <Topo />
      {!d ? (
        <p className="mt-10 text-center text-sm text-[var(--brs-suave)]">{erro ?? "Abrindo o seu pedido…"}</p>
      ) : (
        <div className="mt-5 grid gap-4">
          <div className="rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4">
            <p className="text-sm text-[var(--brs-suave)]">Pedido nº {d.numero}</p>
            <p className={`text-2xl font-black ${d.status === "recusado" || d.status === "cancelado" ? "text-[var(--brs-vermelho)]" : "text-[var(--brs-chama)]"}`}>{ROTULO_STATUS[d.status]}</p>
            {d.motivo && <p className="mt-1 text-sm">Motivo: {d.motivo}</p>}
            {passo >= 0 && (
              <ol className="mt-4 grid grid-cols-4 gap-1" aria-label="Andamento">
                {PASSOS.map((s, k) => (
                  <li key={s} className="text-center text-[11px] leading-tight text-[var(--brs-suave)]">
                    <span className={`mb-1 block h-1.5 rounded-full ${k <= passo ? "bg-[var(--brs-brasa)]" : "bg-[var(--brs-linha)]"}`} />
                    {ROTULO_STATUS[s].split(" — ")[0]}
                  </li>
                ))}
              </ol>
            )}
            {d.motoboy && d.status === "em_entrega" && (
              <p className="mt-3 text-sm">
                Motoboy: <strong>{d.motoboy.nome}</strong>
                {d.motoboy.placa && ` · placa ${d.motoboy.placa}`} ·{" "}
                <a href={linkWhats(d.motoboy.whatsapp)} className="font-semibold text-[var(--brs-chama)] underline">
                  WhatsApp
                </a>
              </p>
            )}
          </div>

          {d.pagamento === "antecipado" && !d.pago && !fim && (
            <div className="grid justify-items-center gap-2 rounded-2xl border border-[var(--brs-brasa)]/60 bg-[var(--brs-carvao)] p-4 text-center">
              <p className="font-bold">Pague {moeda(d.total)} no PIX</p>
              <span className="rounded-xl bg-white p-2">
                <img src={QR_PIX} alt="QR code do PIX" width={400} height={400} className="size-56" />
              </span>
              <p className="text-xs text-[var(--brs-suave)]">Leia o QR code no app do banco e digite {moeda(d.total)}. O pedido é aceito quando o PIX cair.</p>
              {whatsapp && (
                <a href={linkWhats(whatsapp, `Pedido nº ${d.numero}: segue o comprovante do PIX de ${moeda(d.total)}.`)} className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--brs-chama)] underline">
                  <MessageCircle className="size-4" /> Mandar o comprovante no WhatsApp
                </a>
              )}
            </div>
          )}

          <div className="rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4 text-sm">
            <ul className="grid gap-1">
              {itens.map((i, k) => (
                <li key={k} className="flex justify-between gap-2">
                  <span>
                    {i.quantidade}× {i.nome}
                    {i.formato ? ` (${FORMATOS.find((f) => f.valor === i.formato)?.curto})` : ""}
                  </span>
                  <span className="tabular-nums">{moeda(i.subtotal)}</span>
                </li>
              ))}
            </ul>
            <div className="mt-2 grid gap-0.5 border-t border-[var(--brs-linha)] pt-2 text-[var(--brs-suave)]">
              <p className="flex justify-between">
                <span>Taxa de entrega</span>
                <span className="tabular-nums">{moeda(d.taxa_entrega)}</span>
              </p>
              {Number(d.acrescimo) > 0 && (
                <p className="flex justify-between">
                  <span>Acréscimo do cartão</span>
                  <span className="tabular-nums">{moeda(d.acrescimo)}</span>
                </p>
              )}
              <p className="flex justify-between text-base font-bold text-white">
                <span>Total</span>
                <span className="tabular-nums">{moeda(d.total)}</span>
              </p>
              <p>
                {d.pagamento === "antecipado" ? `PIX antecipado${d.pago ? " · pago" : " · aguardando o PIX"}` : `Paga na entrega: ${ROTULO_FORMA[d.forma]}`}
                {d.troco_para ? ` · troco para ${moeda(d.troco_para)}` : ""}
              </p>
            </div>
          </div>
          {fim && (
            <button type="button" onClick={aoNovo} className="h-12 rounded-2xl bg-[var(--brs-vermelho)] font-bold">
              Fazer outro pedido
            </button>
          )}
          {erro && <p className="text-xs text-[var(--brs-suave)]">{erro}</p>}
        </div>
      )}
    </Tela>
  );
}
