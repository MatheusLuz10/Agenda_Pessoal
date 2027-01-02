import { useEffect, useMemo, useState } from "react";
import { Banknote, Bike, CalendarClock, Check, Copy, Clock, CreditCard, LoaderCircle, LocateFixed, MapPin, Minus, Plus, QrCode, ShoppingBag, ShoppingCart, Store, Trash2, X } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { moeda } from "@/modules/deu-sede/domain/formatos";
import { linkWhatsapp, type InfoSite } from "@/modules/deu-sede/domain/site";
import {
  chaveItem,
  codigoPedido,
  descreverFaixas,
  enderecoCompleto,
  faltaNoPedido,
  distanciaKm,
  kmTexto,
  mensagemPedidoWhatsapp,
  ROTULO_PAGAMENTO_SITE,
  ROTULO_STATUS_SITE,
  rotuloItemSite,
  taxaPorDistancia,
  totaisPedido,
  type ConfigEntregaSite,
  type DadosCheckout,
  type FormaPagamentoSite,
  type ItemPedidoSite,
  type StatusPedidoSite,
} from "@/modules/deu-sede/domain/entrega";
import { entregaAberta, lojaAberta, MENSAGEM_ATENDENTE, TEXTO_HORARIO_ENTREGA, TEXTO_HORARIO_LOJA } from "@/modules/deu-sede/domain/horarioPedidos";
import { AVISO_CARRINHO_CONSUMO_NO_LOCAL, OBS_CONSUMO_NO_LOCAL, temConsumoNoLocal, TEXTO_CONSUMO_NO_LOCAL, TEXTO_SEM_ENTREGA } from "@/modules/deu-sede/domain/consumoNoLocal";
import { diasParaAgendar, horariosDoDia, paraIso, textoAgendado, type ConfigAgendamento } from "@/modules/deu-sede/domain/agendamento";
import { C } from "@/pages/contato/cores";
import { PagarPixAgendado, type PedidoPix } from "@/pages/contato/PixAgendado";
import { IconeWhatsapp } from "@/pages/contato/estilo";
import { PesquisaNoFim } from "@/pages/contato/Pesquisa";

// PEDIDO E ENTREGA PELO SITE (0091): botões, barra, acompanhar e a tela do pedido.
import { acessoDoCliente } from "@/pages/contato/sessaoCliente";
import { CHAVE_CLIENTE, CHAVE_ULTIMO, guardar, ler, type Carrinho, type UltimoPedido } from "@/pages/contato/usePedido";

// ---------- botões do cartão do produto
export function BotaoAdicionar({ carrinho, item, rotulo }: { carrinho: Carrinho; item: ItemPedidoSite; rotulo: string }) {
  const qtd = carrinho.qtdDe(item);
  const cabe = carrinho.cabeMais(item);
  if (qtd === 0) {
    return (
      <button
        type="button"
        disabled={!cabe}
        onClick={() => carrinho.somar(item, 1)}
        aria-label={`Adicionar ${rotulo}`}
        className="flex h-10 w-full items-center justify-center gap-1.5 rounded-full text-[13px] font-bold transition-transform active:scale-95 disabled:opacity-50"
        style={{ background: C.escuro, color: C.amarelo }}
      >
        {cabe && <Plus className="size-4" strokeWidth={3} />} {!cabe ? "Sem mais no estoque" : item.embalagem ? (item.rotuloEmbalagem ?? "Caixa") : "Adicionar"}
      </button>
    );
  }
  return <Contador qtd={qtd} rotulo={rotulo} menos={() => carrinho.somar(item, -1)} mais={() => carrinho.somar(item, 1)} noLimite={!cabe} legenda={!cabe ? "é o que temos" : item.embalagem ? item.rotuloEmbalagem : undefined} />;
}

function Contador({ qtd, rotulo, menos, mais, legenda, noLimite }: { qtd: number; rotulo: string; menos: () => void; mais: () => void; legenda?: string; noLimite?: boolean }) {
  return (
    <div className="flex h-10 w-full items-center justify-between rounded-full px-1" style={{ background: C.amarelo, color: C.escuro }}>
      <button type="button" onClick={menos} aria-label={`Tirar um ${rotulo}`} className="flex size-8 items-center justify-center rounded-full active:scale-90" style={{ background: "#fff" }}>
        {qtd === 1 ? <Trash2 className="size-4" /> : <Minus className="size-4" strokeWidth={3} />}
      </button>
      <span className="text-center text-[14px] leading-none font-black tabular-nums" aria-live="polite">
        {qtd}
        {legenda && <span className="block text-[10px] font-bold">{legenda}</span>}
      </span>
      <button type="button" onClick={mais} disabled={noLimite} aria-label={noLimite ? `Não tem mais ${rotulo} no estoque` : `Mais um ${rotulo}`} className="flex size-8 items-center justify-center rounded-full active:scale-90 disabled:opacity-35" style={{ background: C.escuro, color: C.amarelo }}>
        <Plus className="size-4" strokeWidth={3} />
      </button>
    </div>
  );
}

// ---------- selo da cerveja 600ml no cartão do produto (site escuro)
export function SeloConsumoNoLocal() {
  return (
    <p className="flex items-start gap-1.5 rounded-xl px-2.5 py-1.5 text-[12px] leading-snug font-semibold ring-1" style={{ background: "rgba(240,180,60,0.14)", color: "#f0b43c", ["--tw-ring-color" as string]: "rgba(240,180,60,0.45)" }}>
      <Store className="mt-px size-3.5 shrink-0" aria-hidden />
      <span>
        <span className="block font-extrabold tracking-wide">{TEXTO_CONSUMO_NO_LOCAL}</span>
        <span style={{ color: "#e6d3a8" }}>{TEXTO_SEM_ENTREGA}</span>
      </span>
    </p>
  );
}

// ---------- botão do carrinho no topo (sempre à vista, com quantos itens tem)
export function BotaoCarrinho({ carrinho, aoAbrir }: { carrinho: Carrinho; aoAbrir: () => void }) {
  const qtd = totaisPedido(carrinho.itens, 0).qtd;
  return (
    <button
      type="button"
      onClick={aoAbrir}
      aria-label={qtd > 0 ? `Abrir o carrinho: ${qtd} ${qtd === 1 ? "item" : "itens"}` : "Abrir o carrinho (vazio)"}
      className="relative flex size-12 items-center justify-center rounded-full shadow-lg transition-transform active:scale-90"
      style={{ background: C.amarelo, color: C.escuro }}
    >
      <ShoppingCart className="size-6" strokeWidth={2.5} />
      {qtd > 0 && (
        <span className="absolute -top-1 -right-1 flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[12px] font-black tabular-nums ring-2" style={{ background: C.erro, color: "#fff", ["--tw-ring-color" as string]: C.escuro }}>
          {qtd > 99 ? "99+" : qtd}
        </span>
      )}
    </button>
  );
}

// ---------- aviso de loja fechada
export function AvisoForaDoHorario({ info, carrinho, agendamento }: { info: InfoSite; carrinho: Carrinho; agendamento: ConfigAgendamento }) {
  if (!carrinho.avisoHorario) return null;
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="titulo-fora-horario" className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center" style={{ background: "rgba(0,0,0,0.6)", colorScheme: "light" }} onClick={carrinho.fecharAvisoHorario}>
      <div className="w-full max-w-sm rounded-3xl p-6 text-center shadow-2xl" style={{ background: C.papel, color: C.tinta }} onClick={(e) => e.stopPropagation()}>
        <AvisoHorarioTexto info={info} />
        {agendamento.ativo && (
          <button type="button" onClick={carrinho.liberarAgendamento} className="mt-2 flex h-12 w-full items-center justify-center gap-2 rounded-full text-[15px] font-extrabold" style={{ background: C.amarelo, color: C.escuro }}>
            <CalendarClock className="size-5" /> Agendar o pedido (Pix antes)
          </button>
        )}
        <button type="button" onClick={carrinho.fecharAvisoHorario} className="mt-2 h-12 w-full rounded-full text-[15px] font-extrabold" style={{ background: C.escuro, color: C.amarelo }}>
          Entendi
        </button>
      </div>
    </div>
  );
}

function AvisoHorarioTexto({ info }: { info: InfoSite }) {
  const atendente = linkWhatsapp(info.whatsapp, MENSAGEM_ATENDENTE);
  return (
    <>
      <span className="mx-auto flex size-16 items-center justify-center rounded-full" style={{ background: C.escuro, color: C.amarelo }}>
        <Clock className="size-8" strokeWidth={2.5} />
      </span>
      <h2 id="titulo-fora-horario" className="mt-3 text-xl font-black">A loja está fechada agora</h2>
      <p className="mt-2 text-[15px]" style={{ color: C.suave }}>
        Veja os produtos à vontade. Para pedir, volte no horário de atendimento:
        {TEXTO_HORARIO_LOJA.map((t) => (
          <strong key={t} className="mt-1 block" style={{ color: C.tinta }}>{t}</strong>
        ))}
      </p>
      {atendente && (
        <a href={atendente} target="_blank" rel="noopener noreferrer" className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full text-[15px] font-bold" style={{ background: "#1faa59", color: "#fff" }}>
          <IconeWhatsapp className="size-5" /> Falar com atendente
        </a>
      )}
    </>
  );
}

// ---------- barra de baixo com o carrinho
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
        <ShoppingCart className="size-5" style={{ color: C.amarelo }} aria-hidden /> Ver carrinho
      </span>
      {!t.semPreco && <span className="tabular-nums" style={{ color: C.amarelo }}>{moeda(t.subtotal)}</span>}
    </button>
  );
}

// ---------- acompanhar o último pedido mandado pelo app
interface Situacao {
  status: StatusPedidoSite;
  motivo: string | null;
  /** 0114 */
  agendado_para?: string | null;
  pix_valor?: number | null;
  tem_comprovante?: boolean;
  /** 0117: o motoboy marcou entregue (a loja ainda vai receber no caixa) */
  entregue_em?: string | null;
}

function rotuloSituacao(sit: Situacao): string {
  if (sit.entregue_em && sit.status !== "cancelado") return "Entregue. Bom proveito!";
  if (!sit.agendado_para) return ROTULO_STATUS_SITE[sit.status];
  if (sit.status === "novo") return sit.tem_comprovante ? "Comprovante enviado: a loja vai conferir o Pix" : "Agendado: falta pagar o Pix e mandar o comprovante";
  if (sit.status === "aceito") return `Confirmado para ${textoAgendado(sit.agendado_para)}`;
  return ROTULO_STATUS_SITE[sit.status];
}

export function AcompanharPedido({ info, agendamento }: { info: InfoSite; agendamento: ConfigAgendamento }) {
  const [ultimo, setUltimo] = useState(() => ler<UltimoPedido | null>(CHAVE_ULTIMO, null));
  const [sit, setSit] = useState<Situacao | null>(null);
  const [pagar, setPagar] = useState(false);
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
        } else setSit(data as Situacao);
      }, () => undefined);
    void buscar();
    const t = window.setInterval(() => document.visibilityState === "visible" && void buscar(), 20000);
    window.addEventListener("deusede-site-pedido", buscar);
    return () => {
      vivo = false;
      window.clearInterval(t);
      window.removeEventListener("deusede-site-pedido", buscar);
    };
  }, [ultimo]);
  if (!ultimo || !sit) return null;
  const entregue = sit.status === "concluido" || !!sit.entregue_em;
  const fim = entregue || sit.status === "cancelado";
  const zap = linkWhatsapp(info.whatsapp, `Olá! Quero saber do meu pedido nº ${codigoPedido(ultimo.numero)} feito pelo site.`);
  return (
    <section aria-label="Seu pedido" className="rounded-2xl p-3.5 ring-2" style={{ background: "#fff", ["--tw-ring-color" as string]: sit.status === "cancelado" ? C.erro : C.ouro }}>
      <div className="flex items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full" style={{ background: sit.status === "cancelado" ? "#fde7e5" : "#fff4d6", color: sit.status === "cancelado" ? C.erro : C.dourado }}>
          {sit.status === "cancelado" ? <X className="size-5" /> : entregue ? <Check className="size-5" /> : sit.status === "saiu" ? <Bike className="size-5" /> : <ShoppingBag className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold tracking-wider" style={{ color: C.suave }}>Seu pedido nº {codigoPedido(ultimo.numero)}{ultimo.rastreio ? ` · código ${ultimo.rastreio}` : ""}</p>
          <p className="text-[16px] leading-snug font-extrabold" style={{ color: C.tinta }}>{rotuloSituacao(sit)}</p>
          {sit.agendado_para && sit.status !== "aceito" && sit.status !== "cancelado" && (
            <p className="text-[13px] font-semibold" style={{ color: C.dourado }}>Agendado para {textoAgendado(sit.agendado_para)}</p>
          )}
          {sit.motivo && sit.status === "cancelado" && <p className="text-[13px]" style={{ color: C.suave }}>{sit.motivo}</p>}
          {!fim && <p className="mt-0.5 text-[12px]" style={{ color: C.suave }}>Atualiza sozinho.</p>}
        </div>
        {fim && (
          <button type="button" aria-label="Fechar aviso do pedido" onClick={() => (guardar(CHAVE_ULTIMO, null), setUltimo(null))} className="p-1" style={{ color: C.suave }}>
            <X className="size-5" />
          </button>
        )}
      </div>
      {sit.agendado_para && sit.status === "novo" && !sit.tem_comprovante && agendamento.ativo && (
        <button type="button" onClick={() => setPagar(true)} className="mt-2.5 flex h-11 w-full items-center justify-center gap-1.5 rounded-full text-[14px] font-extrabold" style={{ background: C.escuro, color: C.amarelo }}>
          <QrCode className="size-4" /> Pagar o Pix e mandar o comprovante
        </button>
      )}
      {pagar && sit.agendado_para && (
        <div role="dialog" aria-modal="true" aria-label="Pagar o Pix do pedido agendado" className="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center" style={{ background: "rgba(0,0,0,0.6)", colorScheme: "light" }}>
          <div className="max-h-full w-full max-w-sm overflow-y-auto rounded-3xl p-5" style={{ background: C.papel, color: C.tinta }}>
            <div className="mb-2 flex justify-end">
              <button type="button" aria-label="Fechar" onClick={() => setPagar(false)} className="p-1" style={{ color: C.suave }}>
                <X className="size-5" />
              </button>
            </div>
            <PagarPixAgendado
              pedido={{ id: ultimo.id, numero: ultimo.numero, valor: Number(sit.pix_valor ?? ultimo.agendado?.pix_valor ?? 0), txid: ultimo.agendado?.txid ?? `DEUSEDE${ultimo.numero}`, agendado_para: sit.agendado_para }}
              agendamento={agendamento}
              info={info}
              aoFechar={() => setPagar(false)}
            />
          </div>
        </div>
      )}
      {zap && !fim && (
        <a href={zap} target="_blank" rel="noopener noreferrer" className="mt-2.5 flex h-10 items-center justify-center gap-1.5 rounded-full text-[13px] font-bold" style={{ background: "#e8f6ec", color: "#0f6b34" }}>
          <IconeWhatsapp className="size-4" /> Falar sobre o pedido
        </a>
      )}
    </section>
  );
}

/** Copia o link que abre direto o andamento do pedido (0126). */
function CopiarLink({ codigo }: { codigo: string }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/contato/pedido/${codigo}`);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2500);
    } catch {
      /* sem área de transferência: o código está na tela */
    }
  }
  return (
    <button type="button" onClick={() => void copiar()} className="flex h-11 items-center justify-center gap-2 text-[14px] font-bold underline">
      {copiado ? <Check className="size-4" /> : <Copy className="size-4" />} {copiado ? "Link copiado!" : "Copiar o link do pedido"}
    </button>
  );
}

// ---------- tela do pedido (carrinho + entrega + pagamento + enviar)
type Local = { estado: "nada" } | { estado: "buscando" } | { estado: "ok"; lat: number; lng: number; km: number; taxa: number | null } | { estado: "erro"; msg: string };

export function TelaPedido({ info, entrega, carrinho, agendamento, aoFechar }: { info: InfoSite; entrega: ConfigEntregaSite; carrinho: Carrinho; agendamento: ConfigAgendamento; aoFechar: () => void }) {
  const salvo = ler<Partial<DadosCheckout>>(CHAVE_CLIENTE, {});
  const [tipo, setTipo] = useState<"entrega" | "retirada">(entrega.ativo ? "entrega" : "retirada");
  const [nome, setNome] = useState(salvo.nome ?? "");
  const [telefone, setTelefone] = useState(salvo.telefone ?? "");
  const [endereco, setEndereco] = useState(salvo.endereco ?? "");
  const [bairro, setBairro] = useState(salvo.bairro ?? "");
  const [referencia, setReferencia] = useState(salvo.referencia ?? "");
  const [forma, setForma] = useState<FormaPagamentoSite>("pix");
  const [troco, setTroco] = useState("");
  const [observacao, setObservacao] = useState("");
  const [local, setLocal] = useState<Local>({ estado: "nada" });
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [feito, setFeito] = useState<{ rastreio?: string; numero?: number; mensagem: string; entrega: boolean } | null>(null);
  /** sem internet para o app: o pedido pode ir pelo WhatsApp */
  const [reserva, setReserva] = useState<string | null>(null);
  // 0114: agendar (Pix pago antes). Com a loja fechada, só dá para agendar.
  const foraDoHorario = !lojaAberta();
  const horaDeEntrega = entregaAberta();
  const podeAgendar = agendamento.ativo && entrega.pedido_app && !!supabase;
  const [quando, setQuando] = useState<"agora" | "agendar">(foraDoHorario || carrinho.agendar ? "agendar" : "agora");
  const ehAgendado = podeAgendar && (foraDoHorario || quando === "agendar");
  const dias = useMemo(() => (podeAgendar ? diasParaAgendar(agendamento) : []), [podeAgendar, agendamento]);
  const [diaEscolhido, setDia] = useState("");
  const dia = dias.some((d) => d.data === diaEscolhido) ? diaEscolhido : (dias[0]?.data ?? "");
  const horas = useMemo(() => (dia ? horariosDoDia(agendamento, dia) : []), [agendamento, dia]);
  const [horaEscolhida, setHora] = useState("");
  const hora = horas.includes(horaEscolhida) ? horaEscolhida : "";
  const [pix, setPix] = useState<PedidoPix | null>(null);

  // trava a rolagem da página de trás
  useEffect(() => {
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = antes;
    };
  }, []);

  // cerveja 600ml é só consumo no local: com ela no carrinho, o pedido fica na loja
  const soNaLoja = temConsumoNoLocal(carrinho.itens);
  const podeEntregar = entrega.ativo && !soNaLoja && (horaDeEntrega || ehAgendado);
  const ehEntrega = tipo === "entrega" && podeEntregar;
  const localOk = local.estado === "ok" ? local : null;
  const taxa = ehEntrega && localOk ? localOk.taxa : null;
  const foraDaArea = ehEntrega && localOk !== null && localOk.taxa === null;
  const t = totaisPedido(carrinho.itens, ehEntrega ? taxa : 0);
  const formaFinal: FormaPagamentoSite = ehAgendado ? "pix" : forma;
  const dados: DadosCheckout = {
    nome,
    telefone,
    tipo: ehEntrega ? "entrega" : "retirada",
    endereco,
    bairro,
    referencia,
    local: localOk ? { lat: localOk.lat, lng: localOk.lng } : null,
    km: localOk?.km ?? null,
    taxa,
    forma: formaFinal,
    troco,
    observacao,
  };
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

  // pelo app ou pelo WhatsApp, o pedido só sai com os dados completos
  const conferir = () => faltaNoPedido(dados, carrinho.itens.length, foraDaArea);

  function lembrarCliente() {
    guardar(CHAVE_CLIENTE, { nome: nome.trim(), telefone: telefone.trim(), endereco: endereco.trim(), bairro: bairro.trim(), referencia: referencia.trim() });
  }

  // 0114: agendar = guardar o pedido com dia/horário e mostrar o Pix (sem WhatsApp)
  async function agendarPedido() {
    if (!supabase) return;
    if (!dia || !hora) return setErro("Escolha o dia e o horário do pedido.");
    const problema = conferir();
    if (problema) return setErro(problema);
    if (ehEntrega && (!localOk || localOk.taxa === null)) return setErro("Para agendar entrega, toque em “Usar minha localização”: o Pix já vai com a taxa certa.");
    setErro(null);
    setEnviando(true);
    try {
      const { data, error } = await supabase.rpc("deusede_site_agendar_pedido", {
        p: {
          nome: nome.trim(),
          telefone,
          tipo: dados.tipo,
          endereco: enderecoCompleto(dados),
          referencia: referencia.trim(),
          lat: dados.local?.lat ?? null,
          lng: dados.local?.lng ?? null,
          forma_pagamento: "pix",
          observacao: (soNaLoja ? [OBS_CONSUMO_NO_LOCAL, observacao.trim()].filter(Boolean).join(" · ") : observacao.trim()).slice(0, 300),
          itens: carrinho.itens.map((i) => ({ produto_id: i.produto_id, tipo: i.tipo ?? "produto", quantidade: i.quantidade, embalagem: i.embalagem })),
          agendado_para: paraIso(dia, hora),
        },
      });
      if (error) throw new Error(error.message);
      const r = data as { id: string; numero: number; pix_valor: number; txid: string; agendado_para: string; comprovante_caminho: string };
      const ultimo: UltimoPedido = { id: r.id, numero: r.numero, agendado: { pix_valor: Number(r.pix_valor), txid: r.txid, agendado_para: r.agendado_para } };
      guardar(CHAVE_ULTIMO, ultimo);
      window.dispatchEvent(new Event("deusede-site-pedido"));
      lembrarCliente();
      setPix({ id: r.id, numero: r.numero, valor: Number(r.pix_valor), txid: r.txid, agendado_para: r.agendado_para, caminho: r.comprovante_caminho });
      carrinho.limpar();
    } catch (e) {
      const m = (e as Error).message;
      setErro(/fetch|network|load failed/i.test(m) ? "Sem internet agora. Tente de novo." : m);
    } finally {
      setEnviando(false);
    }
  }

  // "Finalizar pedido" (29/12): o pedido vai direto para a loja (cai na aba
  // "Site" do PDV, com som) e o cliente recebe o código. O WhatsApp só entra se
  // a loja desligar o pedido pelo app ou se faltar internet.
  const peloApp = entrega.pedido_app && !!supabase;
  async function fazerPedido() {
    if (!lojaAberta()) return setErro("A loja acabou de fechar. Volte no horário de atendimento.");
    if (ehEntrega && !entregaAberta()) return setErro(`As entregas são ${TEXTO_HORARIO_ENTREGA}. Escolha retirar na loja.`);
    const problema = conferir();
    if (problema) return setErro(problema);
    setErro(null);
    setReserva(null);
    const link = linkWhatsapp(info.whatsapp, mensagemPedidoWhatsapp(carrinho.itens, dados));
    if (!peloApp || !supabase) {
      if (link) window.open(link, "_blank", "noopener");
      lembrarCliente();
      setFeito({ mensagem: link, entrega: ehEntrega });
      carrinho.limpar();
      return;
    }
    setEnviando(true);
    try {
      const { data, error } = await supabase.rpc("deusede_site_fazer_pedido", {
        p: {
          acesso: acessoDoCliente(),
          nome: nome.trim(),
          telefone,
          tipo: dados.tipo,
          endereco: enderecoCompleto(dados),
          referencia: referencia.trim(),
          lat: dados.local?.lat ?? null,
          lng: dados.local?.lng ?? null,
          forma_pagamento: forma,
          troco_para: forma === "dinheiro" && troco.trim() ? Number(troco.replace(/\./g, "").replace(",", ".")) || null : null,
          observacao: (soNaLoja ? [OBS_CONSUMO_NO_LOCAL, observacao.trim()].filter(Boolean).join(" · ") : observacao.trim()).slice(0, 300),
          itens: carrinho.itens.map((i) => ({ produto_id: i.produto_id, tipo: i.tipo ?? "produto", quantidade: i.quantidade, embalagem: i.embalagem })),
        },
      });
      if (error) throw new Error(error.message);
      const r = data as { id: string; numero: number; taxa_entrega: number | null; rastreio: string; com_cadastro: boolean };
      // com cadastro: fica em "Meus pedidos"; sem cadastro: acompanha pelo código
      const rastreio = r.com_cadastro ? undefined : r.rastreio;
      guardar(CHAVE_ULTIMO, { id: r.id, numero: r.numero, rastreio });
      lembrarCliente();
      window.dispatchEvent(new Event("deusede-site-pedido"));
      const taxaFinal = r.taxa_entrega !== null ? Number(r.taxa_entrega) : taxa;
      setFeito({ numero: r.numero, rastreio, mensagem: linkWhatsapp(info.whatsapp, mensagemPedidoWhatsapp(carrinho.itens, { ...dados, taxa: taxaFinal }, r.numero)), entrega: ehEntrega });
      carrinho.limpar();
    } catch (e) {
      const m = (e as Error).message;
      const semInternet = /fetch|network|load failed/i.test(m);
      setErro(semInternet ? "Não deu para confirmar o envio: a internet falhou. Tente de novo ou mande pelo WhatsApp." : m);
      if (semInternet && link) setReserva(link);
    } finally {
      setEnviando(false);
    }
  }

  function acompanhar() {
    aoFechar();
    window.setTimeout(() => window.scrollTo(0, 0), 50);
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="titulo-pedido" className="fixed inset-0 z-40 flex justify-center" style={{ background: "rgba(0,0,0,0.55)" }}>
      <div className="flex h-full w-full max-w-md flex-col" style={{ background: C.papel, color: C.tinta }}>
        <header className="flex items-center gap-3 px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)] pb-3" style={{ background: C.escuro, color: C.creme }}>
          <ShoppingCart className="size-6" style={{ color: C.ouro }} />
          <h2 id="titulo-pedido" className="flex-1 text-xl font-black">{pix ? "Pague no Pix" : feito ? (feito.numero ? "Pedido enviado" : "Quase lá!") : "Meu carrinho"}</h2>
          <button type="button" onClick={aoFechar} aria-label="Fechar" className="flex size-10 items-center justify-center rounded-full" style={{ background: "rgba(255,255,255,0.1)" }}>
            <X className="size-5" />
          </button>
        </header>

        {pix ? (
          <div className="flex-1 overflow-y-auto p-5">
            <PagarPixAgendado pedido={pix} agendamento={agendamento} info={info} aoFechar={aoFechar} />
          </div>
        ) : feito ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 overflow-y-auto p-6 text-center">
            <span className="flex size-20 items-center justify-center rounded-full" style={{ background: "#e8f6ec", color: "#0f6b34" }}>
              <Check className="size-10" strokeWidth={3} />
            </span>
            {feito.numero ? (
              <>
                <p className="text-2xl leading-tight font-black">Seu pedido já foi enviado para a distribuidora!</p>
                <p className="rounded-2xl px-6 py-3 text-[15px] font-semibold ring-2" style={{ background: "#fff", ["--tw-ring-color" as string]: C.ouro }}>
                  {feito.rastreio ? "Seu código para acompanhar" : "Pedido nº"}
                  <strong className={`block font-black ${feito.rastreio ? "font-mono text-3xl tracking-widest select-all" : "text-4xl tabular-nums"}`}>{feito.rastreio ?? codigoPedido(feito.numero)}</strong>
                </p>
                {feito.rastreio && (
                  <>
                    <CopiarLink codigo={feito.rastreio} />
                    <p className="text-[13px]" style={{ color: C.suave }}>
                      Pedido nº {codigoPedido(feito.numero)}. O código vale até o pedido ser entregue.
                    </p>
                  </>
                )}
                <p className="text-[15px]" style={{ color: C.suave }}>
                  {feito.entrega
                    ? "Acompanhe sua entrega! Você paga só quando receber."
                    : "Acompanhe seu pedido! Você paga só na retirada. Leve um documento com foto."}
                </p>
                <button type="button" onClick={acompanhar} className="flex h-14 w-full items-center justify-center gap-2 rounded-full text-[16px] font-extrabold" style={{ background: C.escuro, color: C.amarelo }}>
                  {feito.entrega ? <Bike className="size-5" /> : <ShoppingBag className="size-5" />} {feito.entrega ? "Acompanhar minha entrega" : "Acompanhar meu pedido"}
                </button>
                {feito.mensagem && (
                  <a href={feito.mensagem} target="_blank" rel="noopener noreferrer" className="flex h-11 items-center justify-center gap-2 text-[14px] font-bold underline" style={{ color: "#0f6b34" }}>
                    <IconeWhatsapp className="size-4" /> Mandar uma cópia no WhatsApp (opcional)
                  </a>
                )}
              </>
            ) : (
              <>
                <p className="text-2xl font-black">Pedido pronto</p>
                <p className="text-[15px]" style={{ color: C.suave }}>
                  Agora é só <strong>tocar em enviar no WhatsApp</strong> que abriu. A loja confirma o pedido por lá.
                </p>
                {feito.mensagem && (
                  <a href={feito.mensagem} target="_blank" rel="noopener noreferrer" className="flex h-12 w-full items-center justify-center gap-2 rounded-full text-[15px] font-bold" style={{ background: "#1faa59", color: "#fff" }}>
                    <IconeWhatsapp className="size-5" /> O WhatsApp não abriu? Toque aqui
                  </a>
                )}
                <button type="button" onClick={aoFechar} className="h-12 w-full rounded-full text-[15px] font-extrabold" style={{ background: C.escuro, color: C.amarelo }}>
                  Voltar para o site
                </button>
              </>
            )}
            {/* pesquisa de satisfação (0123): uma vez só por aparelho */}
            <PesquisaNoFim />
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto px-4 pt-4 pb-6">
              {carrinho.itens.length === 0 ? (
                <p className="py-16 text-center text-[15px]" style={{ color: C.suave }}>
                  Seu carrinho está vazio. Toque em “Adicionar” nos produtos, combos ou promoções.
                </p>
              ) : (
                <div className="flex flex-col gap-5">
                  {/* itens */}
                  <Bloco titulo="No carrinho">
                    <ul className="flex flex-col divide-y" style={{ borderColor: C.linha }}>
                      {carrinho.itens.map((i) => (
                        <li key={chaveItem(i)} className="flex items-center gap-3 py-2.5">
                          <span className="min-w-0 flex-1">
                            <span className="block text-[14px] leading-snug font-bold">{i.nome}</span>
                            <span className="block text-[12.5px]" style={{ color: C.suave }}>
                              {rotuloItemSite(i)}
                              {i.preco !== null && ` · ${moeda(i.preco * i.quantidade)}`}
                              {i.consumoNoLocal && <strong className="block" style={{ color: C.dourado }}>{TEXTO_CONSUMO_NO_LOCAL}: sem entrega</strong>}
                            </span>
                          </span>
                          <span className="w-28 shrink-0">
                            <Contador qtd={i.quantidade} rotulo={i.nome} menos={() => carrinho.somar(i, -1)} mais={() => carrinho.somar(i, 1)} noLimite={!carrinho.cabeMais(i)} legenda={!carrinho.cabeMais(i) ? "é o que temos" : undefined} />
                          </span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <button type="button" onClick={aoFechar} className="flex h-10 items-center justify-center gap-1.5 rounded-full text-[13px] font-bold" style={{ background: C.escuro, color: C.amarelo }}>
                        <Plus className="size-4" strokeWidth={3} /> Adicionar mais
                      </button>
                      <button
                        type="button"
                        onClick={() => window.confirm("Tirar tudo do carrinho?") && carrinho.limpar()}
                        className="flex h-10 items-center justify-center gap-1.5 rounded-full text-[13px] font-bold ring-1"
                        style={{ color: C.erro, ["--tw-ring-color" as string]: C.linha }}
                      >
                        <Trash2 className="size-4" /> Esvaziar
                      </button>
                    </div>
                  </Bloco>

                  {/* 0114: agora ou agendar (Pix pago antes) */}
                  {podeAgendar && (
                    <Bloco titulo="Quando?">
                      {!foraDoHorario && (
                        <div className="mb-3 grid grid-cols-2 gap-2">
                          <Opcao ativo={!ehAgendado} onClick={() => setQuando("agora")} icone={<Clock className="size-5" />} texto="Agora" />
                          <Opcao ativo={ehAgendado} onClick={() => setQuando("agendar")} icone={<CalendarClock className="size-5" />} texto="Agendar" />
                        </div>
                      )}
                      {ehAgendado && (
                        <div className="flex flex-col gap-3">
                          {foraDoHorario && <p className="text-[13px]" style={{ color: C.suave }}>Agora a loja está fechada, mas você pode agendar.</p>}
                          {dias.length === 0 ? (
                            <p className="text-[13px] font-semibold" style={{ color: C.erro }}>Não há horário livre para agendar agora. Chame no WhatsApp.</p>
                          ) : (
                            <>
                              <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Dia">
                                {dias.map((d) => (
                                  <button
                                    key={d.data}
                                    type="button"
                                    aria-pressed={dia === d.data}
                                    onClick={() => setDia(d.data)}
                                    className="h-10 shrink-0 rounded-full px-3.5 text-[13px] font-bold ring-2"
                                    style={dia === d.data ? { background: C.escuro, color: C.amarelo, ["--tw-ring-color" as string]: C.escuro } : { background: "#fff", color: C.tinta, ["--tw-ring-color" as string]: C.linha }}
                                  >
                                    {d.rotulo}
                                  </button>
                                ))}
                              </div>
                              <div className="grid grid-cols-4 gap-2" role="group" aria-label="Horário">
                                {horas.map((h) => (
                                  <button
                                    key={h}
                                    type="button"
                                    aria-pressed={hora === h}
                                    onClick={() => setHora(h)}
                                    className="h-10 rounded-xl text-[14px] font-bold tabular-nums ring-2"
                                    style={hora === h ? { background: C.escuro, color: C.amarelo, ["--tw-ring-color" as string]: C.escuro } : { background: "#fff", color: C.tinta, ["--tw-ring-color" as string]: C.linha }}
                                  >
                                    {h}
                                  </button>
                                ))}
                              </div>
                            </>
                          )}
                          <p className="rounded-xl px-3 py-2.5 text-[13px] leading-snug font-semibold" style={{ background: "#fff4d6", color: C.dourado }}>
                            Pedido agendado é pago antes, no Pix. Depois de agendar, aparece o QR Code: você paga e manda o comprovante. A loja confirma quando conferir o Pix.
                          </p>
                        </div>
                      )}
                    </Bloco>
                  )}

                  {/* entrega ou retirada */}
                  <Bloco titulo="Como você quer receber?">
                    <div className="grid grid-cols-2 gap-2">
                      <Opcao ativo={ehEntrega} desligado={!podeEntregar} onClick={() => setTipo("entrega")} icone={<Bike className="size-5" />} texto="Entrega" />
                      <Opcao ativo={!ehEntrega} onClick={() => setTipo("retirada")} icone={<Store className="size-5" />} texto={soNaLoja ? "Na loja" : "Retirar na loja"} />
                    </div>
                    {soNaLoja && entrega.ativo && (
                      <p role="status" className="mt-2 rounded-xl px-3 py-2.5 text-[13.5px] leading-snug font-semibold" style={{ background: "#fff4d6", color: C.dourado }}>
                        {AVISO_CARRINHO_CONSUMO_NO_LOCAL}
                      </p>
                    )}
                    {entrega.ativo && !soNaLoja && !podeEntregar && <p className="mt-2 text-[13px] font-semibold" style={{ color: C.dourado }}>As entregas são {TEXTO_HORARIO_ENTREGA}. Agora dá para retirar na loja.</p>}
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
                        <CampoTexto rotulo="Rua e número *" valor={endereco} mudar={setEndereco} autoComplete="address-line1" max={140} />
                        <CampoTexto rotulo="Bairro *" valor={bairro} mudar={setBairro} max={60} />
                        <CampoTexto rotulo="Ponto de referência *" valor={referencia} mudar={setReferencia} max={200} />
                      </div>
                    )}
                  </Bloco>

                  {/* pagamento */}
                  <Bloco titulo="Pagamento">
                    {!ehAgendado && (
                      <p className="mb-3 rounded-xl px-3 py-2.5 text-[13.5px] leading-snug font-semibold" style={{ background: "#e8f6ec", color: "#0f6b34" }}>
                        Você não paga nada agora. O pagamento é só {ehEntrega ? "na entrega" : "na retirada"}: escolha como prefere pagar.
                      </p>
                    )}
                    {ehAgendado ? (
                      <p className="flex items-center gap-2 text-[14px] font-semibold">
                        <QrCode className="size-5" style={{ color: C.verde }} /> Pix, pago antes (QR Code na próxima tela)
                      </p>
                    ) : (
                    <div className="grid grid-cols-3 gap-2">
                      <Opcao ativo={forma === "pix"} onClick={() => setForma("pix")} icone={<QrCode className="size-5" />} texto="Pix" />
                      <Opcao ativo={forma === "dinheiro"} onClick={() => setForma("dinheiro")} icone={<Banknote className="size-5" />} texto="Dinheiro" />
                      <Opcao ativo={forma === "cartao"} onClick={() => setForma("cartao")} icone={<CreditCard className="size-5" />} texto="Cartão" />
                    </div>
                    )}
                    {!ehAgendado && forma === "dinheiro" && (
                      <div className="mt-3">
                        <CampoTexto rotulo="Troco para quanto? (opcional)" valor={troco} mudar={(v) => setTroco(v.replace(/[^\d,]/g, ""))} inputMode="decimal" max={10} />
                      </div>
                    )}
                    {!ehAgendado && forma === "cartao" && <p className="mt-2 text-[12.5px]" style={{ color: C.suave }}>A maquininha vai {ehEntrega ? "com o entregador" : "no balcão"}.</p>}
                  </Bloco>

                  {/* quem */}
                  <Bloco titulo="Seus dados">
                    <div className="flex flex-col gap-3">
                      <CampoTexto rotulo="Seu nome *" valor={nome} mudar={setNome} autoComplete="name" max={80} />
                      <CampoTexto rotulo="Seu WhatsApp com DDD *" valor={telefone} mudar={setTelefone} autoComplete="tel" inputMode="tel" max={20} />
                      <CampoTexto rotulo="Observação (opcional)" valor={observacao} mudar={setObservacao} max={300} />
                    </div>
                  </Bloco>

                  {/* resumo */}
                  <Bloco titulo="Resumo">
                    <dl className="flex flex-col gap-1.5 text-[14px]">
                      <Linha rotulo="Produtos" valor={t.semPreco ? "a confirmar" : moeda(t.subtotal)} />
                      {ehEntrega && <Linha rotulo="Entrega" valor={taxa === null ? (foraDaArea ? "fora da área" : "a combinar") : taxa > 0 ? moeda(taxa) : "grátis"} />}
                      <Linha rotulo="Pagamento" valor={ehAgendado ? "Pix antes" : ROTULO_PAGAMENTO_SITE[forma]} />
                      {ehAgendado && dia && hora && <Linha rotulo="Agendado" valor={textoAgendado(paraIso(dia, hora))} />}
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
                {reserva && (
                  <a href={reserva} target="_blank" rel="noopener noreferrer" className="flex h-12 items-center justify-center gap-2 rounded-full text-[15px] font-bold ring-2" style={{ color: "#0f6b34", ["--tw-ring-color" as string]: "#1faa59" }}>
                    <IconeWhatsapp className="size-5" /> Mandar pelo WhatsApp
                  </a>
                )}
                {ehAgendado ? (
                  <button
                    type="button"
                    onClick={() => void agendarPedido()}
                    disabled={enviando || dias.length === 0}
                    className="flex h-14 items-center justify-center gap-2 rounded-full text-[16px] font-extrabold disabled:opacity-70"
                    style={{ background: C.escuro, color: C.amarelo }}
                  >
                    {enviando ? <LoaderCircle className="size-5 animate-spin" /> : <CalendarClock className="size-6" />}
                    {enviando ? "Agendando…" : "Agendar e pagar no Pix"}
                  </button>
                ) : foraDoHorario ? (
                  <div className="text-center">
                    <AvisoHorarioTexto info={info} />
                  </div>
                ) : (
                <button
                  type="button"
                  onClick={() => void fazerPedido()}
                  disabled={enviando}
                  className="flex h-14 items-center justify-center gap-2 rounded-full text-[16px] font-extrabold disabled:opacity-70"
                  style={{ background: "#1faa59", color: "#fff" }}
                >
                  {enviando ? <LoaderCircle className="size-5 animate-spin" /> : peloApp ? <Check className="size-6" strokeWidth={3} /> : <IconeWhatsapp className="size-6" />}
                  {enviando ? "Enviando o pedido…" : peloApp ? "Finalizar pedido" : "Fazer pedido no WhatsApp"}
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
      <h3 className="mb-2.5 text-[13px] font-extrabold tracking-wide" style={{ color: C.dourado }}>{titulo}</h3>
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
