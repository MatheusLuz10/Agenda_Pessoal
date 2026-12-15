import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MonitorPlay } from "lucide-react";
import { Vitrine } from "@/modules/promocoes/Vitrine";
import { ARTES_DEU_SEDE } from "@/modules/promocoes/artesDeuSede";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Campo, Input } from "@/modules/deu-sede/components/ui/input";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";

// DESCANSO DO PDV: com o PDV aberto e ninguém mexendo por X minutos (padrão 2),
// a tela troca para as promoções passando (as mesmas artes do Início).
// - Enquanto o PDV está aberto, a tela do aparelho não apaga (Wake Lock).
// - Para voltar: qualquer clique, toque ou tecla. Esse PRIMEIRO clique/tecla
//   só tira as promoções da frente — não digita, não aperta Enter, não clica
//   em nada do PDV. Só o próximo já vale.
// - O tempo fica guardado neste aparelho (0 = desligado).

const CHAVE = "deusede:descanso-minutos";
const PADRAO = 2;

function lerMinutosDescanso(): number {
  try {
    const v = localStorage.getItem(CHAVE);
    if (v === null) return PADRAO;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : PADRAO;
  } catch {
    return PADRAO;
  }
}

function guardarMinutosDescanso(n: number) {
  try {
    localStorage.setItem(CHAVE, String(n));
  } catch {
    /* sem localStorage: vale só até fechar */
  }
}

/** Mantém a tela acesa enquanto o componente está na tela. */
function useTelaAcesa() {
  useEffect(() => {
    type Trava = { release: () => Promise<void> };
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<Trava> } }).wakeLock;
    if (!wl) return;
    let trava: Trava | null = null;
    let ativo = true;
    const pedir = async () => {
      if (!ativo || document.visibilityState !== "visible") return;
      try {
        trava = await wl.request("screen");
      } catch {
        /* navegador recusou (ex.: bateria fraca) */
      }
    };
    void pedir();
    // a trava cai quando troca de aba/app: pede de novo ao voltar
    const aoVoltar = () => void pedir();
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      ativo = false;
      document.removeEventListener("visibilitychange", aoVoltar);
      void trava?.release().catch(() => {});
    };
  }, []);
}

export function DescansoPromocoes({ mostrarConfig = true }: { mostrarConfig?: boolean }) {
  const [minutos, setMinutos] = useState(lerMinutosDescanso);
  const [ativo, setAtivo] = useState(false);
  const [config, setConfig] = useState(false);
  const ultimo = useRef(Date.now());
  const ativoRef = useRef(false);
  ativoRef.current = ativo;

  useTelaAcesa();

  // conta o tempo parado: qualquer toque, clique, tecla ou rolagem zera
  useEffect(() => {
    const mexeu = () => {
      if (!ativoRef.current) ultimo.current = Date.now();
    };
    const eventos = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;
    eventos.forEach((e) => window.addEventListener(e, mexeu, { capture: true, passive: true }));
    return () => eventos.forEach((e) => window.removeEventListener(e, mexeu, { capture: true }));
  }, []);

  useEffect(() => {
    if (!minutos || config) return;
    ultimo.current = Date.now();
    const t = setInterval(() => {
      if (!ativoRef.current && Date.now() - ultimo.current >= minutos * 60_000) setAtivo(true);
    }, 1000);
    return () => clearInterval(t);
  }, [minutos, config]);

  // com as promoções na frente: a tecla só fecha (não chega no PDV)
  useEffect(() => {
    if (!ativo) return;
    let teclaQueFechou: string | null = null;
    const engolir = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const aoTeclar = (e: KeyboardEvent) => {
      engolir(e);
      teclaQueFechou = e.key;
      fechar();
    };
    window.addEventListener("keydown", aoTeclar, true);
    window.addEventListener("keypress", engolir, true);
    // o soltar da mesma tecla também não pode chegar no PDV
    const aoSoltar = (e: KeyboardEvent) => {
      if (teclaQueFechou !== null && e.key === teclaQueFechou) {
        engolir(e);
        teclaQueFechou = null;
      }
    };
    window.addEventListener("keyup", aoSoltar, true);
    return () => {
      window.removeEventListener("keydown", aoTeclar, true);
      window.removeEventListener("keypress", engolir, true);
      // deixa o keyup da tecla que fechou ainda ser engolido logo depois
      setTimeout(() => window.removeEventListener("keyup", aoSoltar, true), 600);
    };
  }, [ativo]);

  function fechar() {
    ultimo.current = Date.now();
    setAtivo(false);
  }

  return (
    <>
      {mostrarConfig && (
        <button
          type="button"
          onClick={() => setConfig(true)}
          aria-label="Promoções na tela parada"
          title="Promoções na tela parada"
          className="flex size-10 items-center justify-center rounded-xl border border-linha bg-superficie text-verde hover:bg-offwhite"
        >
          <MonitorPlay className="size-5" />
        </button>
      )}
      {config && (
        <ConfigDescanso
          minutos={minutos}
          aoFechar={() => setConfig(false)}
          aoSalvar={(n) => {
            guardarMinutosDescanso(n);
            setMinutos(n);
            setConfig(false);
          }}
          aoVerAgora={() => {
            setConfig(false);
            setAtivo(true);
          }}
        />
      )}
      {ativo &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex cursor-pointer flex-col items-center justify-center gap-6 bg-[#001f07] bg-[radial-gradient(ellipse_at_50%_60%,rgba(240,180,60,0.25),transparent_65%)] p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Promoções — toque para voltar ao PDV"
            // o toque/clique fica todo aqui: só fecha, não aperta nada do PDV
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              fechar();
            }}
          >
            <img src="/logo-deu-sede-horizontal.webp" alt="Distribuidora DEU SEDE!" className="h-14 w-auto sm:h-20" />
            <div className="pointer-events-none w-full">
              <Vitrine artes={ARTES_DEU_SEDE} tela semControles />
            </div>
            <p className="text-sm text-[#d9d2bf]/70">Toque em qualquer lugar para voltar</p>
          </div>,
          document.body,
        )}
    </>
  );
}

function ConfigDescanso({
  minutos,
  aoFechar,
  aoSalvar,
  aoVerAgora,
}: {
  minutos: number;
  aoFechar: () => void;
  aoSalvar: (n: number) => void;
  aoVerAgora: () => void;
}) {
  const [valor, setValor] = useState(String(minutos));
  const n = Number(valor.replace(",", "."));
  const valido = valor.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= 120;
  return (
    <Dialogo
      aberto
      titulo="Promoções na tela parada"
      aoFechar={aoFechar}
      rodape={
        <div className="flex w-full flex-wrap justify-between gap-2">
          <Button variant="contorno" onClick={aoVerAgora}>
            Ver agora
          </Button>
          <Button data-principal disabled={!valido} onClick={() => aoSalvar(n)}>
            Salvar
          </Button>
        </div>
      }
    >
      <Campo rotulo="Depois de quantos minutos parado?" ajuda="0 = desligado. Vale para este aparelho. Para voltar ao PDV, é só tocar ou apertar qualquer tecla (esse primeiro toque não mexe na venda).">
        {(id) => <Input id={id} type="number" inputMode="decimal" min={0} max={120} step={0.5} value={valor} onChange={(e) => setValor(e.target.value)} />}
      </Campo>
    </Dialogo>
  );
}
