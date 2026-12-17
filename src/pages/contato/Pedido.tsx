import { useEffect, useMemo, useState } from "react";
import { Banknote, Bike, Check, CreditCard, LoaderCircle, LocateFixed, MapPin, Minus, Plus, QrCode, ShoppingBag, Store, Trash2, X } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { moeda } from "@/modules/deu-sede/domain/formatos";
import { linkWhatsapp, type InfoSite } from "@/modules/deu-sede/domain/site";
import {
  chaveItem,
  descreverFaixas,
  distanciaKm,
  kmTexto,
  mensagemPedidoWhatsapp,
  ROTULO_PAGAMENTO_SITE,
  ROTULO_STATUS_SITE,
  taxaPorDistancia,
  totaisPedido,
  type ConfigEntregaSite,
  type DadosCheckout,
  type FormaPagamentoSite,
  type ItemPedidoSite,
  type StatusPedidoSite,
} from "@/modules/deu-sede/domain/entrega";
import { C } from "@/pages/contato/cores";
import { IconeWhatsapp } from "@/pages/contato/estilo";

// PEDIDO E ENTREGA PELO SITE (0091): botões, barra, acompanhar e a tela do pedido.
import { CHAVE_CLIENTE, CHAVE_ULTIMO, guardar, ler, type Carrinho } from "@/pages/contato/usePedido";

// ---------- botões do cartão do produto
export function BotaoAdicionar({ carrinho, item, rotulo }: { carrinho: Carrinho; item: ItemPedidoSite; rotulo: string }) {
  const qtd = carrinho.qtdDe(item);
  if (qtd === 0) {
    return (
      <button
        type="button"
        onClick={() => carrinho.somar(item, 1)}
        aria-label={`Adicionar ${rotulo}`}
        className="flex h-10 w-full items-center justify-center gap-1.5 rounded-full text-[13px] font-bold transition-transform active:scale-95"
        style={{ background: C.escuro, color: C.amarelo }}
      >
        <Plus className="size-4" strokeWidth={3} /> {item.embalagem ? (item.rotuloEmbalagem ?? "Caixa") : "Adicionar"}
      </button>
    );
  }
  return <Contador qtd={qtd} rotulo={rotulo} menos={() => carrinho.somar(item, -1)} mais={() => carrinho.somar(item, 1)} legenda={item.embalagem ? item.rotuloEmbalagem : undefined} />;
}

function Contador({ qtd, rotulo, menos, mais, legenda }: { qtd: number; rotulo: string; menos: () => void; mais: () => void; legenda?: string }) {
  return (
    <div className="flex h-10 w-full items-center justify-between rounded-full px-1" style={{ background: C.amarelo, color: C.escuro }}>
      <button type="button" onClick={menos} aria-label={`Tirar um ${rotulo}`} className="flex size-8 items-center justify-center rounded-full active:scale-90" style={{ background: "#fff" }}>
        {qtd === 1 ? <Trash2 className="size-4" /> : <Minus className="size-4" strokeWidth={3} />}
      </button>
      <span className="text-center text-[14px] leading-none font-black tabular-nums" aria-live="polite">
        {qtd}
        {legenda && <span className="block text-[10px] font-bold">{legenda}</span>}
      </span>
      <button type="button" onClick={mais} aria-label={`Mais um ${rotulo}`} className="flex size-8 items-center justify-center rounded-full active:scale-90" style={{ background: C.escuro, color: C.amarelo }}>
        <Plus className="size-4" strokeWidth={3} />
      </button>
    </div>
  );
}

// ---------- barra de baixo com o pedido
export function BarraPedido({ carrinho, aoAbrir }: { carrinho: Carrinho; aoAbrir: () => void }) {
  const t = totaisPedido(carrinho.itens, 0);
  return (
    <button
      type="button"
      onClick={aoAbrir}
      className="flex h-14 w-full items-center justify-between gap-2.5 rounded-full pr-5 pl-2 text-[16px] font-extrabold shadow-[0_12px_30px_-8px_rgba(0,31,7,0.55)] transition-transform active:scale-[0.98]"
      style={{ background: C.escuro, color: C.creme }}
    >
      <span className="flex items-center gap-2.5">
        <span className="flex size-10 items-center justify-center rounded-full text-[15px] font-black" style={{ background: C.amarelo, color: C.escuro }}>
          {t.qtd}
        </span>
        Ver meu pedido
      </span>
      {!t.semPreco && <span className="tabular-nums" style={{ color: C.amarelo }}>{moeda(t.subtotal)}</span>}
    </button>
  );
}

// ---------- acompanhar o último pedido mandado pelo app
export function AcompanharPedido({ info }: { info: InfoSite }) {
  const [ultimo, setUltimo] = useState(() => ler<{ id: string; numero: number } | null>(CHAVE_ULTIMO, null));
  const [sit, setSit] = useState<{ status: StatusPedidoSite; motivo: string | null } | null>(null);
  useEffect(() => {
    const ouvir = () => setUltimo(ler(CHAVE_ULTIMO, null));
    window.addEventListener("deusede-site-pedido", ouvir);
    return () => window.removeEventListener("deusede-site-pedido", ouvir);
  }, []);
  useEffect(() => {
    if (!ultimo || !supabase) return;
    let vivo = true;
    const buscar = () =>
      supabase?.rpc("deusede_site_pedido_situacao", { p_id: ultimo.id }).then(({ data }) => {
        if (!vivo) return;
        if (!data) {
          guardar(CHAVE_ULTIMO, null);
          setUltimo(null);
        } else setSit(data as { status: StatusPedidoSite; motivo: string | null });
      }, () => undefined);
    void buscar();
    const t = window.setInterval(() => document.visibilityState === "visible" && void buscar(), 20000);
    return () => {
      vivo = false;
      window.clearInterval(t);
    };
  }, [ultimo]);
  if (!ultimo || !sit) return null;
  const fim = sit.status === "concluido" || sit.status === "cancelado";
  const zap = linkWhatsapp(info.whatsapp, `Olá! Quero saber do meu pedido nº ${ultimo.numero} feito pelo site.`);
  return (
    <section aria-label="Seu pedido" className="rounded-2xl p-3.5 ring-2" style={{ background: "#fff", ["--tw-ring-color" as string]: sit.status === "cancelado" ? C.erro : C.ouro }}>
      <div className="flex items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full" style={{ background: sit.status === "cancelado" ? "#fde7e5" : "#fff4d6", color: sit.status === "cancelado" ? C.erro : C.dourado }}>
          {sit.status === "saiu" ? <Bike className="size-5" /> : sit.status === "concluido" ? <Check className="size-5" /> : <ShoppingBag className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold tracking-wider uppercase" style={{ color: C.suave }}>Seu pedido nº {ultimo.numero}</p>
          <p className="text-[16px] leading-snug font-extrabold" style={{ color: C.tinta }}>{ROTULO_STATUS_SITE[sit.status]}</p>
          {sit.motivo && sit.status === "cancelado" && <p className="text-[13px]" style={{ color: C.suave }}>{sit.motivo}</p>}
          {!fim && <p className="mt-0.5 text-[12px]" style={{ color: C.suave }}>Atualiza sozinho.</p>}
        </div>
        {fim && (
          <button type="button" aria-label="Fechar aviso do pedido" onClick={() => (guardar(CHAVE_ULTIMO, null), setUltimo(null))} className="p-1" style={{ color: C.suave }}>
            <X className="size-5" />
          </button>
        )}
      </div>
      {zap && !fim && (
        <a href={zap} target="_blank" rel="noopener noreferrer" className="mt-2.5 flex h-10 items-center justify-center gap-1.5 rounded-full text-[13px] font-bold" style={{ background: "#e8f6ec", color: "#0f6b34" }}>
          <IconeWhatsapp className="size-4" /> Falar sobre o pedido
        </a>
      )}
    </section>
  );
}

// ---------- tela do pedido (carrinho + entrega + pagamento + enviar)
type Local = { estado: "nada" } | { estado: "buscando" } | { estado: "ok"; lat: number; lng: number; km: number; taxa: number | null } | { estado: "erro"; msg: string };

export function TelaPedido({ info, entrega, carrinho, aoFechar }: { info: InfoSite; entrega: ConfigEntregaSite; carrinho: Carrinho; aoFechar: () => void }) {
  const salvo = ler<Partial<DadosCheckout>>(CHAVE_CLIENTE, {});
  const [tipo, setTipo] = useState<"entrega" | "retirada">(entrega.ativo ? "entrega" : "retirada");
  const [nome, setNome] = useState(salvo.nome ?? "");
  const [telefone, setTelefone] = useState(salvo.telefone ?? "");
  const [endereco, setEndereco] = useState(salvo.endereco ?? "");
  const [referencia, setReferencia] = useState(salvo.referencia ?? "");
  const [forma, setForma] = useState<FormaPagamentoSite>("pix");
  const [troco, setTroco] = useState("");
  const [observacao, setObservacao] = useState("");
  const [local, setLocal] = useState<Local>({ estado: "nada" });
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [feito, setFeito] = useState<{ numero: number; mensagem: string } | null>(null);

  // trava a rolagem da página de trás
  useEffect(() => {
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = antes;
    };
  }, []);

  const ehEntrega = tipo === "entrega" && entrega.ativo;
  const localOk = local.estado === "ok" ? local : null;
  const taxa = ehEntrega && localOk ? localOk.taxa : null;
  const foraDaArea = ehEntrega && localOk !== null && localOk.taxa === null;
  const t = totaisPedido(carrinho.itens, ehEntrega ? taxa : 0);
  const dados: DadosCheckout = {
    nome,
    telefone,
    tipo: ehEntrega ? "entrega" : "retirada",
    endereco,
    referencia,
    local: localOk ? { lat: localOk.lat, lng: localOk.lng } : null,
    km: localOk?.km ?? null,
    taxa,
    forma,
    troco,
    observacao,
  };
  const temZap = entrega.pedido_whatsapp && !!linkWhatsapp(info.whatsapp, "x");
  const faixas = useMemo(() => descreverFaixas(entrega.faixas), [entrega.faixas]);

  function pegarLocalizacao() {
    setErro(null);
    if (!("geolocation" in navigator) || !entrega.loja) return setLocal({ estado: "erro", msg: "Este celular não mandou a localização. Escreva o endereço: a taxa a gente combina." });
    setLocal({ estado: "buscando" });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const km = distanciaKm(entrega.loja!, { lat, lng });
        setLocal({ estado: "ok", lat, lng, km, taxa: taxaPorDistancia(entrega.faixas, km) });
      },
      (e) =>
        setLocal({
          estado: "erro",
          msg: e.code === e.PERMISSION_DENIED ? "Você não liberou a localização. Pode escrever o endereço: a taxa a gente combina." : "Não deu para achar sua localização agora. Tente de novo ou escreva o endereço.",
        }),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  }

  function conferir(pelo: "app" | "whatsapp"): string | null {
    if (carrinho.itens.length === 0) return "Seu pedido está vazio.";
    if (ehEntrega && endereco.trim().length < 5) return "Escreva o endereço da entrega.";
    if (foraDaArea) return "Esse endereço fica fora da nossa área de entrega. Escolha retirar na loja ou chame no WhatsApp.";
    if (pelo === "app") {
      if (nome.trim().length < 2) return "Escreva seu nome.";
      const d = telefone.replace(/\D/g, "");
      if (d.length < 10 || d.length > 13) return "Escreva seu WhatsApp com DDD, para a loja falar com você.";
    }
    return null;
  }

  function lembrarCliente() {
    guardar(CHAVE_CLIENTE, { nome: nome.trim(), telefone: telefone.trim(), endereco: endereco.trim(), referencia: referencia.trim() });
  }

  async function enviarApp() {
    const problema = conferir("app");
    if (problema) return setErro(problema);
    if (!supabase) return setErro("Sem conexão agora. Tente pelo WhatsApp.");
    setErro(null);
    setEnviando(true);
    try {
      const { data, error } = await supabase.rpc("deusede_site_enviar_pedido", {
        p: {
          nome: nome.trim(),
          telefone,
          tipo: dados.tipo,
          endereco: endereco.trim(),
          referencia: referencia.trim(),
          lat: dados.local?.lat ?? null,
          lng: dados.local?.lng ?? null,
          forma_pagamento: forma,
          troco_para: forma === "dinheiro" && troco.trim() ? Number(troco.replace(/\./g, "").replace(",", ".")) || null : null,
          observacao: observacao.trim(),
          itens: carrinho.itens.map((i) => ({ produto_id: i.produto_id, quantidade: i.quantidade, embalagem: i.embalagem })),
        },
      });
      if (error) throw new Error(error.message);
      const r = data as { id: string; numero: number; taxa_entrega: number | null };
      lembrarCliente();
      guardar(CHAVE_ULTIMO, { id: r.id, numero: r.numero });
      window.dispatchEvent(new Event("deusede-site-pedido"));
      setFeito({ numero: r.numero, mensagem: mensagemPedidoWhatsapp(carrinho.itens, { ...dados, taxa: r.taxa_entrega === null ? taxa : Number(r.taxa_entrega) }, r.numero) });
      carrinho.limpar();
    } catch (e) {
      const m = (e as Error).message;
      setErro(/fetch|network/i.test(m) ? "Sem internet agora. Tente de novo ou mande pelo WhatsApp." : m);
    } finally {
      setEnviando(false);
    }
  }

  function enviarWhatsapp() {
    const problema = conferir("whatsapp");
    if (problema) return setErro(problema);
    setErro(null);
    lembrarCliente();
    window.open(linkWhatsapp(info.whatsapp, mensagemPedidoWhatsapp(carrinho.itens, dados)), "_blank", "noopener,noreferrer");
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="titulo-pedido" className="fixed inset-0 z-40 flex justify-center" style={{ background: "rgba(0,0,0,0.55)" }}>
      <div className="flex h-full w-full max-w-md flex-col" style={{ background: C.papel, color: C.tinta }}>
        <header className="flex items-center gap-3 px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)] pb-3" style={{ background: C.escuro, color: C.creme }}>
          <ShoppingBag className="size-6" style={{ color: C.ouro }} />
          <h2 id="titulo-pedido" className="flex-1 text-xl font-black">{feito ? "Pedido enviado!" : "Meu pedido"}</h2>
          <button type="button" onClick={aoFechar} aria-label="Fechar" className="flex size-10 items-center justify-center rounded-full" style={{ background: "rgba(255,255,255,0.1)" }}>
            <X className="size-5" />
          </button>
        </header>

        {feito ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
            <span className="flex size-20 items-center justify-center rounded-full" style={{ background: "#e8f6ec", color: "#0f6b34" }}>
              <Check className="size-10" strokeWidth={3} />
            </span>
            <p className="text-2xl font-black">Pedido nº {feito.numero}</p>
            <p className="text-[15px]" style={{ color: C.suave }}>
              A loja já recebeu. Você acompanha aqui no site se foi aceito e quando saiu para entrega.
            </p>
            {linkWhatsapp(info.whatsapp, "x") && (
              <a href={linkWhatsapp(info.whatsapp, feito.mensagem)} target="_blank" rel="noopener noreferrer" className="flex h-12 w-full items-center justify-center gap-2 rounded-full text-[15px] font-bold" style={{ background: "#e8f6ec", color: "#0f6b34" }}>
                <IconeWhatsapp className="size-5" /> Avisar também no WhatsApp
              </a>
            )}
            <button type="button" onClick={aoFechar} className="h-12 w-full rounded-full text-[15px] font-extrabold" style={{ background: C.escuro, color: C.amarelo }}>
              Voltar para o site
            </button>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto px-4 pt-4 pb-6">
              {carrinho.itens.length === 0 ? (
                <p className="py-16 text-center text-[15px]" style={{ color: C.suave }}>
                  Seu pedido está vazio. Toque em “Adicionar” nos produtos.
                </p>
              ) : (
                <div className="flex flex-col gap-5">
                  {/* itens */}
                  <Bloco titulo="Produtos">
                    <ul className="flex flex-col divide-y" style={{ borderColor: C.linha }}>
                      {carrinho.itens.map((i) => (
                        <li key={chaveItem(i)} className="flex items-center gap-3 py-2.5">
                          <span className="min-w-0 flex-1">
                            <span className="block text-[14px] leading-snug font-bold">{i.nome}</span>
                            <span className="block text-[12.5px]" style={{ color: C.suave }}>
                              {i.embalagem ? (i.rotuloEmbalagem ?? "Caixa") : "Unidade"}
                              {i.preco !== null && ` · ${moeda(i.preco * i.quantidade)}`}
                            </span>
                          </span>
                          <span className="w-28 shrink-0">
                            <Contador qtd={i.quantidade} rotulo={i.nome} menos={() => carrinho.somar(i, -1)} mais={() => carrinho.somar(i, 1)} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  </Bloco>

                  {/* entrega ou retirada */}
                  <Bloco titulo="Como você quer receber?">
                    <div className="grid grid-cols-2 gap-2">
                      <Opcao ativo={ehEntrega} desligado={!entrega.ativo} onClick={() => setTipo("entrega")} icone={<Bike className="size-5" />} texto="Entrega" />
                      <Opcao ativo={!ehEntrega} onClick={() => setTipo("retirada")} icone={<Store className="size-5" />} texto="Retirar na loja" />
                    </div>
                    {!entrega.ativo && <p className="mt-2 text-[13px]" style={{ color: C.suave }}>No momento a gente não está entregando: só retirada na loja.</p>}
                    {ehEntrega && (
                      <div className="mt-3 flex flex-col gap-3">
                        {faixas && <p className="text-[12.5px]" style={{ color: C.suave }}>Taxa de entrega pela distância da loja: {faixas}.</p>}
                        {entrega.aviso && <p className="text-[12.5px] font-semibold" style={{ color: C.dourado }}>{entrega.aviso}</p>}
                        <button
                          type="button"
                          onClick={pegarLocalizacao}
                          disabled={local.estado === "buscando"}
                          className="flex h-12 items-center justify-center gap-2 rounded-full text-[15px] font-bold ring-2 disabled:opacity-70"
                          style={{ background: "#fff", color: C.verde, ["--tw-ring-color" as string]: C.verde }}
                        >
                          {local.estado === "buscando" ? <LoaderCircle className="size-5 animate-spin" /> : <LocateFixed className="size-5" />}
                          {local.estado === "buscando" ? "Buscando sua localização…" : localOk ? "Atualizar minha localização" : "Usar minha localização"}
                        </button>
                        {localOk && (
                          <p
                            className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-[14px] font-semibold"
                            style={localOk.taxa === null ? { background: "#fde7e5", color: C.erro } : { background: "#e8f6ec", color: "#0f6b34" }}
                          >
                            <MapPin className="size-5 shrink-0" />
                            {localOk.taxa === null
                              ? `Você está a ${kmTexto(localOk.km)}: fora da nossa área de entrega.`
                              : `Você está a ${kmTexto(localOk.km)} da loja. Entrega: ${localOk.taxa > 0 ? moeda(localOk.taxa) : "grátis"}.`}
                          </p>
                        )}
                        {local.estado === "erro" && <p className="text-[13px] font-semibold" style={{ color: C.erro }}>{local.msg}</p>}
                        {local.estado === "nada" && <p className="text-[12.5px]" style={{ color: C.suave }}>Sem a localização, a taxa fica a combinar.</p>}
                        <CampoTexto rotulo="Endereço (rua, número, bairro)" valor={endereco} mudar={setEndereco} autoComplete="street-address" max={200} />
                        <CampoTexto rotulo="Ponto de referência (opcional)" valor={referencia} mudar={setReferencia} max={200} />
                      </div>
                    )}
                  </Bloco>

                  {/* pagamento */}
                  <Bloco titulo="Pagamento">
                    <div className="grid grid-cols-3 gap-2">
                      <Opcao ativo={forma === "pix"} onClick={() => setForma("pix")} icone={<QrCode className="size-5" />} texto="Pix" />
                      <Opcao ativo={forma === "dinheiro"} onClick={() => setForma("dinheiro")} icone={<Banknote className="size-5" />} texto="Dinheiro" />
                      <Opcao ativo={forma === "cartao"} onClick={() => setForma("cartao")} icone={<CreditCard className="size-5" />} texto="Cartão" />
                    </div>
                    {forma === "dinheiro" && (
                      <div className="mt-3">
                        <CampoTexto rotulo="Troco para quanto? (opcional)" valor={troco} mudar={(v) => setTroco(v.replace(/[^\d,]/g, ""))} inputMode="decimal" max={10} />
                      </div>
                    )}
                    {forma === "cartao" && <p className="mt-2 text-[12.5px]" style={{ color: C.suave }}>A maquininha vai {ehEntrega ? "com o entregador" : "no balcão"}.</p>}
                  </Bloco>

                  {/* quem */}
                  <Bloco titulo="Seus dados">
                    <div className="flex flex-col gap-3">
                      <CampoTexto rotulo="Seu nome" valor={nome} mudar={setNome} autoComplete="name" max={80} />
                      <CampoTexto rotulo="Seu WhatsApp com DDD" valor={telefone} mudar={setTelefone} autoComplete="tel" inputMode="tel" max={20} />
                      <CampoTexto rotulo="Observação (opcional)" valor={observacao} mudar={setObservacao} max={300} />
                    </div>
                  </Bloco>

                  {/* resumo */}
                  <Bloco titulo="Resumo">
                    <dl className="flex flex-col gap-1.5 text-[14px]">
                      <Linha rotulo="Produtos" valor={t.semPreco ? "a confirmar" : moeda(t.subtotal)} />
                      {ehEntrega && <Linha rotulo="Entrega" valor={taxa === null ? (foraDaArea ? "fora da área" : "a combinar") : taxa > 0 ? moeda(taxa) : "grátis"} />}
                      <Linha rotulo="Pagamento" valor={ROTULO_PAGAMENTO_SITE[forma]} />
                      <div className="mt-1 flex items-baseline justify-between border-t pt-2" style={{ borderColor: C.linha }}>
                        <dt className="font-extrabold">Total</dt>
                        <dd className="text-xl font-black tabular-nums" style={{ color: C.verde }}>
                          {t.semPreco || (ehEntrega && taxa === null) ? (t.semPreco ? "a confirmar" : `${moeda(t.subtotal)} + entrega`) : moeda(t.total)}
                        </dd>
                      </div>
                    </dl>
                    <p className="mt-2 text-[12px]" style={{ color: C.suave }}>Promoções e combos a loja confere na hora. Venda de bebida alcoólica só para maiores de 18 anos.</p>
                  </Bloco>
                </div>
              )}
            </div>

            {carrinho.itens.length > 0 && (
              <footer className="flex flex-col gap-2 border-t px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]" style={{ background: "#fff", borderColor: C.linha }}>
                {erro && (
                  <p role="alert" className="rounded-xl px-3 py-2 text-[13.5px] font-semibold" style={{ background: "#fde7e5", color: C.erro }}>
                    {erro}
                  </p>
                )}
                {entrega.pedido_app && (
                  <button
                    type="button"
                    onClick={enviarApp}
                    disabled={enviando}
                    className="flex h-14 items-center justify-center gap-2 rounded-full text-[16px] font-extrabold disabled:opacity-70"
                    style={{ background: `linear-gradient(135deg, ${C.amarelo}, ${C.ouro})`, color: C.escuro }}
                  >
                    {enviando ? <LoaderCircle className="size-5 animate-spin" /> : <ShoppingBag className="size-5" />}
                    {enviando ? "Enviando…" : "Enviar pedido pelo site"}
                  </button>
                )}
                {temZap && (
                  <button
                    type="button"
                    onClick={enviarWhatsapp}
                    className="flex h-12 items-center justify-center gap-2 rounded-full text-[15px] font-bold"
                    style={entrega.pedido_app ? { background: "#e8f6ec", color: "#0f6b34" } : { background: "#1faa59", color: "#fff" }}
                  >
                    <IconeWhatsapp className="size-5" /> Enviar pelo WhatsApp
                  </button>
                )}
              </footer>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Bloco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl p-3.5 shadow-[0_6px_20px_-14px_rgba(0,31,7,0.4)] ring-1" style={{ background: "#fff", ["--tw-ring-color" as string]: C.linha }}>
      <h3 className="mb-2.5 text-[13px] font-extrabold tracking-wide uppercase" style={{ color: C.dourado }}>{titulo}</h3>
      {children}
    </section>
  );
}

function Opcao({ ativo, desligado, onClick, icone, texto }: { ativo: boolean; desligado?: boolean; onClick: () => void; icone: React.ReactNode; texto: string }) {
  return (
    <button
      type="button"
      aria-pressed={ativo}
      disabled={desligado}
      onClick={onClick}
      className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[13px] font-bold ring-2 transition-colors disabled:opacity-40"
      style={ativo ? { background: C.escuro, color: C.amarelo, ["--tw-ring-color" as string]: C.escuro } : { background: "#fff", color: C.tinta, ["--tw-ring-color" as string]: C.linha }}
    >
      {icone}
      {texto}
    </button>
  );
}

function CampoTexto({ rotulo, valor, mudar, autoComplete, inputMode, max }: { rotulo: string; valor: string; mudar: (v: string) => void; autoComplete?: string; inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"]; max: number }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[13px] font-semibold" style={{ color: C.suave }}>{rotulo}</span>
      <input
        value={valor}
        onChange={(e) => mudar(e.target.value)}
        autoComplete={autoComplete}
        inputMode={inputMode}
        maxLength={max}
        className="h-12 rounded-xl px-3.5 text-base outline-none ring-1 focus:ring-2"
        style={{ background: C.papel, color: C.tinta, ["--tw-ring-color" as string]: C.linha }}
      />
    </label>
  );
}

function Linha({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="flex items-baseline justify-between">
      <dt style={{ color: C.suave }}>{rotulo}</dt>
      <dd className="font-semibold tabular-nums">{valor}</dd>
    </div>
  );
}
