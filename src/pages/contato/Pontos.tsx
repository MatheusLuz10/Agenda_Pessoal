import { useEffect, useState } from "react";
import { Gift, PartyPopper } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { dataBR } from "@/modules/deu-sede/domain/formatos";
import { foneFidelidade } from "@/modules/deu-sede/domain/fidelidade";
import { C } from "@/pages/contato/cores";
import { CHAVE_CLIENTE, guardar, ler } from "@/pages/contato/usePedido";

// CLIENTE FIEL (0102) no site: o cliente vê os pontos pelo WhatsApp dele.
// Quem já fez pedido aqui (WhatsApp guardado no aparelho) vê ao abrir; quem
// ainda não fez, digita o WhatsApp. Ao juntar os pontos: "Você ganhou 1 latinha!".

const CHAVE_FONE = "deusede.site.pontos-fone";

interface Pontos {
  ativo: boolean;
  pontos_por_real?: number;
  pontos_premio?: number;
  validade_dias?: number;
  premio?: string | null;
  saldo?: number;
  vence_em?: string | null;
  a_vencer?: number;
  premios?: number;
  falta?: number;
}

function foneGuardado(): string {
  return ler<string>(CHAVE_FONE, "") || ler<{ telefone?: string }>(CHAVE_CLIENTE, {}).telefone || "";
}

const num = (n: number | undefined) => (n ?? 0).toLocaleString("pt-BR");

export function MeusPontos() {
  const [fone, setFone] = useState(() => foneFidelidade(foneGuardado()));
  const [digitado, setDigitado] = useState("");
  const [p, setP] = useState<Pontos | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    // o pedido feito agora guarda o WhatsApp: mostra os pontos dele
    const ouvir = () => setFone((f) => f ?? foneFidelidade(foneGuardado()));
    window.addEventListener("deusede-site-pedido", ouvir);
    return () => window.removeEventListener("deusede-site-pedido", ouvir);
  }, []);

  useEffect(() => {
    if (!supabase) return;
    let vivo = true;
    supabase.rpc("deusede_site_pontos", { p_telefone: fone }).then(
      ({ data, error }) => {
        if (vivo && !error && data) setP(data as Pontos);
      },
      () => undefined,
    );
    return () => {
      vivo = false;
    };
  }, [fone]);

  // sem o prêmio escolhido no ADM o site não anuncia "1 prêmio grátis" vago
  if (!p?.ativo || !p.premio?.trim()) return null;
  const premio = p.premio?.trim() || "prêmio";
  const ganhou = fone && (p.premios ?? 0) > 0;

  function ver() {
    const f = foneFidelidade(digitado);
    if (!f) return setErro("Digite o WhatsApp com DDD.");
    setErro(null);
    guardar(CHAVE_FONE, f);
    setFone(f);
  }
  function trocarNumero() {
    guardar(CHAVE_FONE, null);
    setDigitado("");
    setFone(null);
  }

  if (ganhou)
    return (
      <section
        aria-label="Seus pontos"
        className="flex items-center gap-3 rounded-2xl p-3.5 shadow-[0_10px_28px_-16px_rgba(0,31,7,0.6)]"
        style={{ background: C.escuro, color: C.creme }}
      >
        <span className="flex size-12 shrink-0 items-center justify-center rounded-full" style={{ background: C.amarelo, color: C.escuro }}>
          <PartyPopper className="size-6" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[18px] leading-tight font-black" style={{ color: C.amarelo }}>
            Você ganhou {p.premios! > 1 ? `${p.premios}x` : "1"} {premio}!
          </p>
          <p className="text-[13px] leading-snug">
            Você tem {num(p.saldo)} pontos. É só pedir a troca na sua próxima compra.
          </p>
        </div>
      </section>
    );

  return (
    <section aria-label="Cliente fiel" className="rounded-2xl p-3.5 ring-1" style={{ background: "#fff", ["--tw-ring-color" as string]: C.linha }}>
      <div className="flex items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full" style={{ background: "#fff4d6", color: C.dourado }}>
          <Gift className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold tracking-wider uppercase" style={{ color: C.suave }}>
            Cliente fiel
          </p>
          {fone && p.saldo !== undefined ? (
            <>
              <p className="text-[16px] leading-snug font-extrabold" style={{ color: C.tinta }}>
                Você tem {num(p.saldo)} pontos
              </p>
              <p className="text-[13px] leading-snug" style={{ color: C.suave }}>
                Faltam {num(p.falta)} para ganhar 1 {premio}.
                {p.vence_em && p.a_vencer ? ` ${num(p.a_vencer)} pontos vencem em ${dataBR(p.vence_em)}.` : ""}
              </p>
              <button type="button" onClick={trocarNumero} className="mt-1 text-[12px] font-semibold underline" style={{ color: C.dourado }}>
                Ver outro WhatsApp
              </button>
            </>
          ) : (
            <>
              <p className="text-[15px] leading-snug font-extrabold" style={{ color: C.tinta }}>
                Compre e junte pontos: {num(p.pontos_premio)} pontos = 1 {premio} grátis
              </p>
              <p className="text-[13px] leading-snug" style={{ color: C.suave }}>
                Cada R$ 1 em pedido vale {num(p.pontos_por_real)} {p.pontos_por_real === 1 ? "ponto" : "pontos"}. Os pontos valem por {num(p.validade_dias)} dias.
              </p>
              <form
                className="mt-2 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  ver();
                }}
              >
                <input
                  value={digitado}
                  onChange={(e) => setDigitado(e.target.value)}
                  inputMode="tel"
                  autoComplete="tel"
                  maxLength={20}
                  placeholder="Seu WhatsApp com DDD"
                  aria-label="Seu WhatsApp com DDD"
                  className="h-10 min-w-0 flex-1 rounded-full border px-3.5 text-[14px]"
                  style={{ borderColor: C.linha, color: C.tinta }}
                />
                <button type="submit" className="h-10 shrink-0 rounded-full px-4 text-[13px] font-bold" style={{ background: C.escuro, color: C.amarelo }}>
                  Ver meus pontos
                </button>
              </form>
              {erro && (
                <p className="mt-1 text-[12px] font-semibold" style={{ color: C.erro }}>
                  {erro}
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
