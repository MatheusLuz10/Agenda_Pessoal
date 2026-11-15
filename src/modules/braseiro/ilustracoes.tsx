import { useId, type ReactNode } from "react";

// Ilustrações do BRASEIRO (desenhadas em SVG, sem imagens de terceiros):
// a churrasqueira com a brasa acesa e os espetinhos na grelha, e o
// desenho de cada espetinho do cardápio.

const useIds = () => useId().replace(/:/g, "");

/** Chama: gradiente do vermelho (base) ao amarelo (ponta). */
function Chama({ x, y, escala = 1, atraso = "", id }: { x: number; y: number; escala?: number; atraso?: string; id: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${escala})`}>
      <path
        className={`brs-chama ${atraso}`}
        d="M0 0 C-14 -10 -16 -30 -6 -46 C-4 -34 2 -30 4 -28 C2 -44 8 -60 20 -72 C18 -54 30 -44 30 -26 C34 -32 34 -38 32 -44 C42 -32 44 -12 30 0 Z"
        fill={`url(#${id}-chama)`}
      />
      <path
        className={`brs-chama ${atraso}`}
        d="M6 0 C0 -6 0 -18 6 -26 C8 -18 12 -16 14 -14 C14 -24 18 -32 22 -36 C22 -26 28 -18 26 -8 C26 -4 22 0 18 0 Z"
        fill={`url(#${id}-miolo)`}
      />
    </g>
  );
}

/** Cubos de carne no espeto (com marca da grelha). */
function Pedacos({ x, y, n, w, h, cor, id, marca = true }: { x: number; y: number; n: number; w: number; h: number; cor: "carne" | "frango" | "linguica" | "queijo" | "coracao"; id: string; marca?: boolean }) {
  const itens: ReactNode[] = [];
  for (let i = 0; i < n; i++) {
    const px = x + i * (w + 4);
    itens.push(
      <g key={i}>
        {cor === "linguica" ? (
          <rect x={px} y={y} width={w} height={h} rx={h / 2} fill={`url(#${id}-${cor})`} />
        ) : cor === "coracao" ? (
          <ellipse cx={px + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} fill={`url(#${id}-${cor})`} />
        ) : (
          <rect x={px} y={y} width={w} height={h} rx={5} fill={`url(#${id}-${cor})`} />
        )}
        {marca && (
          <g stroke="#2a1208" strokeOpacity="0.55" strokeWidth="2.2" strokeLinecap="round">
            <line x1={px + w * 0.25} y1={y + 3} x2={px + w * 0.05} y2={y + h - 3} />
            <line x1={px + w * 0.65} y1={y + 3} x2={px + w * 0.45} y2={y + h - 3} />
          </g>
        )}
      </g>,
    );
  }
  return <>{itens}</>;
}

function Gradientes({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={`${id}-chama`} x1="0" y1="1" x2="0" y2="0">
        <stop offset="0" stopColor="#c8150e" />
        <stop offset="0.45" stopColor="#ff5a10" />
        <stop offset="1" stopColor="#ffc21a" />
      </linearGradient>
      <linearGradient id={`${id}-miolo`} x1="0" y1="1" x2="0" y2="0">
        <stop offset="0" stopColor="#ff8a1c" />
        <stop offset="1" stopColor="#fff3b0" />
      </linearGradient>
      <radialGradient id={`${id}-brasa`} cx="0.5" cy="0.4" r="0.6">
        <stop offset="0" stopColor="#ffd25a" />
        <stop offset="0.35" stopColor="#ff6a13" />
        <stop offset="0.75" stopColor="#b3170f" />
        <stop offset="1" stopColor="#2a0a07" />
      </radialGradient>
      <radialGradient id={`${id}-carvao`} cx="0.4" cy="0.35" r="0.7">
        <stop offset="0" stopColor="#4a2a22" />
        <stop offset="1" stopColor="#121012" />
      </radialGradient>
      <radialGradient id={`${id}-luz`} cx="0.5" cy="0.75" r="0.6">
        <stop offset="0" stopColor="#ff4d12" stopOpacity="0.55" />
        <stop offset="0.6" stopColor="#d7261e" stopOpacity="0.15" />
        <stop offset="1" stopColor="#d7261e" stopOpacity="0" />
      </radialGradient>
      <linearGradient id={`${id}-metal`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#3a3a40" />
        <stop offset="1" stopColor="#141417" />
      </linearGradient>
      <linearGradient id={`${id}-palito`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#e9cf9c" />
        <stop offset="1" stopColor="#b98d52" />
      </linearGradient>
      <linearGradient id={`${id}-carne`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#9c3b22" />
        <stop offset="0.6" stopColor="#6d2414" />
        <stop offset="1" stopColor="#4a170c" />
      </linearGradient>
      <linearGradient id={`${id}-frango`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#f0b35a" />
        <stop offset="1" stopColor="#b9692a" />
      </linearGradient>
      <linearGradient id={`${id}-linguica`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#c0452c" />
        <stop offset="1" stopColor="#7a2416" />
      </linearGradient>
      <linearGradient id={`${id}-queijo`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#ffe9a8" />
        <stop offset="1" stopColor="#e2b04f" />
      </linearGradient>
      <linearGradient id={`${id}-coracao`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#8c2a2a" />
        <stop offset="1" stopColor="#4c1212" />
      </linearGradient>
      <filter id={`${id}-desfoque`} x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="7" />
      </filter>
      <linearGradient id={`${id}-pao`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#f3cf86" />
        <stop offset="1" stopColor="#c48a3a" />
      </linearGradient>
    </defs>
  );
}

/** A churrasqueira acesa com espetinhos na grelha (ilustração principal). */
export function CenaBrasa({ className }: { className?: string }) {
  const id = useIds();
  const faiscas = [
    [180, 230, "-8px", "0s"], [250, 236, "10px", "-0.9s"], [320, 228, "-4px", "-1.6s"], [390, 234, "12px", "-0.4s"],
    [455, 230, "-10px", "-2.1s"], [215, 238, "6px", "-1.2s"], [355, 240, "-6px", "-2.4s"], [430, 236, "8px", "-0.7s"],
  ] as const;
  return (
    <svg viewBox="0 0 640 360" className={className} role="img" aria-label="Churrasqueira com brasa acesa e espetinhos na grelha">
      <Gradientes id={id} />
      <rect width="640" height="360" fill="#0b0b0c" />
      <ellipse cx="320" cy="300" rx="320" ry="170" fill={`url(#${id}-luz)`} />

      {/* fumaça (desfocada) */}
      <g fill="#cfc8bf" filter={`url(#${id}-desfoque)`}>
        <ellipse className="brs-fumaca" cx="230" cy="140" rx="22" ry="14" style={{ animationDelay: "-1s" }} />
        <ellipse className="brs-fumaca" cx="330" cy="128" rx="28" ry="16" style={{ animationDelay: "-3s" }} />
        <ellipse className="brs-fumaca" cx="420" cy="142" rx="20" ry="12" style={{ animationDelay: "-2s" }} />
      </g>

      {/* churrasqueira (corpo) */}
      <rect x="140" y="330" width="14" height="30" fill="#202024" />
      <rect x="486" y="330" width="14" height="30" fill="#202024" />
      <path d="M86 284 H554 L534 334 H106 Z" fill={`url(#${id}-metal)`} stroke="#4a4a52" strokeWidth="2" />

      {/* brasa (carvão aceso) dentro da churrasqueira */}
      <g>
        <rect x="98" y="280" width="444" height="22" rx="4" fill="#140b09" />
        {Array.from({ length: 23 }, (_, i) => {
          const cx = 110 + i * 19.5;
          const cy = 286 + ((i * 37) % 3) * 4;
          const acesa = i % 3 !== 1;
          return (
            <g key={i}>
              <ellipse cx={cx} cy={cy} rx="12" ry="8" fill={`url(#${id}-carvao)`} />
              {acesa && <ellipse className={`brs-brilho ${["", "d1", "d2"][i % 3]}`} cx={cx} cy={cy - 1} rx="10" ry="6" fill={`url(#${id}-brasa)`} />}
            </g>
          );
        })}
      </g>
      <path d="M86 284 H98 M542 284 H554" stroke="#d7261e" strokeWidth="3" />

      {/* chamas saindo da brasa */}
      <Chama id={id} x={140} y={284} escala={1.05} />
      <Chama id={id} x={205} y={286} escala={1.35} atraso="d1" />
      <Chama id={id} x={280} y={284} escala={1.55} atraso="d2" />
      <Chama id={id} x={355} y={286} escala={1.3} atraso="d3" />
      <Chama id={id} x={430} y={284} escala={1.5} atraso="d1" />
      <Chama id={id} x={495} y={286} escala={1.05} atraso="d2" />

      {/* grelha */}
      <rect x="96" y="268" width="448" height="5" rx="2.5" fill="#6b6b73" />
      <g stroke="#55555c" strokeWidth="2.5">
        {[130, 170, 210, 250, 290, 330, 370, 410, 450, 490].map((x) => (
          <line key={x} x1={x} y1="268" x2={x} y2="282" />
        ))}
      </g>

      {/* espetinhos na grelha */}
      <g>
        <rect x="120" y="171" width="400" height="5" rx="2.5" fill={`url(#${id}-palito)`} />
        <Pedacos id={id} x={150} y={158} n={6} w={44} h={30} cor="carne" />
        <rect x="110" y="214" width="420" height="5" rx="2.5" fill={`url(#${id}-palito)`} />
        <Pedacos id={id} x={142} y={202} n={7} w={40} h={28} cor="frango" />
        <rect x="130" y="255" width="390" height="5" rx="2.5" fill={`url(#${id}-palito)`} />
        <Pedacos id={id} x={160} y={245} n={4} w={78} h={24} cor="linguica" />
      </g>

      {/* faíscas */}
      <g fill="#ffb000">
        {faiscas.map(([x, y, dx, d], i) => (
          <circle key={i} className="brs-faisca" cx={x} cy={y} r="2.2" style={{ ["--brs-dx" as string]: dx, animationDelay: d }} />
        ))}
      </g>
    </svg>
  );
}

export type TipoEspetinho = "carne" | "frango" | "linguica" | "queijo" | "coracao" | "kafta" | "misto" | "pao";

/** Desenho de um espetinho (para o cardápio). */
export function Espetinho({ tipo, className }: { tipo: TipoEspetinho; className?: string }) {
  const id = useIds();
  return (
    <svg viewBox="0 0 220 70" className={className} role="img" aria-label={`Espetinho de ${tipo}`}>
      <Gradientes id={id} />
      <ellipse cx="110" cy="64" rx="95" ry="5" fill="#000" opacity="0.45" />
      <rect x="6" y="33" width="208" height="4" rx="2" fill={`url(#${id}-palito)`} />
      {tipo === "carne" && <Pedacos id={id} x={36} y={20} n={4} w={34} h={30} cor="carne" />}
      {tipo === "frango" && <Pedacos id={id} x={34} y={21} n={4} w={34} h={28} cor="frango" />}
      {tipo === "linguica" && <Pedacos id={id} x={30} y={24} n={2} w={70} h={22} cor="linguica" />}
      {tipo === "queijo" && <Pedacos id={id} x={40} y={22} n={1} w={140} h={26} cor="queijo" />}
      {tipo === "coracao" && <Pedacos id={id} x={34} y={24} n={6} w={22} h={22} cor="coracao" marca={false} />}
      {tipo === "kafta" && <Pedacos id={id} x={32} y={22} n={1} w={156} h={26} cor="carne" />}
      {tipo === "misto" && (
        <>
          <Pedacos id={id} x={30} y={20} n={1} w={34} h={30} cor="carne" />
          <Pedacos id={id} x={70} y={21} n={1} w={34} h={28} cor="frango" />
          <Pedacos id={id} x={110} y={24} n={1} w={40} h={22} cor="linguica" />
          <Pedacos id={id} x={156} y={20} n={1} w={34} h={30} cor="carne" />
        </>
      )}
      {tipo === "pao" && (
        <>
          <rect x="36" y="20" width="148" height="30" rx="14" fill={`url(#${id}-pao)`} />
          <g stroke="#7a4a18" strokeOpacity="0.5" strokeWidth="2">
            <line x1="70" y1="22" x2="62" y2="48" />
            <line x1="110" y1="22" x2="102" y2="48" />
            <line x1="150" y1="22" x2="142" y2="48" />
          </g>
          <g fill="#4f7a2a">
            <circle cx="88" cy="30" r="2" />
            <circle cx="128" cy="38" r="2" />
            <circle cx="160" cy="28" r="2" />
          </g>
        </>
      )}
    </svg>
  );
}

/** Chama pequena (marca do BRASEIRO). */
export function IconeChama({ className }: { className?: string }) {
  const id = useIds();
  return (
    <svg viewBox="-20 -80 70 84" className={className} aria-hidden>
      <Gradientes id={id} />
      <Chama id={id} x={0} y={0} />
    </svg>
  );
}
