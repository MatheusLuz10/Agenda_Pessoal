import type { ComboTv } from "@/modules/deu-sede/domain/combosTv";
import { moeda } from "@/modules/deu-sede/domain/formatos";
import { urlFotoSite } from "@/modules/deu-sede/data/siteFotos";
import { FotoProduto } from "@/pages/contato/FotoProduto";

// cores da marca
const VERDE = "#1E2A24";
const AMARELO = "#E2A31A";
const LARANJA = "#F0B43C";

/** Combo na TV, na tela inteira (pedido do dono em 01/01/2027: "do tamanho
 * expandido de uma TV"): o que vem nele (foto e quantidade) e o preço do app.
 * O combo tem cor diferente dos produtos para chamar atenção (pedido de
 * 02/01/2027: "a cor ficasse diferente, mais chamativa"): fundo amarelo com
 * raios de luz girando devagar, letras em verde escuro e o preço numa faixa verde.
 * Tem cara de propaganda (selo "OFERTA" e "Leve o combo e economize!"), sem
 * mostrar o valor do desconto, como o dono pediu.
 * Cores fixas (style), como o CartaoGrupoTv, para não mudar no modo escuro. */
export function CartaoComboTv({ c }: { c: ComboTv }) {
  const titulo = c.grupo ? `Combo ${c.grupo}` : "Combo";
  return (
    <div
      className="relative flex h-full w-full flex-col overflow-hidden text-center"
      style={{ background: `radial-gradient(ellipse at 50% 55%, #FFE08A 0%, ${LARANJA} 45%, ${AMARELO} 100%)` }}
    >
      {/* raios de luz atrás de tudo */}
      <div
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-1/2 aspect-square w-[160vmax] -translate-x-1/2 -translate-y-1/2 opacity-30 motion-safe:animate-[spin_40s_linear_infinite]"
        style={{ background: "repeating-conic-gradient(from 0deg, #fff 0deg 7deg, transparent 7deg 20deg)" }}
      />
      {/* selo de oferta no canto */}
      <div
        aria-hidden
        className="absolute top-[5dvh] -right-[9dvh] z-10 w-[40dvh] rotate-45 py-[1dvh] text-[4dvh] font-black tracking-widest shadow-lg"
        style={{ background: "#C8102E", color: "#fff" }}
      >
        OFERTA
      </div>
      <div className="relative flex items-center justify-center gap-[2dvh] py-[1.4dvh] shadow-lg" style={{ background: VERDE, color: LARANJA }}>
        <img src="/logo-deu-sede-horizontal.webp" alt="" className="h-[7dvh] w-auto" />
        <p className="text-[7dvh] leading-tight font-black tracking-wide uppercase">{titulo}</p>
        {c.linha && c.linha.toLowerCase() !== "combo" && (
          <span className="rounded-full px-[2dvh] py-[0.4dvh] text-[3.4dvh] font-extrabold" style={{ background: AMARELO, color: VERDE }}>
            {c.linha}
          </span>
        )}
      </div>
      <p className="relative line-clamp-1 px-[3dvh] pt-[1.6dvh] text-[4.6dvh] leading-tight font-black" style={{ color: VERDE }}>
        {c.nome}
      </p>
      <div className="relative flex min-h-0 flex-1 items-stretch justify-center gap-[2.4dvh] px-[4dvh] py-[2dvh]">
        {c.itens.map((i, n) => {
          const foto = urlFotoSite(i.foto);
          return (
            <div
              key={n}
              className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl shadow-[0_10px_30px_rgba(30,42,36,0.35)] ring-[0.6dvh]"
              style={{ background: "#fff", maxWidth: "32%", ["--tw-ring-color" as string]: VERDE }}
            >
              <span className="absolute top-[1dvh] left-[1dvh] z-10 rounded-full px-[1.6dvh] text-[5dvh] font-black tabular-nums shadow" style={{ background: VERDE, color: LARANJA }}>
                {i.qtd}x
              </span>
              <div className="min-h-0 flex-1 p-[0.6dvh]">{foto && <FotoProduto key={foto} src={foto} alt={i.nome} />}</div>
              <p className="line-clamp-2 px-[1dvh] pb-[1dvh] text-[3.2dvh] leading-tight font-bold" style={{ color: "#1b1d1f" }}>
                {i.nome}
              </p>
            </div>
          );
        })}
      </div>
      <p className="relative pb-[1dvh] text-[5dvh] leading-tight font-black uppercase italic" style={{ color: VERDE }}>
        Leve o combo e economize!
      </p>
      <div className="relative flex justify-center">
        <p
          className="rounded-full px-[6dvh] py-[0.6dvh] text-[13dvh] leading-none font-black tabular-nums shadow-[0_10px_30px_rgba(30,42,36,0.45)]"
          style={{ background: VERDE, color: LARANJA }}
        >
          {moeda(c.preco)}
        </p>
      </div>
      <p className="relative pt-[1dvh] pb-[1.4dvh] text-[2.6dvh] font-bold" style={{ color: VERDE }}>
        Venda proibida para menores de 18 anos.
      </p>
    </div>
  );
}
