import { ANO_NOVO_LIGADO } from "@/components/anoNovoLigado";

// ANO NOVO (30/12): fogos e "Feliz 2027!" na tela inicial e
// na abertura do cliente. Desenho próprio em SVG.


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
// abertura: a tela inteira, em volta da logo e da frase
const FOGOS_TELA: Fogo[] = [
  { x: 84, y: 120, r: 66, cor: "#ffd23f", raios: 20, atraso: 0 },
  { x: 306, y: 92, r: 58, cor: "#ffffff", raios: 18, atraso: 0.24 },
  { x: 200, y: 212, r: 40, cor: "#e8433a", raios: 14, atraso: 0.56 },
  { x: 346, y: 268, r: 38, cor: "#ffd23f", raios: 14, atraso: 0.84 },
  { x: 38, y: 300, r: 36, cor: "#ffffff", raios: 14, atraso: 1.05 },
  { x: 70, y: 648, r: 52, cor: "#e8433a", raios: 16, atraso: 0.39 },
  { x: 316, y: 640, r: 64, cor: "#ffd23f", raios: 20, atraso: 0.7 },
  { x: 196, y: 708, r: 40, cor: "#ffffff", raios: 14, atraso: 1.22 },
];

/** Fogos de artifício no fundo (enfeite: não recebe toque nem é lido em voz alta). */
export function FogosAnoNovo({ tela = false }: { tela?: boolean }) {
  if (!ANO_NOVO_LIGADO) return null;
  return (
    <svg aria-hidden viewBox={tela ? "0 0 390 844" : "0 0 390 320"} preserveAspectRatio={tela ? "xMidYMid slice" : "xMidYMin slice"} className={`pointer-events-none absolute inset-x-0 top-0 w-full ${tela ? "h-full" : "h-80"}`}>
      <style>{`
        .an-fogo{transform-box:fill-box;transform-origin:center;animation:an-abre ${tela ? "1.9s" : "4.2s"} cubic-bezier(.16,.8,.3,1) infinite both}
        @keyframes an-abre{0%{transform:scale(.08);opacity:0}12%{opacity:1}45%{transform:scale(1);opacity:1}100%{transform:scale(1.08) translateY(5px);opacity:.12}}
        @media (prefers-reduced-motion:reduce){.an-fogo{animation:none;opacity:.75}}
      `}</style>
      {(tela ? FOGOS_TELA : FOGOS).map((f) => (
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
export function FelizAnoNovo({ grande = false }: { grande?: boolean }) {
  if (!ANO_NOVO_LIGADO) return null;
  return (
    <span className="relative block text-center leading-none">
      <strong className={`block font-black tracking-tight text-[#ffd23f] ${grande ? "text-[3.6rem]" : "text-[2.6rem]"}`}>Feliz 2027!</strong>
      <span className={`mt-3 block font-semibold text-white/90 ${grande ? "text-[17px]" : "text-[15px]"}`}>Deu sede na virada? A gente resolve.</span>
    </span>
  );
}
