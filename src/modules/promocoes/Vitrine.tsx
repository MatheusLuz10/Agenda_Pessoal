import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ArteVitrine {
  id: string;
  rotulo: string;
  src: string;
  alt: string;
  /** no lugar da foto: um cartão pronto (ex.: cerveja com o preço no site) */
  conteudo?: ReactNode;
}

/** Com muitos slides, as bolinhas viram um contador ("3 de 30"). */
const MAX_BOLINHAS = 10;

/**
 * Vitrine das artes de promoção: a do meio grande (destaque) e as dos lados
 * menores e mais apagadas, sem fundo. Passa sozinha; tocar numa lateral,
 * nas setas ou arrastar troca. Para ao passar o mouse ou no botão de pausa.
 */
export function Vitrine({
  artes,
  intervalo = 5000,
  celular = false,
  tela = false,
  semControles = false,
  indice,
}: {
  artes: ArteVitrine[];
  intervalo?: number;
  /** sempre do tamanho de celular (site para os clientes) */
  celular?: boolean;
  /** tela cheia (promoções no PDV parado): artes bem grandes */
  tela?: boolean;
  /** sem setas, bolinhas e pausa */
  semControles?: boolean;
  /** quem usa escolhe o slide do meio (aba Play na TV); aí a vitrine não passa sozinha */
  indice?: number;
}) {
  const [interno, setAtual] = useState(0);
  const controlada = indice !== undefined;
  const atual = controlada ? indice : interno;
  const [pausado, setPausado] = useState(false);
  const [sobre, setSobre] = useState(false);
  const toque = useRef<number | null>(null);
  const n = artes.length;
  const ir = (i: number) => setAtual(((i % n) + n) % n);

  useEffect(() => {
    // sem controles (promoções no PDV parado): passa sempre, mesmo com o mouse em cima
    if (controlada || n < 2 || (!semControles && (pausado || sobre))) return;
    const t = setInterval(() => setAtual((a) => (a + 1) % n), intervalo);
    return () => clearInterval(t);
  }, [pausado, sobre, n, intervalo, semControles, controlada]);

  if (!n) return null;
  return (
    <section
      aria-roledescription="carrossel"
      aria-label="Promoções"
      onMouseEnter={() => setSobre(true)}
      onMouseLeave={() => setSobre(false)}
      onTouchStart={(e) => (toque.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if (toque.current === null) return;
        const dx = e.changedTouches[0].clientX - toque.current;
        if (Math.abs(dx) > 40) ir(atual + (dx < 0 ? 1 : -1));
        toque.current = null;
      }}
    >
      <div className={cn("relative overflow-hidden", tela ? "h-[min(110vw,72dvh)]" : celular ? "h-[min(66vw,290px)]" : "h-[min(66vw,360px)] sm:h-[400px] lg:h-[440px]")}>
        {artes.map((a, i) => {
          // posição em relação à do meio: -2, -1, 0, 1, 2 (dando a volta)
          let pos = i - atual;
          if (pos > n / 2) pos -= n;
          if (pos < -n / 2) pos += n;
          const visivel = Math.abs(pos) <= 2;
          const escala = pos === 0 ? 1 : Math.abs(pos) === 1 ? 0.74 : 0.55;
          return (
            <button
              key={a.id}
              type="button"
              aria-label={pos === 0 ? a.rotulo : `Ver ${a.rotulo}`}
              aria-current={pos === 0}
              tabIndex={visivel ? 0 : -1}
              onClick={() => pos !== 0 && ir(i)}
              className={cn(
                "absolute top-1/2 left-1/2 h-full transition-all duration-500 ease-out motion-reduce:transition-none",
                pos === 0 ? "cursor-default" : "cursor-pointer",
              )}
              style={{
                transform: `translate(calc(-50% + ${pos} * ${tela ? "min(46vw, 62dvh)" : `min(46vw, ${celular ? 190 : 300}px)`}), -50%) scale(${escala})`,
                zIndex: 10 - Math.abs(pos),
                opacity: !visivel ? 0 : pos === 0 ? 1 : Math.abs(pos) === 1 ? 0.55 : 0.25,
                filter: pos === 0 ? "none" : "saturate(0.7)",
                pointerEvents: visivel && !semControles ? "auto" : "none",
              }}
            >
              {a.conteudo ? (
                <div className={cn("h-full rounded-2xl", pos === 0 ? "shadow-[0_14px_40px_rgba(0,0,0,0.35)]" : "shadow-md")}>{a.conteudo}</div>
              ) : (
                <img
                  src={a.src}
                  alt={a.alt}
                  draggable={false}
                  loading={Math.abs(pos) <= 1 ? "eager" : "lazy"}
                  decoding="async"
                  className={cn("h-full w-auto max-w-none rounded-2xl", pos === 0 ? "shadow-[0_14px_40px_rgba(0,0,0,0.35)]" : "shadow-md")}
                />
              )}
            </button>
          );
        })}
      </div>
      {n > 1 && !semControles && (
        <div className="mt-3 flex items-center justify-center gap-2">
          <button type="button" aria-label="Anterior" onClick={() => ir(atual - 1)} className="mr-1 flex size-8 items-center justify-center rounded-full text-texto-suave hover:bg-accent hover:text-texto">
            <ChevronLeft className="size-5" />
          </button>
          {n > MAX_BOLINHAS ? (
            <span aria-live="polite" className="min-w-14 text-center text-[13px] font-bold tabular-nums text-texto-suave">
              {atual + 1} de {n}
            </span>
          ) : (
            artes.map((a, i) => (
              <button
                key={a.id}
                type="button"
                aria-label={a.rotulo}
                aria-current={i === atual}
                onClick={() => ir(i)}
                className={cn("h-2.5 rounded-full transition-all", i === atual ? "w-7 bg-amarelo" : "w-2.5 bg-linha hover:bg-texto-suave/70")}
              />
            ))
          )}
          <button type="button" aria-label="Próxima" onClick={() => ir(atual + 1)} className="ml-1 flex size-8 items-center justify-center rounded-full text-texto-suave hover:bg-accent hover:text-texto">
            <ChevronRight className="size-5" />
          </button>
          <button
            type="button"
            aria-label={pausado ? "Continuar passando" : "Pausar"}
            onClick={() => setPausado(!pausado)}
            className="ml-1 flex size-8 items-center justify-center rounded-full text-texto-suave hover:bg-accent hover:text-texto"
          >
            {pausado ? <Play className="size-4" /> : <Pause className="size-4" />}
          </button>
        </div>
      )}
    </section>
  );
}
