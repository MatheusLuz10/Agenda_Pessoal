import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { useConsulta } from "@/modules/deu-sede/data/cliente";
import { nomeChurrasquinho, type CatalogoChurrasquinho } from "@/modules/deu-sede/domain/churrasquinho";
import { moeda } from "@/modules/deu-sede/domain/formatos";
import { itemOutro, type ItemCarrinho } from "@/modules/deu-sede/domain/pdv";
import { cn } from "@/lib/utils";

// PDV: vender CHURRASQUINHO (0077). Escolhe o tipo (com o preço) e o sabor.
// Sem estoque: entra como item "Outro" com o nome "Churrasquinho · Sabor · Tipo".

export function ChurrasquinhoDialogo({ aoFechar, aoAdicionar }: { aoFechar: () => void; aoAdicionar: (i: ItemCarrinho) => void }) {
  const { dados, erro } = useConsulta<CatalogoChurrasquinho>("churrasquinho_catalogo", {});
  const [tipo, setTipo] = useState<string | null>(null);
  const [sabor, setSabor] = useState<string | null>(null);
  const [qtd, setQtd] = useState(1);
  const t = dados?.tipos.find((x) => x.codigo === tipo) ?? null;
  const pronto = !!t && !!sabor;

  return (
    <Dialogo
      aberto
      titulo="Churrasquinho"
      aoFechar={aoFechar}
      rodape={
        <>
          <Button variant="contorno" onClick={aoFechar}>
            Cancelar
          </Button>
          <Button data-principal disabled={!pronto} onClick={() => t && sabor && aoAdicionar(itemOutro(nomeChurrasquinho(sabor, t.nome), Number(t.preco), qtd, t.custo != null ? Number(t.custo) : null))}>
            <Plus className="size-4" /> Adicionar {pronto ? `· ${moeda(Number(t!.preco) * qtd)}` : ""}
          </Button>
        </>
      }
    >
      {erro ? (
        <Aviso tom="erro">{erro}</Aviso>
      ) : !dados ? (
        <Carregando />
      ) : !dados.tipos.length || !dados.sabores.length ? (
        <Aviso tom="info">Cadastre os tipos e sabores em Produtos → Churrasquinho.</Aviso>
      ) : (
        <div className="grid gap-4">
          <section className="grid gap-2">
            <p className="text-sm font-semibold text-verde">1. Tipo</p>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo">
              {dados.tipos.map((x) => (
                <button
                  key={x.codigo}
                  type="button"
                  role="radio"
                  aria-checked={tipo === x.codigo}
                  onClick={() => setTipo(x.codigo)}
                  className={cn("flex min-h-16 flex-col items-start justify-center rounded-xl border px-3 py-2 text-left", tipo === x.codigo ? "border-verde bg-verde text-creme" : "border-linha bg-superficie text-verde")}
                >
                  <span className="flex w-full justify-between gap-2 font-semibold">
                    {x.nome} <span className="tabular-nums">{moeda(x.preco)}</span>
                  </span>
                  {x.descricao && <span className="text-xs opacity-80">{x.descricao}</span>}
                </button>
              ))}
            </div>
          </section>
          <section className="grid gap-2">
            <p className="text-sm font-semibold text-verde">2. Sabor</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Sabor">
              {dados.sabores.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  role="radio"
                  aria-checked={sabor === x.nome}
                  onClick={() => setSabor(x.nome)}
                  className={cn("min-h-11 rounded-full border px-4 text-sm font-medium", sabor === x.nome ? "border-verde bg-verde text-creme" : "border-linha bg-superficie text-verde")}
                >
                  {x.nome}
                </button>
              ))}
            </div>
          </section>
          <section className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-verde">3. Quantidade</p>
            <div className="flex items-center gap-2">
              <button type="button" aria-label="Menos um" onClick={() => setQtd((q) => Math.max(1, q - 1))} className="flex size-11 items-center justify-center rounded-xl border border-linha">
                <Minus className="size-4" />
              </button>
              <span className="w-8 text-center text-xl font-black tabular-nums">{qtd}</span>
              <button type="button" aria-label="Mais um" onClick={() => setQtd((q) => Math.min(99, q + 1))} className="flex size-11 items-center justify-center rounded-xl border border-linha">
                <Plus className="size-4" />
              </button>
            </div>
          </section>
          <p className="text-xs text-texto-suave">Churrasquinho não tem estoque: a venda conta na aba BRASEIRO (Vendas Braseiro).</p>
        </div>
      )}
    </Dialogo>
  );
}
