import { useState } from "react";
import { Plus } from "lucide-react";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { Input } from "@/modules/deu-sede/components/ui/input";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { carrinhoParaComanda, rotuloComanda, type Comanda, type ListaComandas } from "@/modules/deu-sede/domain/comandas";
import { moeda } from "@/modules/deu-sede/domain/formatos";
import type { ItemCarrinho } from "@/modules/deu-sede/domain/pdv";
import { useSenha } from "@/modules/deu-sede/senha";
import { cn } from "@/lib/utils";

// VENDA VIRA COMANDA: os itens do carrinho do PDV vão para uma mesa (livre
// ou já aberta: entram junto) ou para uma comanda com nome. Usa as funções
// de comanda que já existem (0072) — o estoque só sai quando a comanda for
// recebida no PDV, como qualquer comanda.

export function VirarComandaDialogo({
  carrinho,
  avisos,
  aoFechar,
  aoVirar,
}: {
  carrinho: ItemCarrinho[];
  /** o que não vai junto (desconto da venda, frete...) */
  avisos: string[];
  aoFechar: () => void;
  aoVirar: (rotulo: string) => void;
}) {
  const lista = useConsulta<ListaComandas>("comandas_listar", {});
  const { operador } = useSenha();
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const { itens, semPreco } = carrinhoParaComanda(carrinho);
  const abertas = (lista.dados?.comandas ?? []).filter((c) => c.status === "aberta");
  const porMesa = new Map(abertas.filter((c) => c.mesa).map((c) => [c.mesa as number, c]));
  const comNome = abertas.filter((c) => !c.mesa);
  const qtdMesas = Number(lista.dados?.qtd_mesas ?? 0);

  async function virar(destino: { comanda?: Comanda; mesa?: number; nome?: string }) {
    if (!itens.length) return setErro("Nenhum item com preço para levar.");
    setErro(null);
    setEnviando(true);
    try {
      let c = destino.comanda;
      if (!c) c = await executar<Comanda>("comanda_abrir", { mesa: destino.mesa, nome: destino.nome, quem: operador?.nome, chave_idempotencia: crypto.randomUUID() });
      await executar("comanda_adicionar_itens", { comanda_id: c.id, quem: operador?.nome, itens: itens.map((i) => ({ chave: crypto.randomUUID(), ...i })) });
      aoVirar(rotuloComanda(c));
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialogo aberto titulo="Virar comanda" aoFechar={aoFechar} rodape={<Button variant="contorno" onClick={aoFechar}>Cancelar</Button>}>
      <div className="grid gap-4">
        <p className="text-sm text-texto-suave">
          Os {itens.length} {itens.length === 1 ? "item vai" : "itens vão"} para a comanda escolhida e o carrinho fica vazio. Mesa já aberta: os itens entram junto com os que já estão lá.
        </p>
        {semPreco.length > 0 && <Aviso tom="atencao">Sem preço (não vão): {semPreco.join(", ")}.</Aviso>}
        {avisos.map((a) => (
          <Aviso key={a} tom="atencao">
            {a}
          </Aviso>
        ))}
        {lista.erro ? (
          <Aviso tom="erro">{lista.erro}</Aviso>
        ) : !lista.dados ? (
          <Carregando />
        ) : (
          <>
            {qtdMesas > 0 && (
              <section className="grid gap-2">
                <p className="text-sm font-semibold text-verde">Mesa</p>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {Array.from({ length: qtdMesas }, (_, i) => i + 1).map((m) => {
                    const c = porMesa.get(m);
                    return (
                      <button
                        key={m}
                        type="button"
                        disabled={enviando}
                        onClick={() => void virar(c ? { comanda: c } : { mesa: m })}
                        className={cn(
                          "flex min-h-16 flex-col items-center justify-center rounded-xl border p-1.5 text-center disabled:opacity-50",
                          c ? "border-amarelo bg-amarelo/25 text-verde" : "border-linha bg-superficie text-verde hover:border-verde",
                        )}
                      >
                        <span className="font-black">Mesa {m}</span>
                        <span className="text-xs">{c ? `${moeda(c.total)} · junta` : "livre"}</span>
                        {c?.nome && <span className="w-full truncate text-[11px]">{c.nome}</span>}
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
            {comNome.length > 0 && (
              <section className="grid gap-2">
                <p className="text-sm font-semibold text-verde">Comandas com nome (abertas)</p>
                <div className="flex flex-wrap gap-2">
                  {comNome.map((c) => (
                    <Button key={c.id} variant="contorno" size="sm" disabled={enviando} onClick={() => void virar({ comanda: c })}>
                      {c.nome} · {moeda(c.total)}
                    </Button>
                  ))}
                </div>
              </section>
            )}
            <form
              className="grid gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (nome.trim().length >= 2) void virar({ nome: nome.trim() });
              }}
            >
              <p className="text-sm font-semibold text-verde">Nova comanda com nome</p>
              <div className="flex gap-2">
                <Input aria-label="Nome da comanda" maxLength={60} value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Balcão, João" className="min-w-0 flex-1" />
                <Button type="submit" disabled={enviando || nome.trim().length < 2}>
                  <Plus className="size-4" /> Abrir
                </Button>
              </div>
            </form>
          </>
        )}
        {erro && <Aviso tom="erro">{erro}</Aviso>}
      </div>
    </Dialogo>
  );
}
