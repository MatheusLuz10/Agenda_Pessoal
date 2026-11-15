import { useId } from "react";

// Artes dos banners de promoção (SVG, sem imagens de terceiros).
// Bebidas da DEU SEDE! (latas no balde de gelo, kit churrasco) — as do
// BRASEIRO reaproveitam as ilustrações de modules/braseiro.

const useIds = () => useId().replace(/:/g, "");

function Lata({ x, y, cor, faixa, rot = 0, escala = 1, id }: { x: number; y: number; cor: string; faixa: string; rot?: number; escala?: number; id: string }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${escala})`}>
      <rect x="-26" y="-48" width="52" height="96" rx="9" fill={cor} />
      <rect x="-26" y="-18" width="52" height="22" fill={faixa} />
      <rect x="-22" y="-54" width="44" height="9" rx="4" fill="#cfcfd6" />
      <rect x="-20" y="-42" width="8" height="84" rx="4" fill="#fff" opacity="0.22" />
      {/* gotinhas de gelado */}
      <g fill={`url(#${id}-gota)`}>
        <ellipse cx="8" cy="-30" rx="2.4" ry="3.4" />
        <ellipse cx="16" cy="18" rx="2" ry="3" />
        <ellipse cx="-6" cy="30" rx="2.2" ry="3.2" />
        <ellipse cx="12" cy="36" rx="1.8" ry="2.6" />
      </g>
    </g>
  );
}

function Gelo({ x, y, t = 26, rot = 0 }: { x: number; y: number; t?: number; rot?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot})`}>
      <rect x={-t / 2} y={-t / 2} width={t} height={t} rx="6" fill="#d9f1ff" opacity="0.85" />
      <rect x={-t / 2 + 4} y={-t / 2 + 4} width={t / 3} height={t / 3} rx="3" fill="#fff" opacity="0.9" />
    </g>
  );
}

/** Latas de cerveja num balde de gelo (DEU SEDE!). */
export function ArteBaldeGelado({ className }: { className?: string }) {
  const id = useIds();
  return (
    <svg viewBox="0 0 420 320" className={className} role="img" aria-label="Latas de cerveja geladas num balde de gelo">
      <defs>
        <radialGradient id={`${id}-gota`} cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#bfe6ff" stopOpacity="0.6" />
        </radialGradient>
        <linearGradient id={`${id}-balde`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#9aa0a8" />
          <stop offset="0.5" stopColor="#e4e7ea" />
          <stop offset="1" stopColor="#8a9098" />
        </linearGradient>
        <radialGradient id={`${id}-luz`} cx="0.5" cy="0.55" r="0.55">
          <stop offset="0" stopColor="#f0b43c" stopOpacity="0.45" />
          <stop offset="1" stopColor="#f0b43c" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="210" cy="170" rx="200" ry="150" fill={`url(#${id}-luz)`} />
      {/* latas */}
      <Lata id={id} x={150} y={130} cor="#e2a31a" faixa="#c8102e" rot={-14} />
      <Lata id={id} x={210} y={112} cor="#c8102e" faixa="#f0b43c" rot={2} escala={1.08} />
      <Lata id={id} x={272} y={132} cor="#1d6fb8" faixa="#f5f1ea" rot={15} />
      <Lata id={id} x={182} y={150} cor="#1e7a2e" faixa="#f4c20d" rot={-4} escala={0.92} />
      <Lata id={id} x={244} y={152} cor="#e2a31a" faixa="#1a1a1a" rot={8} escala={0.92} />
      {/* gelo por cima */}
      <Gelo x={130} y={196} rot={12} />
      <Gelo x={170} y={204} t={30} rot={-8} />
      <Gelo x={250} y={206} t={28} rot={20} />
      <Gelo x={292} y={196} rot={-15} />
      <Gelo x={210} y={210} t={24} rot={5} />
      {/* balde */}
      <path d="M96 196 H324 L304 300 H116 Z" fill={`url(#${id}-balde)`} stroke="#6f757d" strokeWidth="2" />
      <path d="M96 196 H324" stroke="#f5f7f9" strokeWidth="6" strokeLinecap="round" />
      <path d="M118 240 H302" stroke="#7b8189" strokeWidth="2" opacity="0.6" />
      {/* respingos de gelo */}
      <Gelo x={70} y={290} t={22} rot={25} />
      <Gelo x={350} y={286} t={20} rot={-20} />
    </svg>
  );
}

/** Kit churrasco: saco de carvão, pack de cerveja e gelo (DEU SEDE!). */
export function ArteKitChurrasco({ className }: { className?: string }) {
  const id = useIds();
  return (
    <svg viewBox="0 0 420 320" className={className} role="img" aria-label="Kit churrasco: carvão, cerveja e gelo">
      <defs>
        <radialGradient id={`${id}-gota`} cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#bfe6ff" stopOpacity="0.6" />
        </radialGradient>
        <linearGradient id={`${id}-saco`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#2a2a2e" />
          <stop offset="0.5" stopColor="#3d3d43" />
          <stop offset="1" stopColor="#1f1f22" />
        </linearGradient>
        <radialGradient id={`${id}-luz`} cx="0.5" cy="0.6" r="0.55">
          <stop offset="0" stopColor="#f0b43c" stopOpacity="0.4" />
          <stop offset="1" stopColor="#f0b43c" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="210" cy="180" rx="200" ry="140" fill={`url(#${id}-luz)`} />
      {/* saco de carvão */}
      <path d="M70 70 Q66 60 80 58 H190 Q204 60 200 70 L212 290 H58 Z" fill={`url(#${id}-saco)`} />
      <path d="M80 58 H190 L196 76 H74 Z" fill="#4a4a50" />
      <rect x="84" y="120" width="104" height="70" rx="8" fill="#f0b43c" />
      <text x="136" y="152" textAnchor="middle" fontSize="22" fontWeight="900" fill="#001f07">CARVÃO</text>
      <text x="136" y="178" textAnchor="middle" fontSize="18" fontWeight="800" fill="#001f07">5 kg</text>
      <g fill="#151517">
        <circle cx="100" cy="250" r="9" />
        <circle cx="128" cy="262" r="11" />
        <circle cx="160" cy="250" r="8" />
      </g>
      {/* pack de latas (filme plástico) */}
      <g>
        <Lata id={id} x={262} y={214} cor="#e2a31a" faixa="#c8102e" escala={0.8} />
        <Lata id={id} x={308} y={214} cor="#e2a31a" faixa="#c8102e" escala={0.8} />
        <Lata id={id} x={354} y={214} cor="#e2a31a" faixa="#c8102e" escala={0.8} />
        <rect x="236" y="170" width="144" height="86" rx="10" fill="#ffffff" opacity="0.12" stroke="#ffffff" strokeOpacity="0.35" />
        <rect x="236" y="196" width="144" height="18" fill="#c8102e" opacity="0.85" />
        <text x="308" y="210" textAnchor="middle" fontSize="12" fontWeight="900" fill="#fff">PACK 12 LATAS</text>
      </g>
      {/* gelo */}
      <path d="M236 270 Q240 258 256 258 H372 Q388 258 390 270 L384 302 H242 Z" fill="#d9f1ff" opacity="0.8" />
      <text x="313" y="290" textAnchor="middle" fontSize="15" fontWeight="900" fill="#1d6fb8">GELO</text>
    </svg>
  );
}
