import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, BellRing, Bike, Check, LoaderCircle, MapPin, Package, Phone, RefreshCw, Undo2 } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { moeda } from "@/modules/deu-sede/domain/formatos";
import { kmTexto, linkLocalizacao, ROTULO_PAGAMENTO_SITE, type FormaPagamentoSite } from "@/modules/deu-sede/domain/entrega";
import { linkWhatsapp } from "@/modules/deu-sede/domain/site";
import { C, HEROI } from "@/pages/contato/cores";
import { IconeWhatsapp } from "@/pages/contato/estilo";
import { ehIphoneSemInstalar, estadoAvisos, ligarAvisos, type EstadoAvisos } from "@/pages/entregador/avisos";

// TELA DO MOTOBOY (0092): /entregador?c=<link pessoal>. As entregas que a
// loja confirmou aparecem para todos os motoboys ativos; o primeiro que
// tocar em "Pegar entrega" leva. Confere sozinha a cada 15 s e toca um
// aviso quando chega entrega nova.

const CHAVE = "deusede.motoboy.acesso";

interface Disponivel {
  id: string;
  numero: number;
  criado_em: string;
  endereco: string;
  referencia: string;
  distancia_km: number | null;
  taxa_entrega: number | null;
  qtd_itens: number;
}
interface Minha {
  id: string;
  numero: number;
  nome: string;
  telefone: string;
  endereco: string;
  referencia: string;
  lat: number | null;
  lng: number | null;
  distancia_km: number | null;
  taxa_entrega: number | null;
  subtotal: number;
  forma_pagamento: FormaPagamentoSite;
  troco_para: number | null;
  observacao: string;
  itens: { nome: string; quantidade: number; embalagem: string | null }[];
  entregue_em: string | null;
}
interface Painel {
  nome: string;
  disponiveis: Disponivel[];
  minhas: Minha[];
  hoje: { entregas: number; fretes: number };
}

function lerAcesso(): string | null {
  const daUrl = new URLSearchParams(window.location.search).get("c");
  try {
    if (daUrl) localStorage.setItem(CHAVE, daUrl);
    return daUrl ?? localStorage.getItem(CHAVE);
  } catch {
    return daUrl;
  }
}

function bip() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [0, 0.25, 0.5].forEach((t) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 988;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.2);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.22);
    });
    setTimeout(() => void ctx.close(), 1200);
  } catch {
    /* sem som */
  }
}

const num = (v: unknown) => Number(v ?? 0);

export function EntregadorPage() {
  const [acesso] = useState(lerAcesso);
  const [painel, setPainel] = useState<Painel | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const qtdAntes = useRef<number | null>(null);

  useEffect(() => {
    document.title = "Entregas · DEU SEDE!";
    document.documentElement.classList.remove("dark");
    // instalar na tela inicial abre direto nas entregas
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    const antes = link?.getAttribute("href");
    link?.setAttribute("href", "/manifest-entregador.webmanifest");
    return () => {
      if (link && antes) link.setAttribute("href", antes);
    };
  }, []);

  const carregar = useCallback(async () => {
    if (!acesso || !supabase) return;
    const { data, error } = await supabase.rpc("deusede_motoboy_painel", { p_acesso: acesso });
    if (error) {
      setErro(/fetch|network|load failed/i.test(error.message) ? "Sem internet. Tentando de novo…" : error.message);
      return;
    }
    setErro(null);
    const p = data as Painel;
    if (qtdAntes.current !== null && p.disponiveis.length > qtdAntes.current) bip();
    qtdAntes.current = p.disponiveis.length;
    setPainel(p);
  }, [acesso]);

  useEffect(() => {
    const t0 = window.setTimeout(() => void carregar(), 0);
    const t = window.setInterval(() => document.visibilityState === "visible" && void carregar(), 15000);
    window.addEventListener("focus", carregar);
    return () => {
      window.clearTimeout(t0);
      window.clearInterval(t);
      window.removeEventListener("focus", carregar);
    };
  }, [carregar]);

  async function acao(id: string, fn: "pegar" | "entregue" | "devolver") {
    if (!supabase || !acesso) return;
    if (fn === "devolver" && !window.confirm("Devolver essa entrega? Ela volta para os outros motoboys.")) return;
    setOcupado(id);
    setAviso(null);
    const { error } =
      fn === "pegar"
        ? await supabase.rpc("deusede_motoboy_pegar", { p_acesso: acesso, p_pedido: id })
        : await supabase.rpc("deusede_motoboy_marcar", { p_acesso: acesso, p_pedido: id, p_acao: fn });
    setOcupado(null);
    if (error) setAviso(error.message);
    else setAviso(fn === "pegar" ? "Entrega sua! Os dados do cliente estão em “Minhas entregas”." : fn === "entregue" ? "Entregue! Leve o dinheiro para a loja." : "Entrega devolvida.");
    await carregar();
  }

  if (!acesso) {
    return (
      <Tela>
        <p className="text-lg font-bold">Abra pelo link que a loja mandou no seu WhatsApp.</p>
        <a href="/contato/motoboy" className="mt-2 underline" style={{ color: C.amarelo }}>
          Ainda não é motoboy da DEU SEDE!? Cadastre-se
        </a>
      </Tela>
    );
  }
  if (!painel) return <Tela>{erro ? <p className="font-semibold">{erro}</p> : <p>Carregando…</p>}</Tela>;

  return (
    <div className="min-h-dvh" style={{ background: "#0b120d" }}>
      <div className="mx-auto min-h-dvh w-full max-w-md" style={{ background: C.papel, color: C.tinta }}>
        <header className="flex items-center gap-3 px-4 pt-[calc(env(safe-area-inset-top)+0.9rem)] pb-4" style={{ background: HEROI, color: C.creme }}>
          <img src="/logo-deu-sede.webp" alt="DEU SEDE!" className="h-10 w-auto" />
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold tracking-wider uppercase" style={{ color: C.ouro }}>Motoboy</p>
            <h1 className="truncate text-lg leading-tight font-black">{painel.nome}</h1>
          </div>
          <button type="button" onClick={() => void carregar()} aria-label="Atualizar" className="flex size-10 items-center justify-center rounded-full" style={{ background: "rgba(255,255,255,0.1)" }}>
            <RefreshCw className="size-5" />
          </button>
        </header>

        <main className="flex flex-col gap-5 p-4 pb-12">
          <p className="rounded-2xl px-4 py-3 text-[14px] font-semibold ring-1" style={{ background: "#fff", ["--tw-ring-color" as string]: C.linha }}>
            Hoje: <strong>{painel.hoje.entregas}</strong> {painel.hoje.entregas === 1 ? "entrega" : "entregas"} · fretes <strong>{moeda(num(painel.hoje.fretes))}</strong>
          </p>
          <Avisos acesso={acesso} />
          {erro && <p className="text-[13px] font-semibold" style={{ color: C.erro }}>{erro}</p>}
          {aviso && (
            <p role="status" className="rounded-xl px-3 py-2.5 text-[14px] font-semibold" style={{ background: "#fff4d6", color: C.dourado }}>
              {aviso}
            </p>
          )}

          {/* ---------- minhas entregas ---------- */}
          {painel.minhas.length > 0 && (
            <section className="flex flex-col gap-3" aria-labelledby="minhas">
              <h2 id="minhas" className="text-xl font-black">Minhas entregas</h2>
              {painel.minhas.map((p) => {
                const total = num(p.subtotal) + num(p.taxa_entrega);
                const zap = linkWhatsapp(p.telefone, `Olá, ${p.nome.split(" ")[0]}! Sou o motoboy da DEU SEDE!, estou com o seu pedido nº ${p.numero}.`);
                return (
                  <article key={p.id} className="flex flex-col gap-3 rounded-2xl p-4 ring-2" style={{ background: "#fff", ["--tw-ring-color" as string]: p.entregue_em ? "#9fd3ae" : C.ouro }}>
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-lg font-black">
                        Nº {p.numero} · {p.nome}
                      </p>
                      {p.entregue_em && (
                        <span className="rounded-full px-2.5 py-1 text-[12px] font-bold" style={{ background: "#e8f6ec", color: "#0f6b34" }}>
                          Entregue
                        </span>
                      )}
                    </div>
                    <p className="text-[15px] leading-snug">
                      <strong>{p.endereco}</strong>
                      {p.referencia && <span className="block text-[14px]" style={{ color: C.suave }}>Ref.: {p.referencia}</span>}
                    </p>
                    <ul className="rounded-xl p-3 text-[14px]" style={{ background: C.papel }}>
                      {p.itens.map((i, n) => (
                        <li key={n}>
                          <strong>{i.quantidade}x</strong> {i.nome}
                          {i.embalagem && ` (${i.embalagem})`}
                        </li>
                      ))}
                    </ul>
                    <div className="rounded-xl px-3 py-2.5" style={{ background: C.escuro, color: C.creme }}>
                      <p className="text-[12px] font-bold tracking-wider uppercase" style={{ color: C.ouro }}>Cobrar do cliente</p>
                      <p className="text-2xl font-black tabular-nums">{moeda(total)}</p>
                      <p className="text-[13px]">
                        {ROTULO_PAGAMENTO_SITE[p.forma_pagamento]}
                        {p.forma_pagamento === "dinheiro" && p.troco_para !== null && ` · levar troco para ${moeda(num(p.troco_para))}`}
                        {p.taxa_entrega === null && " · taxa de entrega a combinar"}
                      </p>
                    </div>
                    {p.observacao && <p className="text-[14px]">📝 {p.observacao}</p>}
                    <div className="grid grid-cols-3 gap-2">
                      {p.lat !== null && p.lng !== null ? (
                        <Botao href={linkLocalizacao(num(p.lat), num(p.lng))} icone={<MapPin className="size-5" />} texto="Mapa" />
                      ) : (
                        <Botao href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.endereco}, Uruará - PA`)}`} icone={<MapPin className="size-5" />} texto="Mapa" />
                      )}
                      <Botao href={`tel:${p.telefone}`} icone={<Phone className="size-5" />} texto="Ligar" />
                      {zap && <Botao href={zap} icone={<IconeWhatsapp className="size-5" />} texto="WhatsApp" />}
                    </div>
                    {!p.entregue_em && (
                      <div className="flex flex-col gap-2">
                        <button
                          type="button"
                          disabled={ocupado === p.id}
                          onClick={() => void acao(p.id, "entregue")}
                          className="flex h-14 items-center justify-center gap-2 rounded-full text-[16px] font-extrabold disabled:opacity-60"
                          style={{ background: "#1faa59", color: "#fff" }}
                        >
                          {ocupado === p.id ? <LoaderCircle className="size-5 animate-spin" /> : <Check className="size-5" strokeWidth={3} />} Entregue
                        </button>
                        <button type="button" disabled={ocupado === p.id} onClick={() => void acao(p.id, "devolver")} className="flex h-10 items-center justify-center gap-1.5 text-[13px] font-bold underline" style={{ color: C.suave }}>
                          <Undo2 className="size-4" /> Não vou conseguir levar (devolver)
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </section>
          )}

          {/* ---------- disponíveis ---------- */}
          <section className="flex flex-col gap-3" aria-labelledby="disponiveis">
            <h2 id="disponiveis" className="flex items-center gap-2 text-xl font-black">
              <Bike className="size-6" style={{ color: C.dourado }} /> Entregas para pegar
            </h2>
            {painel.disponiveis.length === 0 ? (
              <p className="rounded-2xl px-4 py-6 text-center text-[14px]" style={{ background: "#fff", color: C.suave }}>
                Nenhuma entrega agora. Deixe esta tela aberta: ela atualiza sozinha e toca um aviso quando chegar.
              </p>
            ) : (
              painel.disponiveis.map((p) => (
                <article key={p.id} className="flex flex-col gap-2.5 rounded-2xl p-4 ring-1" style={{ background: "#fff", ["--tw-ring-color" as string]: C.linha }}>
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-lg font-black">Pedido nº {p.numero}</p>
                    <p className="text-lg font-black tabular-nums" style={{ color: C.verde }}>
                      {p.taxa_entrega !== null ? moeda(num(p.taxa_entrega)) : "a combinar"}
                    </p>
                  </div>
                  <p className="text-[15px] leading-snug">
                    <MapPin className="mr-1 inline size-4 align-[-2px]" style={{ color: C.dourado }} />
                    {p.endereco}
                    {p.distancia_km !== null && <span style={{ color: C.suave }}> · {kmTexto(num(p.distancia_km))}</span>}
                  </p>
                  <p className="text-[13px]" style={{ color: C.suave }}>
                    <Package className="mr-1 inline size-4 align-[-3px]" />
                    {p.qtd_itens} {num(p.qtd_itens) === 1 ? "item" : "itens"}
                  </p>
                  <button
                    type="button"
                    disabled={ocupado === p.id}
                    onClick={() => void acao(p.id, "pegar")}
                    className="flex h-13 items-center justify-center gap-2 rounded-full py-3 text-[16px] font-extrabold disabled:opacity-60"
                    style={{ background: `linear-gradient(135deg, ${C.amarelo}, ${C.ouro})`, color: C.escuro }}
                  >
                    {ocupado === p.id ? <LoaderCircle className="size-5 animate-spin" /> : <Bike className="size-5" />} Pegar entrega
                  </button>
                </article>
              ))
            )}
          </section>
        </main>
      </div>
    </div>
  );
}

// Liga o aviso na barra de notificação (chega mesmo com a tela fechada)
function Avisos({ acesso }: { acesso: string }) {
  const [estado, setEstado] = useState<EstadoAvisos | "carregando">("carregando");
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    estadoAvisos().then(setEstado, () => setEstado("desligado"));
  }, []);
  if (estado === "carregando") return null;
  if (estado === "ligado")
    return (
      <p className="flex items-center gap-2 rounded-2xl px-4 py-3 text-[14px] font-semibold" style={{ background: "#e8f6ec", color: "#0f6b34" }}>
        <BellRing className="size-5" /> Avisos ligados: entrega nova aparece na barra do celular.
      </p>
    );
  const iphone = ehIphoneSemInstalar();
  return (
    <div className="flex flex-col gap-2 rounded-2xl p-4 ring-2" style={{ background: "#fff", ["--tw-ring-color" as string]: C.ouro }}>
      <p className="flex items-center gap-2 text-[15px] font-extrabold">
        <Bell className="size-5" style={{ color: C.dourado }} /> Receba aviso de entrega nova
      </p>
      {iphone || estado === "sem_suporte" ? (
        <p className="text-[13.5px]" style={{ color: C.suave }}>
          No iPhone: toque em <strong>Compartilhar</strong> e depois em <strong>Adicionar à Tela de Início</strong>. Abra pelo ícone novo e ligue os avisos aqui.
        </p>
      ) : estado === "bloqueado" ? (
        <p className="text-[13.5px]" style={{ color: C.erro }}>
          Os avisos estão bloqueados. Toque no cadeado ao lado do endereço do site → Permissões → Notificações → Permitir.
        </p>
      ) : (
        <>
          <button
            type="button"
            onClick={() =>
              ligarAvisos(acesso).then(
                (e) => {
                  setErro(null);
                  setEstado(e);
                },
                (e) => setErro((e as Error).message),
              )
            }
            className="flex h-12 items-center justify-center gap-2 rounded-full text-[15px] font-extrabold"
            style={{ background: C.escuro, color: C.amarelo }}
          >
            <BellRing className="size-5" /> Ligar avisos
          </button>
          <p className="text-[12.5px]" style={{ color: C.suave }}>
            Dica: no Chrome, toque nos 3 pontinhos → <strong>Adicionar à tela inicial</strong>. Fica um ícone “Entregas” no celular.
          </p>
        </>
      )}
      {erro && <p className="text-[13px] font-semibold" style={{ color: C.erro }}>{erro}</p>}
    </div>
  );
}

function Botao({ href, icone, texto }: { href: string; icone: React.ReactNode; texto: string }) {
  return (
    <a href={href} target={href.startsWith("http") ? "_blank" : undefined} rel="noopener noreferrer" className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl text-[12px] font-bold ring-1" style={{ background: "#fff", color: C.verde, ["--tw-ring-color" as string]: C.linha }}>
      {icone}
      {texto}
    </a>
  );
}

function Tela({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center" style={{ background: HEROI, color: C.creme }}>
      <img src="/logo-deu-sede.webp" alt="DEU SEDE!" className="h-24 w-auto" />
      {children}
    </div>
  );
}
