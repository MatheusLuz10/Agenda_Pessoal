import { useCallback, useEffect, useState } from "react";
import { Bike, Check, Clock, Loader2, LogOut, MapPin, MessageCircle, Navigation, Phone, Store } from "lucide-react";
import { IconeChama } from "@/modules/braseiro/ilustracoes";
import { FORMATOS } from "@/modules/braseiro/cardapio";
import {
  chamarPublico,
  distanciaKm,
  linkMapa,
  linkRota,
  linkWhats,
  moeda,
  ROTULO_FORMA,
  soDigitos,
  type Corrida,
  type FormaEntrega,
  type Local,
  type PainelMotoboy,
} from "@/modules/braseiro/entregas";
import "@/modules/braseiro/braseiro.css";

// ENTREGADOR (/entregador): página dos motoboys (sem login do app; WhatsApp
// + PIN de 4 números). Lista as corridas abertas; ao aceitar, a tela fica
// PRESA na corrida até ele finalizar a entrega. Migração 0074.

const CHAVE_TOKEN = "braseiro.motoboy.token";
const lerToken = () => {
  try {
    return localStorage.getItem(CHAVE_TOKEN);
  } catch {
    return null;
  }
};
const gravarToken = (t: string | null) => {
  try {
    if (t) localStorage.setItem(CHAVE_TOKEN, t);
    else localStorage.removeItem(CHAVE_TOKEN);
  } catch {
    /* só não lembra */
  }
};

const campo =
  "h-12 w-full rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-preto)] px-3 text-base text-white placeholder:text-[var(--brs-suave)] focus:border-[var(--brs-brasa)] focus:outline-none";
const botao = "flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 text-base font-bold disabled:opacity-50";

export function EntregadorPage() {
  const [token, setToken] = useState<string | null>(lerToken);
  useEffect(() => {
    const antes = document.title;
    document.title = "Entregas — BRASEIRO";
    return () => {
      document.title = antes;
    };
  }, []);
  const sair = () => {
    gravarToken(null);
    setToken(null);
  };
  return (
    <div className="braseiro min-h-dvh bg-[var(--brs-preto)] px-4 pt-4 pb-10 text-white">
      <div className="mx-auto max-w-xl">
        {token ? (
          <Painel token={token} aoSair={sair} />
        ) : (
          <Entrar
            aoEntrar={(t) => {
              gravarToken(t);
              setToken(t);
            }}
          />
        )}
      </div>
    </div>
  );
}

function Marca({ sub }: { sub: string }) {
  return (
    <div className="flex items-center gap-2">
      <IconeChama className="h-9 w-7" />
      <div>
        <p className="text-2xl leading-none font-black tracking-[0.2em] text-[var(--brs-vermelho)]">BRASEIRO</p>
        <p className="text-xs text-[var(--brs-suave)]">{sub}</p>
      </div>
    </div>
  );
}

function Entrar({ aoEntrar }: { aoEntrar: (token: string) => void }) {
  const [modo, setModo] = useState<"entrar" | "cadastrar">("entrar");
  const [nome, setNome] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [placa, setPlaca] = useState("");
  const [pin, setPin] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar() {
    setErro(null);
    if (soDigitos(whatsapp).length < 10) return setErro("Informe o WhatsApp com DDD.");
    if (!/^\d{4}$/.test(pin)) return setErro("O PIN tem 4 números.");
    if (modo === "cadastrar" && nome.trim().length < 2) return setErro("Escreva o seu nome.");
    setEnviando(true);
    try {
      const r =
        modo === "cadastrar"
          ? await chamarPublico<{ token: string }>("braseiro_motoboy_cadastrar", { nome: nome.trim(), whatsapp, placa: placa.trim(), pin })
          : await chamarPublico<{ token?: string; erro?: string }>("braseiro_motoboy_entrar", { whatsapp, pin });
      if ("erro" in r && r.erro) throw new Error(r.erro);
      if (r.token) aoEntrar(r.token);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="grid gap-5">
      <Marca sub="Entregadores" />
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--brs-carvao)] p-1" role="tablist">
        {(
          [
            ["entrar", "Entrar"],
            ["cadastrar", "Quero me cadastrar"],
          ] as const
        ).map(([v, r]) => (
          <button key={v} type="button" role="tab" aria-selected={modo === v} onClick={() => setModo(v)} className={`h-11 rounded-lg text-sm font-semibold ${modo === v ? "bg-[var(--brs-vermelho)]" : "text-[var(--brs-suave)]"}`}>
            {r}
          </button>
        ))}
      </div>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void enviar();
        }}
      >
        {modo === "cadastrar" && (
          <label className="text-xs text-[var(--brs-suave)]">
            Nome
            <input className={`${campo} mt-1`} value={nome} maxLength={80} onChange={(e) => setNome(e.target.value)} autoComplete="name" />
          </label>
        )}
        <label className="text-xs text-[var(--brs-suave)]">
          WhatsApp (com DDD)
          <input className={`${campo} mt-1`} value={whatsapp} inputMode="tel" maxLength={20} onChange={(e) => setWhatsapp(e.target.value)} placeholder="(93) 99999-9999" autoComplete="tel" />
        </label>
        {modo === "cadastrar" && (
          <label className="text-xs text-[var(--brs-suave)]">
            Placa da moto
            <input className={`${campo} mt-1 uppercase`} value={placa} maxLength={10} onChange={(e) => setPlaca(e.target.value)} placeholder="ABC1D23" />
          </label>
        )}
        <label className="text-xs text-[var(--brs-suave)]">
          {modo === "cadastrar" ? "Crie um PIN de 4 números" : "PIN (4 números)"}
          <input
            className={`${campo} mt-1 tracking-[0.5em]`}
            value={pin}
            inputMode="numeric"
            type="password"
            maxLength={4}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
            autoComplete={modo === "cadastrar" ? "new-password" : "current-password"}
          />
        </label>
        {erro && (
          <p role="alert" className="rounded-xl border border-[var(--brs-vermelho)]/60 bg-[var(--brs-vermelho)]/10 p-3 text-sm">
            {erro}
          </p>
        )}
        <button className={`${botao} bg-[var(--brs-vermelho)]`} disabled={enviando}>
          {enviando && <Loader2 className="size-5 animate-spin" />} {modo === "cadastrar" ? "Cadastrar" : "Entrar"}
        </button>
        {modo === "cadastrar" && <p className="text-center text-xs text-[var(--brs-suave)]">Depois do cadastro, o Braseiro aprova e as corridas aparecem aqui.</p>}
      </form>
    </div>
  );
}

function Painel({ token, aoSair }: { token: string; aoSair: () => void }) {
  const [d, setD] = useState<PainelMotoboy | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const carregar = useCallback(() => {
    chamarPublico<PainelMotoboy>("braseiro_motoboy_entregas", { token }).then(
      (x) => {
        setD(x);
        setErro(null);
      },
      (e: Error) => {
        // token velho (bloqueado ou entrou em outro aparelho): volta para o "Entrar"
        if (/Entre de novo/.test(e.message)) aoSair();
        else setErro(e.message);
      },
    );
  }, [token, aoSair]);
  useEffect(() => {
    carregar();
    const t = setInterval(carregar, 10000);
    return () => clearInterval(t);
  }, [carregar]);

  async function acao(fn: string, payload: object, sucesso: string) {
    setOcupado(true);
    setErro(null);
    setAviso(null);
    try {
      await chamarPublico(fn, { token, ...payload });
      setAviso(sucesso);
      carregar();
      return true;
    } catch (e) {
      setErro((e as Error).message);
      carregar();
      return false;
    } finally {
      setOcupado(false);
    }
  }

  if (!d) return <p className="mt-10 text-center text-sm text-[var(--brs-suave)]">{erro ?? "Carregando…"}</p>;

  // CORRIDA EM ANDAMENTO: a tela fica presa aqui até finalizar
  if (d.minha)
    return (
      <EmCorrida
        c={d.minha}
        retirada={d.retirada}
        ocupado={ocupado}
        erro={erro}
        aoFinalizar={(forma) => acao("braseiro_motoboy_finalizar", { pedido_id: d.minha!.id, recebido_forma: forma }, "Entrega finalizada! As novas corridas já aparecem.")}
      />
    );

  return (
    <div className="grid gap-4">
      <div className="flex items-start justify-between gap-2">
        <Marca sub={`${d.eu.nome}${d.eu.placa ? ` · ${d.eu.placa}` : ""}`} />
        <button type="button" onClick={aoSair} className="flex items-center gap-1 rounded-lg px-2 py-2 text-xs text-[var(--brs-suave)]" aria-label="Sair">
          <LogOut className="size-4" /> Sair
        </button>
      </div>
      {d.eu.status === "pendente" && (
        <div className="rounded-2xl border border-[var(--brs-brasa)]/60 bg-[var(--brs-carvao)] p-4">
          <p className="font-bold text-[var(--brs-chama)]">Cadastro esperando aprovação</p>
          <p className="mt-1 text-sm text-[var(--brs-suave)]">Assim que o Braseiro aprovar, as corridas aparecem aqui. Esta tela atualiza sozinha.</p>
        </div>
      )}
      {d.eu.status === "aprovado" && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-3">
              <p className="text-xs text-[var(--brs-suave)]">Entregas hoje</p>
              <p className="text-xl font-black">{d.feitas_hoje}</p>
            </div>
            <div className="rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-3">
              <p className="text-xs text-[var(--brs-suave)]">Ganho hoje</p>
              <p className="text-xl font-black text-[var(--brs-chama)]">{moeda(d.ganho_hoje)}</p>
            </div>
          </div>
          {aviso && (
            <p role="status" className="rounded-xl border border-[var(--brs-brasa)]/50 bg-[var(--brs-brasa)]/10 p-3 text-sm text-[var(--brs-chama)]">
              {aviso}
            </p>
          )}
          {erro && (
            <p role="alert" className="rounded-xl border border-[var(--brs-vermelho)]/60 bg-[var(--brs-vermelho)]/10 p-3 text-sm">
              {erro}
            </p>
          )}
          <h2 className="text-lg font-black">Corridas abertas ({d.abertas.length})</h2>
          {!d.abertas.length ? (
            <p className="rounded-2xl border border-[var(--brs-linha)] p-5 text-center text-sm text-[var(--brs-suave)]">Nenhuma corrida agora. A lista atualiza sozinha.</p>
          ) : (
            <ul className="grid gap-3">
              {d.abertas.map((c) => (
                <CorridaAberta
                  key={c.id}
                  c={c}
                  retirada={d.retirada}
                  ocupado={ocupado}
                  aoAceitar={() => acao("braseiro_motoboy_aceitar", { pedido_id: c.id }, `Corrida nº ${c.numero} é sua!`)}
                  aoPropor={(valor, horario) => acao("braseiro_motoboy_propor", { pedido_id: c.id, valor, horario }, "Proposta enviada. O Braseiro vai responder.")}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function Pagamento({ c }: { c: Corrida }) {
  if (c.pagamento === "antecipado") return <span className="text-[var(--brs-chama)]">Já pago (PIX)</span>;
  return (
    <span>
      Cobrar <strong className="text-[var(--brs-chama)]">{moeda(c.cobrar)}</strong> no {ROTULO_FORMA[c.forma]}
      {c.troco_para ? ` · troco para ${moeda(c.troco_para)}` : ""}
    </span>
  );
}

function CorridaAberta({ c, retirada, ocupado, aoAceitar, aoPropor }: { c: Corrida; retirada: Local; ocupado: boolean; aoAceitar: () => void; aoPropor: (valor: number, horario: string) => Promise<boolean> }) {
  const [propondo, setPropondo] = useState(false);
  const [valor, setValor] = useState("");
  const [horario, setHorario] = useState("");
  const km = distanciaKm(retirada, { lat: Number(c.destino_lat), lng: Number(c.destino_lng) });
  return (
    <li className="grid gap-3 rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm text-[var(--brs-suave)]">Corrida nº {c.numero}</p>
          <p className="text-2xl font-black text-[var(--brs-chama)]">{moeda(c.taxa_motoboy)}</p>
        </div>
        <span className="rounded-lg bg-[var(--brs-preto)] px-2 py-1 text-xs text-[var(--brs-suave)]">
          {c.qtd_itens} {Number(c.qtd_itens) === 1 ? "item" : "itens"}
          {km !== null ? ` · ${km.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km` : ""}
        </span>
      </div>
      <div className="grid gap-1 text-sm">
        <p className="flex gap-2">
          <Store className="mt-0.5 size-4 shrink-0 text-[var(--brs-brasa)]" /> Retirada: {retirada.endereco || "Braseiro"}
        </p>
        <p className="flex gap-2">
          <MapPin className="mt-0.5 size-4 shrink-0 text-[var(--brs-vermelho)]" />
          <span>
            Destino: {c.destino_texto || "local do cliente"} ·{" "}
            <a href={linkMapa(c.destino_lat, c.destino_lng)} target="_blank" rel="noreferrer" className="font-semibold text-[var(--brs-chama)] underline">
              ver no mapa
            </a>
          </span>
        </p>
        <p className="text-[var(--brs-suave)]">
          <Pagamento c={c} />
        </p>
      </div>
      {c.minha_proposta && (
        <p className="rounded-lg bg-[var(--brs-preto)] p-2 text-xs text-[var(--brs-suave)]">
          Sua proposta: {moeda(c.minha_proposta.valor)}
          {c.minha_proposta.horario ? ` · ${c.minha_proposta.horario}` : ""} · {c.minha_proposta.status === "aberta" ? "esperando o Braseiro" : c.minha_proposta.status}
        </p>
      )}
      {propondo ? (
        <form
          className="grid gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const v = Number(valor.replace(",", "."));
            if (!(v >= 0)) return;
            if (await aoPropor(v, horario.trim())) setPropondo(false);
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-[var(--brs-suave)]">
              Valor (R$)
              <input className={`${campo} mt-1`} inputMode="decimal" required value={valor} onChange={(e) => setValor(e.target.value)} placeholder="Ex.: 10" />
            </label>
            <label className="text-xs text-[var(--brs-suave)]">
              Horário
              <input className={`${campo} mt-1`} maxLength={60} value={horario} onChange={(e) => setHorario(e.target.value)} placeholder="Ex.: em 20 min" />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setPropondo(false)} className={`${botao} border border-[var(--brs-linha)]`}>
              Voltar
            </button>
            <button className={`${botao} bg-[var(--brs-brasa)] text-black`} disabled={ocupado}>
              Enviar proposta
            </button>
          </div>
        </form>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <button type="button" onClick={aoAceitar} disabled={ocupado} className={`${botao} bg-[var(--brs-vermelho)]`}>
            <Bike className="size-5" /> Aceitar por {moeda(c.taxa_motoboy)}
          </button>
          <button type="button" onClick={() => setPropondo(true)} className={`${botao} border border-[var(--brs-linha)] text-sm`}>
            Propor
          </button>
        </div>
      )}
    </li>
  );
}

function EmCorrida({ c, retirada, ocupado, erro, aoFinalizar }: { c: Corrida; retirada: Local; ocupado: boolean; erro: string | null; aoFinalizar: (forma: FormaEntrega | null) => Promise<boolean> }) {
  const [finalizando, setFinalizando] = useState(false);
  const [forma, setForma] = useState<FormaEntrega>(c.forma);
  // trava: avisa se tentar sair da página no meio da corrida
  useEffect(() => {
    const aoSair = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", aoSair);
    return () => window.removeEventListener("beforeunload", aoSair);
  }, []);
  const destino = { lat: Number(c.destino_lat), lng: Number(c.destino_lng) };
  return (
    <div className="grid gap-4">
      <div className="rounded-2xl bg-[var(--brs-vermelho)] p-4">
        <p className="text-sm font-semibold opacity-90">Corrida em andamento</p>
        <p className="text-3xl font-black">Nº {c.numero}</p>
        <p className="text-sm opacity-90">
          Você recebe {moeda(c.taxa_motoboy)}
          {c.horario_combinado ? ` · combinado: ${c.horario_combinado}` : ""}
        </p>
      </div>

      <section className="grid gap-2 rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4">
        <p className="flex items-center gap-2 text-xs font-bold tracking-widest text-[var(--brs-chama)] uppercase">
          <Store className="size-4" /> 1. Retirada
        </p>
        <p className="font-semibold">{retirada.endereco || "Braseiro"}</p>
        {retirada.lat !== null && retirada.lng !== null && (
          <a href={linkMapa(retirada.lat, retirada.lng)} target="_blank" rel="noreferrer" className="text-sm font-semibold text-[var(--brs-chama)] underline">
            Abrir no mapa
          </a>
        )}
        <ul className="mt-1 grid gap-0.5 text-sm text-[var(--brs-suave)]">
          {(c.itens ?? []).map((i, k) => (
            <li key={k}>
              {i.quantidade}× {i.nome}
              {i.formato ? ` (${FORMATOS.find((f) => f.valor === i.formato)?.curto})` : ""}
            </li>
          ))}
        </ul>
        {c.observacoes && <p className="text-sm">Obs.: {c.observacoes}</p>}
      </section>

      <section className="grid gap-2 rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-4">
        <p className="flex items-center gap-2 text-xs font-bold tracking-widest text-[var(--brs-chama)] uppercase">
          <MapPin className="size-4" /> 2. Destino
        </p>
        <p className="font-semibold">{c.cliente_nome}</p>
        {c.destino_texto && <p className="text-sm">{c.destino_texto}</p>}
        <a href={linkRota(retirada, destino)} target="_blank" rel="noreferrer" className={`${botao} bg-[var(--brs-brasa)] text-black`}>
          <Navigation className="size-5" /> Abrir a rota
        </a>
        <div className="grid grid-cols-2 gap-2">
          <a href={`tel:${c.cliente_whatsapp}`} className={`${botao} border border-[var(--brs-linha)] text-sm`}>
            <Phone className="size-4" /> Ligar
          </a>
          <a href={linkWhats(c.cliente_whatsapp ?? "", `Olá! Sou o motoboy do Braseiro com o seu pedido nº ${c.numero}.`)} className={`${botao} border border-[var(--brs-linha)] text-sm`}>
            <MessageCircle className="size-4" /> WhatsApp
          </a>
        </div>
        <p className="text-sm">
          <Pagamento c={c} />
        </p>
      </section>

      {erro && (
        <p role="alert" className="rounded-xl border border-[var(--brs-vermelho)]/60 bg-[var(--brs-vermelho)]/10 p-3 text-sm">
          {erro}
        </p>
      )}
      {finalizando ? (
        <section className="grid gap-3 rounded-2xl border border-[var(--brs-brasa)] bg-[var(--brs-carvao)] p-4">
          {c.pagamento === "entrega" ? (
            <>
              <p className="font-bold">Como o cliente pagou os {moeda(c.cobrar)}?</p>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Como pagou">
                {(["dinheiro", "pix", "debito", "credito"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    role="radio"
                    aria-checked={forma === f}
                    onClick={() => setForma(f)}
                    className={`h-12 rounded-xl border text-sm font-semibold ${forma === f ? "border-[var(--brs-brasa)] bg-[var(--brs-brasa)] text-black" : "border-[var(--brs-linha)]"}`}
                  >
                    {ROTULO_FORMA[f]}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <p className="font-bold">Confirmar que entregou o pedido?</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setFinalizando(false)} className={`${botao} border border-[var(--brs-linha)]`}>
              Voltar
            </button>
            <button type="button" disabled={ocupado} onClick={() => void aoFinalizar(c.pagamento === "entrega" ? forma : null)} className={`${botao} bg-[var(--brs-vermelho)]`}>
              {ocupado ? <Loader2 className="size-5 animate-spin" /> : <Check className="size-5" />} Finalizar
            </button>
          </div>
        </section>
      ) : (
        <button type="button" onClick={() => setFinalizando(true)} className={`${botao} min-h-14 bg-[var(--brs-vermelho)] text-lg`}>
          <Check className="size-6" /> Entreguei — finalizar
        </button>
      )}
      <p className="flex items-center justify-center gap-1 text-center text-xs text-[var(--brs-suave)]">
        <Clock className="size-3.5" /> As outras corridas aparecem depois de finalizar esta.
      </p>
    </div>
  );
}
