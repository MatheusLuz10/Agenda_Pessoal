import { useMemo, useState } from "react";
import { Flame, PackagePlus, Plus, ScanBarcode } from "lucide-react";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { CampoBusca } from "@/modules/deu-sede/components/ui/filtros";
import type { ProdutoPdv } from "@/modules/deu-sede/data/tipos";
import { contemBusca, descreverEmbalagem, descreverQuantidade, moeda, numero } from "@/modules/deu-sede/domain/formatos";
import { precoTabela, soCarteira } from "@/modules/deu-sede/domain/pdv";
import { cn } from "@/lib/utils";

// PESQUISAR E ADICIONAR PRODUTO — o mesmo no PDV e na comanda:
// pesquisa por nome, marca ou código; Enter adiciona (código exato ou um
// resultado só); Esc limpa; lista do tamanho do que mostra (6 no computador,
// 4 no celular, sem barra de rolagem); botões Churrasquinho e Outro.
// Quem usa coloca dentro de um bloco "relative" (a lista abre por cima).

export function BuscaProdutoPdv({
  produtos,
  aoAdicionar,
  aoChurrasquinho,
  aoOutro,
  placeholder = "Pesquisar produto ou código (Enter adiciona)",
}: {
  produtos: ProdutoPdv[] | undefined;
  aoAdicionar: (p: ProdutoPdv, unidade: "unidade" | "embalagem") => void;
  aoChurrasquinho: () => void;
  aoOutro: () => void;
  placeholder?: string;
}) {
  const [busca, setBusca] = useState("");
  const encontrados = useMemo(
    () =>
      (produtos ?? [])
        .filter((p) => busca.trim() !== "" && contemBusca(busca, p.nome, p.codigo, p.marca))
        .sort(
          (a, b) =>
            Number(Number(b.saldo_unidades) > 0) - Number(Number(a.saldo_unidades) > 0) ||
            Number(b.preco_venda !== null) - Number(a.preco_venda !== null),
        ),
    [produtos, busca],
  );
  // a lista de resultados tem o tamanho do que mostra (sem barra de rolagem)
  const filtrados = encontrados.slice(0, typeof window !== "undefined" && window.matchMedia?.("(min-width: 1024px)").matches ? 6 : 4);

  function aoTeclarBusca(e: React.KeyboardEvent) {
    if (e.key !== "Enter") return;
    const codigo = (produtos ?? []).find((p) => p.codigo && p.codigo.toLowerCase() === busca.trim().toLowerCase());
    const alvo = codigo ?? (filtrados.length === 1 ? filtrados[0] : null);
    if (alvo) {
      aoAdicionar(alvo, "unidade");
      setBusca("");
    }
  }

  return (
    <>
      {/* celular: pesquisa larga e os botões só com o ícone, numa linha; tablet: tudo
          numa linha com os nomes; coluna da direita (lg, no PDV e na comanda): a
          pesquisa fica com a linha inteira e os botões com nome vão embaixo (senão
          a pesquisa some espremida) */}
      <div
        className="flex flex-wrap gap-2"
        onKeyDown={(e) => {
          if (e.key === "Escape") setBusca("");
          else aoTeclarBusca(e);
        }}
      >
        <CampoBusca valor={busca} aoMudar={setBusca} placeholder={placeholder} className="min-w-0 flex-1 lg:basis-full" />
        <Button variant="contorno" className="shrink-0 lg:flex-1" onClick={aoChurrasquinho} title="Churrasquinho: escolher o tipo e o sabor (sem estoque)" aria-label="Churrasquinho">
          <Flame className="size-4" /> <span className="hidden sm:inline">Churrasquinho</span>
        </Button>
        <Button variant="contorno" className="shrink-0 lg:flex-1" onClick={aoOutro} title="Vender algo que não está cadastrado no estoque" aria-label="Outro">
          <PackagePlus className="size-4" /> <span className="hidden sm:inline">Outro</span>
        </Button>
      </div>
      {busca.trim() !== "" && (
        <div className="absolute inset-x-3 top-full mt-1 overflow-hidden rounded-xl border border-linha bg-superficie shadow-lg sm:inset-x-6">
          {filtrados.length === 0 ? (
            <p className="flex items-center gap-2 px-4 py-3 text-sm text-texto-suave">
              <ScanBarcode className="size-4" /> Nenhum produto encontrado.
            </p>
          ) : (
            <ul className="divide-y divide-linha" aria-label="Produtos encontrados">
              {filtrados.map((p) => {
                const pu = precoTabela(p, "unidade");
                const pe = p.unidades_por_embalagem > 1 ? precoTabela(p, "embalagem") : null;
                const carteira = soCarteira(p);
                const semSaldo = carteira ? Number(p.saldo_unidades) < p.unidades_por_embalagem : Number(p.saldo_unidades) <= 0;
                const escolher = (u: "unidade" | "embalagem") => {
                  aoAdicionar(p, u);
                  setBusca("");
                };
                return (
                  <li key={p.produto_id} className={cn("flex flex-wrap items-center gap-2 px-3 py-2", semSaldo && "opacity-60")}>
                    <div className="min-w-[10rem] flex-1">
                      <p className="text-sm leading-tight font-semibold break-words text-verde">{p.nome}</p>
                      <p className="text-xs text-texto-suave">
                        {p.combo ? `Combo · dá para montar ${numero(p.saldo_unidades)}` : `Estoque: ${descreverQuantidade(p.saldo_unidades, p.unidades_por_embalagem, p.tipo_embalagem)}`}
                        {pu === null && <span className="font-medium text-marrom"> · sem preço</span>}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap justify-end gap-1">
                      {carteira ? (
                        <Button size="sm" variant={semSaldo ? "contorno" : "primario"} onClick={() => escolher("embalagem")} disabled={semSaldo}>
                          <Plus className="size-3.5" /> 1 carteira {pe !== null ? `· ${moeda(pe)}` : ""}
                        </Button>
                      ) : (
                        <Button size="sm" variant={semSaldo ? "contorno" : "primario"} onClick={() => escolher("unidade")} disabled={semSaldo}>
                          <Plus className="size-3.5" /> {p.combo ? "1 combo" : "1 un"} {pu !== null ? `· ${moeda(pu)}` : ""}
                        </Button>
                      )}
                      {p.unidades_por_embalagem > 1 && !carteira && (
                        <Button size="sm" variant="contorno" onClick={() => escolher("embalagem")} disabled={Number(p.saldo_unidades) < p.unidades_por_embalagem}>
                          <Plus className="size-3.5" /> {descreverEmbalagem(p.tipo_embalagem, p.unidades_por_embalagem).toLowerCase()} {pe !== null ? `· ${moeda(pe)}` : ""}
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {encontrados.length > filtrados.length && (
            <p className="border-t border-linha px-4 py-2 text-xs text-texto-suave">
              Mostrando {filtrados.length} de {encontrados.length}. Digite mais para achar.
            </p>
          )}
        </div>
      )}
    </>
  );
}
