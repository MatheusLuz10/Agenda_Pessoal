import { useState } from "react";
import { GlassWater, Minus, Plus } from "lucide-react";
import { useConsulta } from "@/modules/deu-sede/data/cliente";
import {
  CHAVE_COPAO,
  lerTiposCopao,
  nomeCopao,
  lerCopao,
} from "@/modules/deu-sede/domain/copao";
import { cn } from "@/lib/utils";
import { Aviso } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { Campo, Input } from "@/modules/deu-sede/components/ui/input";
import { lerDecimal, moeda } from "@/modules/deu-sede/domain/formatos";
import { itemOutro, precoBaseItem, type ItemCarrinho } from "@/modules/deu-sede/domain/pdv";

// "Outro": vender algo que não está no estoque (o mesmo no PDV e na comanda).
// Opção "Copão": escolhe o tipo (Gin, Dreher, Busca Brisa...) e entra como
// "Copão · Tipo · 100 ml" — o relatório conta os ml (sem baixar estoque).

export function ItemOutroDialogo({
  aoFechar,
  aoAdicionar,
  comCusto = true,
  textoBotao = "Adicionar ao carrinho",
  inicial,
}: {
  aoFechar: () => void;
  aoAdicionar: (i: ItemCarrinho) => void;
  /** alterar um "Outro" já lançado: vem preenchido */
  inicial?: ItemCarrinho;
  /** a comanda não guarda o custo */
  comCusto?: boolean;
  textoBotao?: string;
}) {
  const campo = (n: number | null | undefined) =>
    n === null || n === undefined ? "" : String(n).replace(".", ",");
  const [descricao, setDescricao] = useState(inicial?.produto.nome ?? "");
  // o preço que vale no carrinho (se foi mudado à mão, é esse)
  const [preco, setPreco] = useState(campo(inicial ? precoBaseItem(inicial) : null));
  const [qtd, setQtd] = useState(inicial ? campo(inicial.quantidade) : "1");
  const [custo, setCusto] = useState(campo(inicial?.avulso?.custo));
  const [erro, setErro] = useState<string | null>(null);
  // copão: só ao lançar (ao alterar um item já lançado, é o formulário normal)
  const [modo, setModo] = useState<"outro" | "copao">("outro");
  const [copao, setCopao] = useState<string | null>(null);
  const [qtdCopao, setQtdCopao] = useState(1);
  const cfg = useConsulta<{ dados?: unknown } | null>(
    "obter_rascunho",
    inicial ? null : { chave: CHAVE_COPAO },
  );
  const tipos = lerTiposCopao(cfg.dados?.dados ?? null);
  const tipoCopao = tipos.find((t) => t.id === copao) ?? null;
  function confirmar() {
    if (modo === "copao") {
      if (!tipoCopao) return setErro("Escolha o copão.");
      return aoAdicionar(
        // o copão leva o custo dele (bebida + energético + gelo + copo + canudo)
        itemOutro(nomeCopao(tipoCopao), tipoCopao.preco, qtdCopao, tipoCopao.custo ?? null),
      );
    }
    const p = lerDecimal(preco);
    const q = lerDecimal(qtd);
    const c = custo.trim() ? lerDecimal(custo) : null;
    if (descricao.trim().length < 2)
      return setErro("Escreva o que está vendendo.");
    if (p === null || Number.isNaN(p) || p <= 0)
      return setErro("Informe o preço.");
    if (q === null || Number.isNaN(q) || q <= 0)
      return setErro("Quantidade inválida.");
    if (c !== null && (Number.isNaN(c) || c < 0))
      return setErro("Custo inválido.");
    aoAdicionar(itemOutro(descricao.trim(), Math.round(p * 100) / 100, q, c));
  }
  return (
    <Dialogo
      aberto
      titulo={inicial ? "Alterar outro item" : "Vender outro item"}
      aoFechar={aoFechar}
      rodape={
        <>
          <Button variant="contorno" onClick={aoFechar}>
            Cancelar
          </Button>
          <Button data-principal onClick={confirmar}>
            {textoBotao}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {!inicial && (
          <div
            className="grid grid-cols-2 gap-1 rounded-xl bg-offwhite p-1"
            role="tablist"
            aria-label="Tipo de item"
          >
            {(
              [
                ["outro", "Outro item"],
                ["copao", "Copão"],
              ] as const
            ).map(([v, r]) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={modo === v}
                onClick={() => (setModo(v), setErro(null))}
                className={cn(
                  "h-10 rounded-lg text-sm font-semibold",
                  modo === v ? "bg-verde text-creme" : "text-verde",
                )}
              >
                {v === "copao" && (
                  <GlassWater className="mr-1 inline size-4 align-[-3px]" />
                )}
                {r}
              </button>
            ))}
          </div>
        )}
        {modo === "copao" ? (
          <>
            <div
              className="grid grid-cols-2 gap-2"
              role="radiogroup"
              aria-label="Copão"
            >
              {tipos.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={copao === t.id}
                  onClick={() => setCopao(t.id)}
                  className={cn(
                    "flex min-h-16 flex-col items-start justify-center rounded-xl border px-3 py-2 text-left",
                    copao === t.id
                      ? "border-verde bg-verde text-creme"
                      : "border-linha bg-superficie text-verde",
                  )}
                >
                  <span className="flex w-full justify-between gap-2 font-semibold">
                    {t.nome}{" "}
                    <span className="tabular-nums">{moeda(t.preco)}</span>
                  </span>
                  <span className="text-xs opacity-80">
                    {t.bebida} · {t.ml} ml
                  </span>
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-semibold text-verde">Quantidade</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Menos um copão"
                  onClick={() => setQtdCopao((q) => Math.max(1, q - 1))}
                  className="flex size-11 items-center justify-center rounded-xl border border-linha"
                >
                  <Minus className="size-4" />
                </button>
                <span className="w-8 text-center text-xl font-black tabular-nums">
                  {qtdCopao}
                </span>
                <button
                  type="button"
                  aria-label="Mais um copão"
                  onClick={() => setQtdCopao((q) => Math.min(99, q + 1))}
                  className="flex size-11 items-center justify-center rounded-xl border border-linha"
                >
                  <Plus className="size-4" />
                </button>
              </div>
            </div>
            <p className="text-xs text-texto-suave">
              {tipoCopao
                ? `${qtdCopao} × ${moeda(tipoCopao.preco)} = ${moeda(qtdCopao * tipoCopao.preco)}. `
                : ""}
              Sem baixar o estoque: o relatório em Gestão de vendas mostra
              quantos ml e garrafas saíram. Tipos e ml em Produtos → Copão.
            </p>
          </>
        ) : (
          <>
            <p className="text-sm text-texto-suave">
              Para vender algo que não está no estoque. Entra na venda e no
              caixa, mas não mexe no estoque.
            </p>
            <Campo rotulo="O que está vendendo">
              {(id) => (
                <Input
                  id={id}
                  autoFocus
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                  placeholder="Ex.: Taxa de entrega, saco de gelo"
                />
              )}
            </Campo>
            <div className="grid grid-cols-2 gap-3">
              <Campo rotulo="Preço (R$)">
                {(id) => (
                  <Input
                    id={id}
                    inputMode="decimal"
                    value={preco}
                    onChange={(e) => setPreco(e.target.value)}
                  />
                )}
              </Campo>
              <Campo rotulo="Quantidade">
                {(id) => (
                  <Input
                    id={id}
                    inputMode="decimal"
                    value={qtd}
                    onChange={(e) => setQtd(e.target.value)}
                  />
                )}
              </Campo>
            </div>
            {comCusto && (
              <Campo
                rotulo="Custo por unidade (opcional)"
                ajuda="Para o lucro sair certo nos relatórios."
              >
                {(id) => (
                  <Input
                    id={id}
                    inputMode="decimal"
                    value={custo}
                    onChange={(e) => setCusto(e.target.value)}
                  />
                )}
              </Campo>
            )}
            {inicial && lerCopao(inicial.produto.nome) && (
              <p className="text-xs text-texto-suave">
                É um copão: se mudar o nome, ele pode deixar de contar no
                relatório de ml.
              </p>
            )}
          </>
        )}
        {erro && <Aviso tom="erro">{erro}</Aviso>}
      </div>
    </Dialogo>
  );
}
