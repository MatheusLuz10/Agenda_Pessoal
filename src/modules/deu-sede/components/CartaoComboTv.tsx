import type { ComboTv } from "@/modules/deu-sede/domain/combosTv";
import { moeda } from "@/modules/deu-sede/domain/formatos";
import { urlFotoSite } from "@/modules/deu-sede/data/siteFotos";
import { FotoProduto } from "@/pages/contato/FotoProduto";

/** Combo na TV, na tela inteira (pedido do dono em 01/01/2027: "do tamanho
 * expandido de uma TV"): o que vem nele (foto e quantidade) e o preço do app.
 * Cores fixas (style), como o CartaoGrupoTv, para não mudar no modo escuro. */
export function CartaoComboTv({ c }: { c: ComboTv }) {
  const titulo = c.grupo ? `Combo ${c.grupo}` : "Combo";
  return (
    <div className="flex h-full w-full flex-col overflow-hidden text-center" style={{ background: "#1E2A24" }}>
      <div className="flex items-center justify-center gap-[2dvh] py-[1.4dvh]" style={{ background: "#E2A31A", color: "#1E2A24" }}>
        <img src="/logo-deu-sede-horizontal.webp" alt="" className="h-[7dvh] w-auto" />
        <p className="text-[7dvh] leading-tight font-black">{titulo}</p>
        {c.linha && c.linha.toLowerCase() !== "combo" && (
          <span className="rounded-full px-[2dvh] py-[0.4dvh] text-[3.4dvh] font-extrabold" style={{ background: "#1E2A24", color: "#F2E8D5" }}>
            {c.linha}
          </span>
        )}
      </div>
      <p className="line-clamp-1 px-[3dvh] pt-[1.6dvh] text-[4.4dvh] leading-tight font-bold" style={{ color: "#F2E8D5" }}>
        {c.nome}
      </p>
      <div className="flex min-h-0 flex-1 items-stretch justify-center gap-[2.4dvh] px-[4dvh] py-[2dvh]">
        {c.itens.map((i, n) => {
          const foto = urlFotoSite(i.foto);
          return (
            <div key={n} className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl" style={{ background: "#fff", maxWidth: "32%" }}>
              <span className="absolute top-[1dvh] left-[1dvh] z-10 rounded-full px-[1.6dvh] text-[5dvh] font-black tabular-nums shadow" style={{ background: "#E2A31A", color: "#1E2A24" }}>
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
      <p className="text-[14dvh] leading-none font-black tabular-nums" style={{ color: "#F0B43C" }}>
        {moeda(c.preco)}
      </p>
      <p className="pt-[0.8dvh] pb-[1.6dvh] text-[2.6dvh] font-semibold" style={{ color: "#F2E8D5" }}>
        Venda proibida para menores de 18 anos.
      </p>
    </div>
  );
}
