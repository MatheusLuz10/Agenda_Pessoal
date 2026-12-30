import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Camera, Check, Copy, Eye, EyeOff, MessageCircle, Sparkles } from "lucide-react";
import { linkAjudaAdm, TEXTO_APP_NOVO } from "@/modules/deu-sede/domain/motoboyAcesso";
import { Link } from "react-router-dom";
import { C, HEROI } from "@/pages/contato/cores";
import { abreEntregas } from "@/pages/motoboy/sessao";

// Peças das telas públicas do motoboy (cadastro, consulta e entrar).

// voltar: por padrão, a tela inicial única (30/12). Recarrega a página para o
// celular ler o manifesto certo ao guardar o ícone.
export function Moldura({ titulo, subtitulo, icone, voltar = "/inicio", children }: { titulo: string; subtitulo?: string; icone?: React.ReactNode; voltar?: string | null; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh" style={{ background: "#0b120d" }}>
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col" style={{ background: C.papel, color: C.tinta }}>
        <header className="relative px-5 pt-[calc(env(safe-area-inset-top)+1rem)] pb-8 text-center" style={{ background: HEROI, color: C.creme }}>
          {voltar && (
            <Link
              to={voltar}
              reloadDocument={voltar === "/inicio" || abreEntregas(voltar)}
              aria-label={voltar === "/inicio" ? "Voltar para o início" : "Voltar"}
              className={`absolute top-[calc(env(safe-area-inset-top)+1rem)] left-4 flex h-10 items-center justify-center gap-1.5 rounded-full text-[13px] font-bold ${voltar === "/inicio" ? "px-3.5" : "w-10"}`}
              style={{ background: "rgba(255,255,255,0.1)" }}
            >
              <ArrowLeft className="size-5" />
              {voltar === "/inicio" && "Início"}
            </Link>
          )}
          <img src="/logo-deu-sede.webp" alt="DEU SEDE!" className="mx-auto h-16 w-auto" />
          <h1 className="mt-3 flex items-center justify-center gap-2 text-2xl font-black">
            {icone}
            {titulo}
          </h1>
          {subtitulo && <p className="mx-auto mt-1 max-w-xs text-[14px] opacity-90">{subtitulo}</p>}
        </header>
        {children}
      </div>
    </div>
  );
}

export function Campo({
  rotulo,
  valor,
  mudar,
  autoComplete,
  inputMode,
  max,
  tipo = "text",
  maiusculas,
}: {
  rotulo: string;
  valor: string;
  mudar: (v: string) => void;
  autoComplete?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  max: number;
  tipo?: string;
  maiusculas?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[13px] font-semibold" style={{ color: C.suave }}>
        {rotulo}
      </span>
      <input
        type={tipo}
        value={valor}
        onChange={(e) => mudar(e.target.value)}
        autoComplete={autoComplete}
        inputMode={inputMode}
        maxLength={max}
        autoCapitalize={maiusculas ? "characters" : undefined}
        spellCheck={false}
        className={`h-12 rounded-xl px-3.5 text-base outline-none ring-1 focus:ring-2 ${maiusculas ? "font-mono tracking-widest uppercase" : ""}`}
        style={{
          background: "#fff",
          color: C.tinta,
          ["--tw-ring-color" as string]: C.linha,
        }}
      />
    </label>
  );
}

export function CampoSenha({ rotulo, valor, mudar, autoComplete }: { rotulo: string; valor: string; mudar: (v: string) => void; autoComplete: "new-password" | "current-password" }) {
  const [ver, setVer] = useState(false);
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[13px] font-semibold" style={{ color: C.suave }}>
        {rotulo}
      </span>
      <span className="relative flex">
        <input
          type={ver ? "text" : "password"}
          value={valor}
          onChange={(e) => mudar(e.target.value)}
          autoComplete={autoComplete}
          maxLength={72}
          className="h-12 w-full rounded-xl pr-12 pl-3.5 text-base outline-none ring-1 focus:ring-2"
          style={{
            background: "#fff",
            color: C.tinta,
            ["--tw-ring-color" as string]: C.linha,
          }}
        />
        <button
          type="button"
          onClick={() => setVer((v) => !v)}
          aria-label={ver ? "Esconder senha" : "Mostrar senha"}
          className="absolute top-0 right-0 flex h-12 w-12 items-center justify-center"
          style={{ color: C.suave }}
        >
          {ver ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
        </button>
      </span>
    </label>
  );
}

export function SimNao({ rotulo, valor, mudar }: { rotulo: string; valor: boolean; mudar: (v: boolean) => void }) {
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
            style={
              valor === v
                ? {
                    background: C.escuro,
                    color: C.amarelo,
                    ["--tw-ring-color" as string]: C.escuro,
                  }
                : {
                    background: "#fff",
                    color: C.tinta,
                    ["--tw-ring-color" as string]: C.linha,
                  }
            }
          >
            {v ? "Sim" : "Não"}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Erro({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="rounded-xl px-3 py-2 text-[14px] font-semibold" style={{ background: "#fde7e5", color: C.erro }}>
      {children}
    </p>
  );
}

export function Aviso({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="rounded-xl px-3 py-2.5 text-[14px] font-semibold" style={{ background: "#fff4d6", color: C.dourado }}>
      {children}
    </p>
  );
}

export function BotaoPrincipal({ children, onClick, disabled, tipo = "button" }: { children: React.ReactNode; onClick?: () => void; disabled?: boolean; tipo?: "button" | "submit" }) {
  return (
    <button
      type={tipo}
      onClick={onClick}
      disabled={disabled}
      className="mt-1 flex h-14 w-full items-center justify-center gap-2 rounded-full text-[16px] font-extrabold disabled:opacity-70"
      style={{
        background: `linear-gradient(135deg, ${C.amarelo}, ${C.ouro})`,
        color: C.escuro,
      }}
    >
      {children}
    </button>
  );
}

export function LinkEscuro({ para, children }: { para: string; children: React.ReactNode }) {
  return (
    <Link to={para} reloadDocument={abreEntregas(para)} className="flex h-12 w-full items-center justify-center rounded-full text-[15px] font-extrabold" style={{ background: C.escuro, color: C.amarelo }}>
      {children}
    </Link>
  );
}

/** O código grande, com o botão de copiar. */
export function CaixaCodigo({ codigo }: { codigo: string }) {
  const [copiado, setCopiado] = useState(false);
  const t = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(t.current), []);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(codigo);
    } catch {
      // celular sem área de transferência: seleciona para copiar na mão
      const el = document.getElementById("codigo-motoboy");
      if (el) window.getSelection()?.selectAllChildren(el);
      return;
    }
    setCopiado(true);
    window.clearTimeout(t.current);
    t.current = window.setTimeout(() => setCopiado(false), 2500);
  }
  return (
    <div className="flex w-full flex-col items-center gap-3 rounded-2xl p-4 ring-2" style={{ background: "#fff", ["--tw-ring-color" as string]: C.ouro }}>
      <span className="text-[13px] font-bold tracking-wider" style={{ color: C.suave }}>
        Seu código
      </span>
      <span id="codigo-motoboy" className="font-mono text-3xl font-black tracking-[0.2em] select-all">
        {codigo}
      </span>
      <button
        type="button"
        onClick={() => void copiar()}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-full text-[15px] font-extrabold"
        style={{ background: C.escuro, color: C.amarelo }}
      >
        {copiado ? <Check className="size-5" /> : <Copy className="size-5" />}
        {copiado ? "Código copiado!" : "Copiar código"}
      </button>
    </div>
  );
}

/** Escolher/tirar a foto, com prévia. */
export function CampoFoto({ arquivo, mudar, rotulo = "Sua foto (rosto bem visível) *" }: { arquivo: File | null; mudar: (f: File | null) => void; rotulo?: string }) {
  const previa = useMemo(() => (arquivo ? URL.createObjectURL(arquivo) : null), [arquivo]);
  useEffect(
    () => () => {
      if (previa) URL.revokeObjectURL(previa);
    },
    [previa],
  );
  return (
    <label
      className="flex cursor-pointer items-center gap-3 rounded-xl px-3.5 py-3 ring-1"
      style={{
        background: "#fff",
        ["--tw-ring-color" as string]: arquivo ? C.ouro : C.linha,
      }}
    >
      {arquivo && previa ? (
        <img src={previa} alt="Sua foto" className="size-16 shrink-0 rounded-full object-cover" />
      ) : (
        <span className="flex size-16 shrink-0 items-center justify-center rounded-full" style={{ background: C.papel, color: C.suave }}>
          <Camera className="size-7" />
        </span>
      )}
      <span className="flex flex-col">
        <span className="text-[14px] font-semibold">{rotulo}</span>
        <span className="text-[13px]" style={{ color: C.suave }}>
          {arquivo ? "Toque para trocar a foto" : "Toque para tirar ou escolher"}
        </span>
      </span>
      <input type="file" accept="image/*" className="sr-only" onChange={(e) => mudar(e.target.files?.[0] ?? null)} />
    </label>
  );
}

/** Aviso de app novo, com o botão para falar com o administrador. */
export function AvisoAppNovo({ nome }: { nome?: string | null }) {
  return (
    <div className="flex flex-col gap-2.5 rounded-2xl p-4 ring-1" style={{ background: "#fff8e1", ["--tw-ring-color" as string]: C.linha }}>
      <p className="flex items-start gap-2 text-[14px] font-semibold" style={{ color: C.tinta }}>
        <Sparkles className="mt-0.5 size-5 shrink-0" style={{ color: C.dourado }} />
        {TEXTO_APP_NOVO}
      </p>
      <a
        href={linkAjudaAdm(nome)}
        target="_blank"
        rel="noopener noreferrer"
        className="flex h-11 w-full items-center justify-center gap-2 rounded-full text-[14px] font-extrabold"
        style={{ background: "#1f9d55", color: "#fff" }}
      >
        <MessageCircle className="size-5" /> Falar com o administrador
      </a>
    </div>
  );
}
