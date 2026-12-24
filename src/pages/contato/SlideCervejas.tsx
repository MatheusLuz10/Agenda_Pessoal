import { Store } from "lucide-react";
import type { ProdutoSite } from "@/modules/deu-sede/domain/site";
import { descreverEmbalagem, moeda } from "@/modules/deu-sede/domain/formatos";
import { soConsumoNoLocal, TEXTO_CONSUMO_NO_LOCAL } from "@/modules/deu-sede/domain/consumoNoLocal";
import { urlFotoSite } from "@/modules/deu-sede/data/siteFotos";
import { FotoProduto } from "@/pages/contato/FotoProduto";

// SLIDE DAS CERVEJAS NO SITE (pedido do dono em 24/12: "quero que o slide
// fique passando as cervejas do site, com valor"). Cada cerveja vira um
// cartão na mesma vitrine das artes do Instagram: foto, nome e o preço que
// está no app (unidade e, se tiver, o da caixa). Nada é gravado no banco.

// Os slides são montados em slidesCervejas.ts (site e aba PLAY do app).

// mesmas cores do site (página só no modo escuro)
const COR = {
  cartao: "#2d2f32",
  linha: "#3e4145",
  tinta: "#f2f2f2",
  suave: "#aeb2b7",
  preco: "#ffd23f",
  ouro: "#f0b43c",
};

/** Cartão de uma cerveja no slide do site: foto, nome e preço do app. */
export function CartaoCerveja({ p, grande = false }: { p: ProdutoSite; grande?: boolean }) {
  // grande: na TV (aba PLAY do app), o cartão ocupa quase a tela toda
  const t = grande
    ? { selo: "px-[1.6dvh] py-[0.6dvh] text-[2.2dvh] top-[1.6dvh] left-[1.6dvh]", corpo: "px-[2.4dvh] pt-[1.6dvh] pb-[2dvh]", nome: "text-[3.4dvh]", preco: "text-[8dvh]", emb: "text-[2.4dvh]", caixa: "text-[3dvh]" }
    : { selo: "px-2 py-0.5 text-[10.5px] top-2 left-2", corpo: "px-3 pt-2 pb-2.5", nome: "text-[13px]", preco: "text-[22px]", emb: "text-[11px]", caixa: "text-[11.5px]" };
  const foto = urlFotoSite(p.foto);
  const caixa =
    p.preco !== null && p.preco_embalagem !== null && p.unidades_por_embalagem > 1
      ? `${descreverEmbalagem(p.tipo_embalagem as Parameters<typeof descreverEmbalagem>[0], p.unidades_por_embalagem)}: ${moeda(p.preco_embalagem)}`
      : "";
  return (
    <div
      className="flex aspect-[4/5] h-full flex-col overflow-hidden rounded-2xl text-left ring-1"
      style={{ background: COR.cartao, ["--tw-ring-color" as string]: COR.linha }}
    >
      <div className="relative min-h-0 flex-1" style={{ background: "#fff" }}>
        {foto && <FotoProduto key={foto} src={foto} alt={p.nome} />}
        {soConsumoNoLocal(p) && (
          <span
            className={`absolute flex items-center gap-1 rounded-full font-extrabold ${t.selo} tracking-wide uppercase shadow`}
            style={{ background: COR.ouro, color: "#1b1300" }}
          >
            <Store className={grande ? "size-[2.4dvh]" : "size-3"} aria-hidden /> {TEXTO_CONSUMO_NO_LOCAL}
          </span>
        )}
      </div>
      <div className={`flex flex-col gap-0.5 ${t.corpo}`}>
        <p className={`line-clamp-2 leading-snug font-bold ${t.nome}`} style={{ color: COR.tinta }}>
          {p.nome}
        </p>
        <p className={`leading-tight font-black tabular-nums ${t.preco}`} style={{ color: COR.preco }}>
          {moeda(p.preco ?? p.preco_embalagem ?? 0)}
          {p.preco === null && p.unidades_por_embalagem > 1 && (
            <span className={`ml-1 font-bold ${t.emb}`} style={{ color: COR.suave }}>
              {descreverEmbalagem(p.tipo_embalagem as Parameters<typeof descreverEmbalagem>[0], p.unidades_por_embalagem)}
            </span>
          )}
        </p>
        {caixa && (
          <p className={`font-semibold tabular-nums ${t.caixa}`} style={{ color: COR.suave }}>
            {caixa}
          </p>
        )}
      </div>
    </div>
  );
}
