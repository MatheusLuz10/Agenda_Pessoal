import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { PackagePlus, Plus, ScanBarcode, Tag } from "lucide-react";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { CampoBusca } from "@/modules/deu-sede/components/ui/filtros";
import type { ProdutoPdv } from "@/modules/deu-sede/data/tipos";
import { escolhaVale, inicioDaLista, moverEscolha } from "@/modules/deu-sede/domain/buscaSetas";
import { contemBusca, descreverEmbalagem, descreverQuantidade, moeda, numero } from "@/modules/deu-sede/domain/formatos";
import { descreverPromocao, precoTabela, soCarteira, type PromocaoProduto } from "@/modules/deu-sede/domain/pdv";
import { cn } from "@/lib/utils";

// PESQUISAR E ADICIONAR PRODUTO — o mesmo no PDV e na comanda:
// pesquisa por nome, marca ou código; ↓ e ↑ escolhem o produto e Enter adiciona
// 1 do escolhido (o botão verde). Sem escolher com a seta, Enter NÃO adiciona
// nada (a tela acorda com Enter e lançava item sem querer); Esc limpa; lista do tamanho do que mostra (6 no computador,
// 4 no celular, sem barra de rolagem; no PDV do celular, até 40 rolando com o
// dedo); botão Outro. (O botão Churrasquinho saiu em 13/12/2026: não vende mais.)
// Quem usa coloca dentro de um bloco "relative" (a lista abre por cima).

export function BuscaProdutoPdv({
  produtos,
  aoAdicionar,
  aoOutro,
  placeholder = "Pesquisar produto ou código",
  promocoes,
  aoAdicionarPromocao,
  listaRolavel = false,
}: {
  produtos: ProdutoPdv[] | undefined;
  aoAdicionar: (p: ProdutoPdv, unidade: "unidade" | "embalagem") => void;
  aoOutro: () => void;
  placeholder?: string;
  /** promoção por produto (0083): mostra o botão "3 por R$ 10" embaixo do produto */
  promocoes?: PromocaoProduto[];
  /** adiciona de uma vez a quantidade da promoção (unidades avulsas) */
  aoAdicionarPromocao?: (p: ProdutoPdv, quantidade: number) => void;
  /** PDV no celular: a lista mostra mais resultados e rola com o dedo */
  listaRolavel?: boolean;
}) {
  const [busca, setBuscaTexto] = useState("");
  // escolhido com as setas: guarda o produto (não a posição), para o Enter
  // lançar sempre o que está marcado, mesmo se o estoque mudar a ordem da lista
  const [escolhidoId, setEscolhidoId] = useState<string | null>(null);
  const [inicio, setInicio] = useState(0);
  const escolhidoEm = useRef(0);
  function setBusca(v: string) {
    setBuscaTexto(v);
    setEscolhidoId(null);
    setInicio(0);
  }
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
  const computador = typeof window !== "undefined" && !!window.matchMedia?.("(min-width: 1024px)").matches;
  const rola = listaRolavel && !computador;
  const linhas = computador ? 6 : rola ? 40 : 4;
  const primeiro = Math.min(inicio, Math.max(0, encontrados.length - linhas));
  const filtrados = encontrados.slice(primeiro, primeiro + linhas);
  // celular: a lista vai do campo até o fim da tela, seja qual for a altura do
  // cabeçalho (em tela estreita ele quebra em duas linhas)
  const resultadosRef = useRef<HTMLDivElement>(null);
  const aberta = busca.trim() !== "";
  useLayoutEffect(() => {
    const el = resultadosRef.current;
    if (!rola || !aberta || !el) return;
    const medir = () => {
      el.style.maxHeight = `${Math.max(160, window.innerHeight - el.getBoundingClientRect().top - 8)}px`;
    };
    medir();
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, [rola, aberta]);

  // a linha escolhida fica sempre à mostra (lista que rola, no celular)
  useLayoutEffect(() => {
    if (escolhidoId) resultadosRef.current?.querySelector('[data-escolhido="true"]')?.scrollIntoView({ block: "nearest" });
  }, [escolhidoId]);

  const adicionarProduto = (p: ProdutoPdv, u: "unidade" | "embalagem") => {
    aoAdicionar(p, u);
    setBusca("");
  };

  function aoTeclar(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") return setBusca("");
    const noCampo = (e.target as HTMLElement).tagName === "INPUT";
    if (noCampo && aberta && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const atual = encontrados.findIndex((p) => p.produto_id === escolhidoId);
      const novo = moverEscolha(atual, encontrados.length, e.key === "ArrowDown" ? 1 : -1);
      setEscolhidoId(novo < 0 ? null : encontrados[novo].produto_id);
      setInicio(inicioDaLista(primeiro, novo, linhas));
      escolhidoEm.current = Date.now();
      return;
    }
    if (e.key !== "Enter") return;
    // Enter nunca aciona botão; só lança o produto escolhido com a seta
    e.preventDefault();
    if (!noCampo || e.repeat || !escolhidoId) return;
    const p = filtrados.find((x) => x.produto_id === escolhidoId);
    if (!p || !escolhaVale(escolhidoEm.current, Date.now())) return setEscolhidoId(null);
    adicionarProduto(p, soCarteira(p) ? "embalagem" : "unidade");
  }

  return (
    <>
      {/* celular e computador (coluna da direita, no PDV e na comanda): pesquisa
          larga e os botões só com o ícone, numa linha; tablet: os botões com o nome */}
      <div
        className="flex flex-wrap gap-2"
        onKeyDown={aoTeclar}
      >
        <CampoBusca valor={busca} aoMudar={setBusca} placeholder={placeholder} className="min-w-0 flex-1" />
        <Button variant="contorno" className="shrink-0" onClick={aoOutro} title="Vender algo que não está cadastrado no estoque" aria-label="Outro">
          <PackagePlus className="size-4" /> <span className="hidden sm:inline lg:hidden">Outro</span>
        </Button>
      </div>
      {aberta && (
        <div ref={resultadosRef} className={cn("absolute inset-x-3 top-full mt-1 overflow-hidden rounded-xl border border-linha bg-superficie shadow-lg sm:inset-x-6", rola && "overflow-y-auto overscroll-contain")}>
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
                const promo = !p.combo && !carteira && aoAdicionarPromocao ? promocoes?.find((x) => x.ativo && x.produto_id === p.produto_id) : undefined;
                const escolher = (u: "unidade" | "embalagem") => adicionarProduto(p, u);
                const escolhido = p.produto_id === escolhidoId;
                return (
                  <li
                    key={p.produto_id}
                    data-escolhido={escolhido}
                    className={cn("flex flex-wrap items-center gap-2 px-3", rola ? "py-3" : "py-2", semSaldo && "bg-amarelo/10", escolhido && "bg-amarelo/30 ring-2 ring-amarelo ring-inset")}
                  >
                    <div className="min-w-[10rem] flex-1">
                      <p className="text-sm leading-tight font-semibold break-words text-verde">{p.nome}</p>
                      <p className="text-xs text-texto-suave">
                        {p.combo ? `Combo · dá para montar ${numero(p.saldo_unidades)}` : `Estoque: ${descreverQuantidade(p.saldo_unidades, p.unidades_por_embalagem, p.tipo_embalagem)}`}
                        {pu === null && <span className="font-medium text-marrom"> · sem preço</span>}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap justify-end gap-1">
                      {carteira ? (
                        <Button size="sm" variant="primario" onClick={() => escolher("embalagem")}>
                          <Plus className="size-3.5" /> 1 carteira {pe !== null ? `· ${moeda(pe)}` : ""}
                        </Button>
                      ) : (
                        <Button size="sm" variant="primario" onClick={() => escolher("unidade")}>
                          <Plus className="size-3.5" /> {p.combo ? "1 combo" : "1 un"} {pu !== null ? `· ${moeda(pu)}` : ""}
                        </Button>
                      )}
                      {promo && (
                        <Button
                          size="sm"
                          variant="contorno"
                          className="border-sucesso text-sucesso"
                          title={`Promoção: ${descreverPromocao(promo)} (o desconto entra sozinho no total)`}
                          onClick={() => {
                            aoAdicionarPromocao?.(p, Number(promo.quantidade));
                            setBusca("");
                          }}
                        >
                          <Tag className="size-3.5" /> Promo {descreverPromocao(promo)}
                        </Button>
                      )}
                      {p.unidades_por_embalagem > 1 && !carteira && (
                        <Button size="sm" variant="contorno" onClick={() => escolher("embalagem")}>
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
              Mostrando {primeiro > 0 ? `${primeiro + 1} a ${primeiro + filtrados.length}` : filtrados.length} de {encontrados.length}. Digite mais ou desça com a seta.
            </p>
          )}
          <p className="sr-only" aria-live="polite">
            {escolhidoId ? `Escolhido: ${encontrados.find((p) => p.produto_id === escolhidoId)?.nome ?? ""}. Enter adiciona.` : ""}
          </p>
        </div>
      )}
    </>
  );
}
