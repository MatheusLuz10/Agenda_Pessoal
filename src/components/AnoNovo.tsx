// ANO NOVO (30/12): fogos e "Feliz 2027!" na tela inicial e no topo do site.
// Desenho próprio em SVG. Some sozinho depois de 03/01/2027.

const FIM = new Date("2027-01-04T00:00:00-03:00").getTime();
const ligado = Date.now() < FIM;

interface Fogo {
  x: number;
  y: number;
  r: number;
  cor: string;
  raios: number;
  atraso: number;
}
const FOGOS: Fogo[] = [
  { x: 62, y: 88, r: 50, cor: "#ffd23f", raios: 18, atraso: 0 },
  { x: 332, y: 120, r: 58, cor: "#ffffff", raios: 20, atraso: 0.9 },
  { x: 208, y: 44, r: 32, cor: "#e8433a", raios: 14, atraso: 1.7 },
  { x: 24, y: 236, r: 28, cor: "#ffffff", raios: 12, atraso: 2.3 },
  { x: 372, y: 262, r: 30, cor: "#ffd23f", raios: 14, atraso: 1.3 },
];
// no topo do site: só nas beiradas, longe da logo e dos botões
const FOGOS_SITE: Fogo[] = [
  { x: 36, y: 122, r: 30, cor: "#ffd23f", raios: 14, atraso: 0 },
  { x: 354, y: 128, r: 32, cor: "#ffffff", raios: 16, atraso: 0.9 },
  { x: 40, y: 236, r: 26, cor: "#ffffff", raios: 12, atraso: 1.7 },
  { x: 352, y: 238, r: 26, cor: "#e8433a", raios: 12, atraso: 2.4 },
];

/** Fogos de artifício no fundo (enfeite: não recebe toque nem é lido em voz alta). */
export function FogosAnoNovo({ site = false }: { site?: boolean }) {
  if (!ligado) return null;
  return (
    <svg aria-hidden viewBox="0 0 390 320" preserveAspectRatio="xMidYMin slice" className="pointer-events-none absolute inset-x-0 top-0 h-80 w-full">
      <style>{`
        .an-fogo{transform-box:fill-box;transform-origin:center;animation:an-abre 4.2s cubic-bezier(.16,.8,.3,1) infinite both}
        @keyframes an-abre{0%{transform:scale(.08);opacity:0}12%{opacity:1}45%{transform:scale(1);opacity:1}100%{transform:scale(1.08) translateY(5px);opacity:.12}}
        @media (prefers-reduced-motion:reduce){.an-fogo{animation:none;opacity:.75}}
      `}</style>
      {(site ? FOGOS_SITE : FOGOS).map((f) => (
        <g key={`${f.x}-${f.y}`} className="an-fogo" style={{ animationDelay: `${f.atraso}s` }} stroke={f.cor} fill={f.cor} strokeLinecap="round">
          {Array.from({ length: f.raios }, (_, i) => {
            const a = (i / f.raios) * Math.PI * 2;
            const longo = i % 2 === 0;
            const fim = f.r * (longo ? 1 : 0.68);
            const [c, s] = [Math.cos(a), Math.sin(a)];
            return (
              <g key={i}>
                <line x1={f.x + c * f.r * 0.32} y1={f.y + s * f.r * 0.32} x2={f.x + c * fim * 0.86} y2={f.y + s * fim * 0.86} strokeWidth={longo ? 1.8 : 1.2} opacity={longo ? 0.95 : 0.7} />
                <circle cx={f.x + c * fim} cy={f.y + s * fim} r={longo ? 2.1 : 1.4} stroke="none" />
              </g>
            );
          })}
        </g>
      ))}
    </svg>
  );
}

/** "Feliz 2027!" com a frase da loja. */
export function FelizAnoNovo({ className = "" }: { className?: string }) {
  if (!ligado) return null;
  return (
    <p className={`relative text-center leading-none ${className}`}>
      <strong className="block text-[2.6rem] font-black tracking-tight text-[#ffd23f]">Feliz 2027!</strong>
      <span className="mt-2 block text-[15px] font-semibold text-white/90">Deu sede na virada? A gente resolve.</span>
    </p>
  );
}
