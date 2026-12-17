import { useEffect, useState } from "react";
import { ArrowLeft, Bike, Check, LoaderCircle } from "lucide-react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabaseClient";
import { C, HEROI } from "@/pages/contato/cores";

// "SEJA NOSSO MOTOBOY" (0092): página pública em /contato/motoboy. O
// cadastro chega no ADM (DEU SEDE! → Motoboys) como candidato.

export function MotoboyCadastroPage() {
  const [f, setF] = useState({ nome: "", telefone: "", bairro: "", tem_moto: true, tem_cnh: true, moto: "", disponibilidade: "", observacao: "" });
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [feito, setFeito] = useState<"novo" | "ja" | null>(null);
  const mudar = (x: Partial<typeof f>) => setF((v) => ({ ...v, ...x }));

  useEffect(() => {
    document.title = "Seja nosso motoboy · DEU SEDE!";
    const html = document.documentElement;
    const escuro = html.classList.contains("dark");
    html.classList.remove("dark");
    return () => {
      if (escuro) html.classList.add("dark");
    };
  }, []);

  async function enviar() {
    setErro(null);
    if (f.nome.trim().length < 3) return setErro("Escreva seu nome completo.");
    const d = f.telefone.replace(/\D/g, "");
    if (d.length < 10 || d.length > 13) return setErro("Escreva seu WhatsApp com DDD.");
    if (f.bairro.trim().length < 3) return setErro("Escreva o bairro onde você mora.");
    if (!supabase) return setErro("Sem conexão agora. Tente mais tarde.");
    setEnviando(true);
    try {
      const { data, error } = await supabase.rpc("deusede_site_cadastrar_motoboy", { p: f });
      if (error) throw new Error(error.message);
      setFeito((data as { ja_cadastrado?: boolean })?.ja_cadastrado ? "ja" : "novo");
    } catch (e) {
      const m = (e as Error).message;
      setErro(/fetch|network|load failed/i.test(m) ? "Sem internet agora. Tente de novo." : m);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="min-h-dvh" style={{ background: "#0b120d" }}>
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col" style={{ background: C.papel, color: C.tinta }}>
        <header className="relative px-5 pt-[calc(env(safe-area-inset-top)+1rem)] pb-8 text-center" style={{ background: HEROI, color: C.creme }}>
          <Link to="/contato" aria-label="Voltar para o site" className="absolute top-[calc(env(safe-area-inset-top)+1rem)] left-4 flex size-10 items-center justify-center rounded-full" style={{ background: "rgba(255,255,255,0.1)" }}>
            <ArrowLeft className="size-5" />
          </Link>
          <img src="/logo-deu-sede.webp" alt="DEU SEDE!" className="mx-auto h-16 w-auto" />
          <h1 className="mt-3 flex items-center justify-center gap-2 text-2xl font-black">
            <Bike className="size-7" style={{ color: C.ouro }} /> Seja nosso motoboy
          </h1>
          <p className="mx-auto mt-1 max-w-xs text-[14px] opacity-90">Faça entregas da DEU SEDE! e ganhe a taxa de cada entrega. Cadastre-se e a gente chama no WhatsApp.</p>
        </header>

        {feito ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
            <span className="flex size-20 items-center justify-center rounded-full" style={{ background: "#e8f6ec", color: "#0f6b34" }}>
              <Check className="size-10" strokeWidth={3} />
            </span>
            <p className="text-2xl font-black">{feito === "ja" ? "Você já está cadastrado!" : "Cadastro enviado!"}</p>
            <p className="text-[15px]" style={{ color: C.suave }}>A loja vai olhar seu cadastro e chamar você no WhatsApp com o seu link de entregas.</p>
            <Link to="/contato" className="flex h-12 w-full items-center justify-center rounded-full text-[15px] font-extrabold" style={{ background: C.escuro, color: C.amarelo }}>
              Voltar para o site
            </Link>
          </div>
        ) : (
          <div className="flex flex-col gap-3 p-4 pb-10">
            <Campo rotulo="Nome completo *" valor={f.nome} mudar={(v) => mudar({ nome: v })} autoComplete="name" max={80} />
            <Campo rotulo="WhatsApp com DDD *" valor={f.telefone} mudar={(v) => mudar({ telefone: v })} autoComplete="tel" inputMode="tel" max={20} />
            <Campo rotulo="Bairro onde mora *" valor={f.bairro} mudar={(v) => mudar({ bairro: v })} max={60} />
            <SimNao rotulo="Tem moto própria?" valor={f.tem_moto} mudar={(v) => mudar({ tem_moto: v })} />
            <SimNao rotulo="Tem CNH (carteira de moto)?" valor={f.tem_cnh} mudar={(v) => mudar({ tem_cnh: v })} />
            <Campo rotulo="Qual a moto? (opcional)" valor={f.moto} mudar={(v) => mudar({ moto: v })} max={60} />
            <Campo rotulo="Dias e horários que pode (opcional)" valor={f.disponibilidade} mudar={(v) => mudar({ disponibilidade: v })} max={120} />
            <Campo rotulo="Observação (opcional)" valor={f.observacao} mudar={(v) => mudar({ observacao: v })} max={300} />
            {erro && (
              <p role="alert" className="rounded-xl px-3 py-2 text-[14px] font-semibold" style={{ background: "#fde7e5", color: C.erro }}>
                {erro}
              </p>
            )}
            <button
              type="button"
              onClick={() => void enviar()}
              disabled={enviando}
              className="mt-1 flex h-14 items-center justify-center gap-2 rounded-full text-[16px] font-extrabold disabled:opacity-70"
              style={{ background: `linear-gradient(135deg, ${C.amarelo}, ${C.ouro})`, color: C.escuro }}
            >
              {enviando ? <LoaderCircle className="size-5 animate-spin" /> : <Bike className="size-5" />}
              {enviando ? "Enviando…" : "Enviar cadastro"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function Campo({ rotulo, valor, mudar, autoComplete, inputMode, max }: { rotulo: string; valor: string; mudar: (v: string) => void; autoComplete?: string; inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"]; max: number }) {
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
        style={{ background: "#fff", color: C.tinta, ["--tw-ring-color" as string]: C.linha }}
      />
    </label>
  );
}

function SimNao({ rotulo, valor, mudar }: { rotulo: string; valor: boolean; mudar: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 ring-1" style={{ background: "#fff", ["--tw-ring-color" as string]: C.linha }}>
      <span className="text-[14px] font-semibold">{rotulo}</span>
      <div className="flex gap-1.5" role="group" aria-label={rotulo}>
        {[true, false].map((v) => (
          <button
            key={String(v)}
            type="button"
            aria-pressed={valor === v}
            onClick={() => mudar(v)}
            className="h-9 w-14 rounded-full text-[13px] font-bold ring-1"
            style={valor === v ? { background: C.escuro, color: C.amarelo, ["--tw-ring-color" as string]: C.escuro } : { background: "#fff", color: C.tinta, ["--tw-ring-color" as string]: C.linha }}
          >
            {v ? "Sim" : "Não"}
          </button>
        ))}
      </div>
    </div>
  );
}
