import type { GrupoTv } from "@/modules/deu-sede/domain/gruposTv";
import { moeda } from "@/modules/deu-sede/domain/formatos";
import { urlFotoSite } from "@/modules/deu-sede/data/siteFotos";
import { FotoProduto } from "@/pages/contato/FotoProduto";

/** Slide da TV com vários produtos: foto, nome e valor de cada um.
 * O cartão usa fundo branco fixo (style), não "bg-white": no modo escuro o app
 * troca "bg-white" por fundo escuro e o preço escuro sumia. */
export function CartaoGrupoTv({ g }: { g: GrupoTv }) {
  const n = g.itens.length;
  const colunas = n <= 3 ? n : Math.ceil(n / 2);
  const umaLinha = n <= 3;
  return (
    <div className="flex aspect-[8/5] h-full flex-col overflow-hidden rounded-2xl bg-[#2d2f32] text-center ring-1 ring-[#3e4145]">
      <p className="bg-[#ffd23f] py-[1dvh] text-[4.2dvh] leading-tight font-black text-[#001f07]">{g.titulo}</p>
      <div className="flex min-h-0 flex-1 flex-col gap-[1.2dvh] p-[1.2dvh]">
        {(umaLinha ? [g.itens] : [g.itens.slice(0, colunas), g.itens.slice(colunas)]).map((linha, l) => (
        <div key={l} className="flex min-h-0 flex-1 justify-center gap-[1.2dvh]">
        {linha.map((i) => {
          const foto = urlFotoSite(i.foto);
          return (
            <div key={i.id} className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl" style={{ background: "#fff", width: `calc((100% - ${(colunas - 1) * 1.2}dvh) / ${colunas})` }}>
              <div className="min-h-0 flex-1 p-[0.6dvh]">{foto && <FotoProduto key={foto} src={foto} alt={i.nome} />}</div>
              <p className={`truncate px-[0.8dvh] leading-tight font-bold text-[#1b1d1f] ${umaLinha ? "text-[3.4dvh]" : "text-[2.5dvh]"}`}>
                {i.nome}
                {i.detalhe && <span className="font-medium text-[#5c665f]"> {i.detalhe}</span>}
              </p>
              <p className={`leading-tight font-black text-[#001f07] tabular-nums ${umaLinha ? "pb-[1.4dvh] text-[7dvh]" : "pb-[0.8dvh] text-[4.6dvh]"}`}>
                {i.promocao ? (
                  <>
                    <span className="text-[0.55em] font-bold">{i.promocao.quantidade} por </span>
                    {moeda(i.promocao.preco)}
                  </>
                ) : (
                  moeda(i.preco)
                )}
              </p>
            </div>
          );
        })}
        </div>
        ))}
      </div>
    </div>
  );
}
