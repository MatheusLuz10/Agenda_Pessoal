import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { cn } from "@/lib/utils";

export interface Slide {
  id: string;
  /** nome do banner (leitor de tela e bolinhas) */
  rotulo: string;
  conteudo: ReactNode;
}

/**
 * Carrossel de banners que passa sozinho (a cada `intervalo` ms). Para ao
 * passar o mouse, ao focar com o teclado ou no botão de pausa; no celular,
 * arrasta para os lados. Com "reduzir movimento" ligado, troca sem animar.
 */
export function Carrossel({ slides, intervalo = 5000 }: { slides: Slide[]; intervalo?: number }) {
  const [atual, setAtual] = useState(0);
  const [pausado, setPausado] = useState(false);
  const [sobre, setSobre] = useState(false);
  const toque = useRef<number | null>(null);
  const n = slides.length;
  const ir = (i: number) => setAtual(((i % n) + n) % n);

  useEffect(() => {
    if (pausado || sobre || n < 2) return;
    const t = setInterval(() => setAtual((a) => (a + 1) % n), intervalo);
    return () => clearInterval(t);
  }, [pausado, sobre, n, intervalo]);

  if (!n) return null;
  return (
    <section
      aria-roledescription="carrossel"
      aria-label="Promoções"
      className="relative"
      onMouseEnter={() => setSobre(true)}
      onMouseLeave={() => setSobre(false)}
      onFocus={() => setSobre(true)}
      onBlur={() => setSobre(false)}
      onTouchStart={(e) => {
        toque.current = e.touches[0].clientX;
        setSobre(true);
      }}
      onTouchEnd={(e) => {
        const x0 = toque.current;
        toque.current = null;
        setSobre(false);
        if (x0 === null) return;
        const dx = e.changedTouches[0].clientX - x0;
        if (Math.abs(dx) > 40) ir(atual + (dx < 0 ? 1 : -1));
      }}
    >
      <div className="overflow-hidden rounded-3xl shadow-lg">
        <div className="flex transition-transform duration-700 ease-out motion-reduce:transition-none" style={{ transform: `translateX(-${atual * 100}%)` }}>
          {slides.map((s, i) => (
            <div
              key={s.id}
              className="flex w-full shrink-0 [&>*]:flex-1"
              role="group"
              aria-roledescription="banner"
              aria-label={`${i + 1} de ${n}: ${s.rotulo}`}
              aria-hidden={i !== atual}
              inert={i !== atual}
            >
              {s.conteudo}
            </div>
          ))}
        </div>
      </div>

      {n > 1 && (
        <>
          <div className="mt-3 flex items-center justify-center gap-2">
            <button
              type="button"
              aria-label="Promoção anterior"
              onClick={() => ir(atual - 1)}
              className="mr-1 flex size-8 items-center justify-center rounded-full text-texto-suave hover:bg-accent hover:text-texto"
            >
              <ChevronLeft className="size-5" />
            </button>
            {slides.map((s, i) => (
              <button
                key={s.id}
                type="button"
                aria-label={`Ver promoção ${i + 1}: ${s.rotulo}`}
                aria-current={i === atual}
                onClick={() => ir(i)}
                className={cn("h-2.5 rounded-full transition-all", i === atual ? "w-7 bg-amarelo" : "w-2.5 bg-linha hover:bg-texto-suave/70")}
              />
            ))}
            <button
              type="button"
              aria-label="Próxima promoção"
              onClick={() => ir(atual + 1)}
              className="ml-1 flex size-8 items-center justify-center rounded-full text-texto-suave hover:bg-accent hover:text-texto"
            >
              <ChevronRight className="size-5" />
            </button>
            <button
              type="button"
              onClick={() => setPausado((p) => !p)}
              aria-label={pausado ? "Continuar passando as promoções" : "Pausar as promoções"}
              className="ml-1 flex size-8 items-center justify-center rounded-full text-texto-suave hover:bg-accent hover:text-texto"
            >
              {pausado ? <Play className="size-4" /> : <Pause className="size-4" />}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
