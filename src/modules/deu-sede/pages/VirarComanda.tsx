import { useState } from "react";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { carrinhoParaComanda, comandasComAlgo, ordenarMesas, rotuloComanda, type Comanda, type ListaComandas, vaziaDaMesa } from "@/modules/deu-sede/domain/comandas";
import type { ItemCarrinho } from "@/modules/deu-sede/domain/pdv";
import { useSenha } from "@/modules/deu-sede/senha";
import { cn } from "@/lib/utils";

// VENDA VIRA COMANDA: os itens do carrinho do PDV vão para uma MESA LIVRE
// (não junta com comanda já aberta). Usa as funções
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
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const { itens, semPreco } = carrinhoParaComanda(carrinho);
  // comanda vazia (sem produto e sem valor pago) não ocupa a mesa
  const todas = lista.dados?.comandas ?? [];
  const abertas = comandasComAlgo(todas);
  const porMesa = new Map(abertas.filter((c) => c.mesa).map((c) => [c.mesa as number, c]));
  const qtdMesas = Number(lista.dados?.qtd_mesas ?? 0);

  async function virar(mesa: number) {
    if (!itens.length) return setErro("Nenhum item com preço para levar.");
    setErro(null);
    setEnviando(true);
    try {
      // mesa com comanda vazia: usa a mesma; senão abre a comanda NOVA na mesa livre
      // (se outro aparelho ocupou a mesa agora, o banco avisa)
      const c = vaziaDaMesa(todas, mesa) ?? (await executar<Comanda>("comanda_abrir", { mesa, quem: operador?.nome, chave_idempotencia: crypto.randomUUID() }));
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
          Escolha uma mesa livre: os {itens.length} {itens.length === 1 ? "item vai" : "itens vão"} para uma comanda nova nessa mesa e o carrinho fica vazio. Mesa ocupada não recebe (não junta comandas).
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
            {qtdMesas === 0 && <Aviso tom="atencao">Nenhuma mesa cadastrada. Coloque mesas na aba Comandas (“Quantas mesas”).</Aviso>}
            {qtdMesas > 0 && (
              <section className="grid gap-2">
                <p className="text-sm font-semibold text-verde">Mesa livre</p>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {ordenarMesas(qtdMesas, lista.dados?.ordem_mesas).map((m) => {
                    const c = porMesa.get(m);
                    return (
                      <button
                        key={m}
                        type="button"
                        disabled={enviando || !!c}
                        aria-label={c ? `Mesa ${m} ocupada` : `Mesa ${m} livre`}
                        onClick={() => !c && void virar(m)}
                        className={cn(
                          "flex min-h-16 min-w-0 flex-col items-center justify-center rounded-xl border p-1.5 text-center",
                          c ? "cursor-not-allowed border-linha bg-offwhite text-texto-suave opacity-60" : "border-verde bg-superficie text-verde hover:bg-verde hover:text-creme disabled:opacity-50",
                        )}
                      >
                        <span className="font-black">Mesa {m}</span>
                        <span className="text-xs">{c ? "ocupada" : "livre"}</span>
                        {c?.nome && (
                          <span className="line-clamp-2 w-full text-[11px] leading-tight break-words" title={c.nome}>
                            {c.nome}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
            {qtdMesas > 0 && qtdMesas === porMesa.size && <Aviso tom="atencao">Todas as mesas estão ocupadas. Libere uma mesa ou aumente a quantidade de mesas na aba Comandas.</Aviso>}
          </>
        )}
        {erro && <Aviso tom="erro">{erro}</Aviso>}
      </div>
    </Dialogo>
  );
}
