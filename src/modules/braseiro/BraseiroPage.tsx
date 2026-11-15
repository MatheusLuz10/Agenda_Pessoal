import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Check, Flame, Lock, ShoppingBag } from "lucide-react";
import { IconeChama } from "@/modules/braseiro/ilustracoes";
import { real, type ItemCardapio } from "@/modules/braseiro/cardapio";
import { BraseiroPdv, type VendaFeita } from "@/modules/braseiro/BraseiroPdv";
import { GerenciarCardapio } from "@/modules/braseiro/GerenciarCardapio";
import { BraseiroControle } from "@/modules/braseiro/BraseiroControle";
import { useConsulta } from "@/modules/deu-sede/data/cliente";
import { useSenha } from "@/modules/deu-sede/senha";
import "@/modules/braseiro/braseiro.css";

// BRASEIRO — aba com visual próprio (preto e vermelho).
// A venda é feita pelo PDV do churrasquinho (BraseiroPdv, igual ao PDV da
// DEU SEDE!): espetinhos e acompanhamentos ficam no Braseiro; as bebidas
// vêm do estoque da DEU SEDE! e o valor delas vai para lá (migração 0031).
// O cardápio é gerenciado na aba "Gerenciar", que pede a senha do ADM.
// As comandas (pedidos na brasa) ficam só nesta tela.

type Aba = "pdv" | "brasa" | "gerenciar" | "controle";
type Etapa = "assando" | "pronto" | "entregue";
interface Comanda {
  numero: number;
  itens: { item: ItemCardapio; qtd: number }[];
  total: number;
  forma: string;
  etapa: Etapa;
  hora: string;
}

const ETAPA: Record<Etapa, { rotulo: string; cor: string }> = {
  assando: { rotulo: "Na brasa", cor: "bg-[var(--brs-brasa)] text-black" },
  pronto: { rotulo: "Pronto", cor: "bg-[var(--brs-vermelho)] text-white" },
  entregue: { rotulo: "Entregue", cor: "bg-[var(--brs-carvao-2)] text-[var(--brs-suave)]" },
};

export function BraseiroPage() {
  const [aba, setAba] = useState<Aba>("pdv");
  const [comandas, setComandas] = useState<Comanda[]>([]);
  const [aviso, setAviso] = useState<string | null>(null);
  const { dados: dadosCardapio, erro: erroCardapio } = useConsulta<ItemCardapio[]>("braseiro_cardapio");
  const cardapio = useMemo(() => (dadosCardapio ?? []).map((i) => ({ ...i, preco: Number(i.preco) })), [dadosCardapio]);
  const { pedirSenha, liberada } = useSenha();
  const naBrasa = comandas.filter((c) => c.etapa !== "entregue").length;

  // venda com churrasquinho: a comanda vai para "Na brasa"
  function aoVender(v: VendaFeita) {
    const numero = v.numero ?? -Date.now(); // sem internet: número sai depois
    setComandas((cs) => [
      { numero, itens: v.itens, total: v.total, forma: v.forma, etapa: "assando", hora: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) },
      ...cs.filter((c) => c.numero !== numero),
    ]);
    setAviso(v.numero !== null ? `Comanda #${String(v.numero).padStart(3, "0")} foi pra brasa!` : "Comanda foi pra brasa (sem internet: o número sai quando enviar).");
    setTimeout(() => setAviso(null), 4000);
  }
  async function abrirGerenciar() {
    if (await pedirSenha("braseiro")) setAba("gerenciar");
  }
  async function abrirControle() {
    if (await pedirSenha("braseiro")) setAba("controle");
  }
  const avancar = (numero: number) =>
    setComandas((cs) => cs.map((c) => (c.numero === numero ? { ...c, etapa: c.etapa === "assando" ? "pronto" : "entregue" } : c)));

  return (
    <div className={`braseiro ${aba === "pdv" ? "braseiro-pdv-shell" : ""}`}>
      {/* cabeçalho */}
      <header className="sticky top-0 z-30 border-b border-[var(--brs-linha)] bg-[var(--brs-preto)]/95 backdrop-blur">
        <div className={`mx-auto flex items-center gap-3 px-4 py-3 ${aba === "pdv" ? "w-full max-w-none" : "max-w-6xl"}`}>
          <Link to="/" aria-label="Voltar" className="flex size-10 shrink-0 items-center justify-center rounded-xl text-[var(--brs-suave)] hover:bg-[var(--brs-carvao-2)] hover:text-white">
            <ArrowLeft className="size-5" />
          </Link>
          <IconeChama className="h-9 w-8 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-2xl leading-none font-black tracking-[0.2em] text-[var(--brs-vermelho)] sm:text-3xl">BRASEIRO</p>
            <p className="mt-1 text-xs tracking-wide text-[var(--brs-suave)] uppercase">Espetinhos na brasa</p>
          </div>
        </div>
        <nav className={`mx-auto flex gap-1 overflow-x-auto px-4 pb-2 ${aba === "pdv" ? "w-full max-w-none" : "max-w-6xl"}`} aria-label="Seções do BRASEIRO">
          {(
            [
              ["pdv", "PDV", null],
              ["brasa", "Na brasa", naBrasa],
              ["gerenciar", "Gerenciar", null],
              ["controle", "Controle", null],
            ] as [Aba, string, number | null][]
          ).map(([v, rotulo, n]) => (
            <button
              key={v}
              type="button"
              onClick={() => (v === "gerenciar" ? void abrirGerenciar() : v === "controle" ? void abrirControle() : setAba(v))}
              aria-pressed={aba === v}
              className={`flex h-10 shrink-0 items-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors ${
                aba === v ? "bg-[var(--brs-vermelho)] text-white" : "text-[var(--brs-suave)] hover:bg-[var(--brs-carvao-2)] hover:text-white"
              }`}
            >
              {(v === "gerenciar" || v === "controle") && <Lock className="size-3.5" />}
              {rotulo}
              {!!n && <span className="rounded-full bg-black/40 px-2 text-xs">{n}</span>}
            </button>
          ))}
        </nav>
      </header>

      <main className={`mx-auto px-4 pt-4 ${aba === "pdv" ? "braseiro-pdv-main w-full max-w-none" : "max-w-6xl pb-28"}`}>
        {aviso && (
          <div role="status" className={`${aba === "pdv" ? "absolute top-2 right-4 left-4 z-20" : "mb-4"} flex items-center gap-2 rounded-xl border border-[var(--brs-brasa)]/50 bg-[var(--brs-brasa)]/10 px-4 py-3 text-sm font-semibold text-[var(--brs-chama)]`}>
            <Flame className="size-4" /> {aviso}
          </div>
        )}

        {aba === "pdv" &&
          (erroCardapio ? (
            <p role="alert" className="mb-3 rounded-xl border border-[var(--brs-vermelho)]/60 bg-[var(--brs-vermelho)]/10 px-4 py-3 text-sm font-semibold text-white">{erroCardapio}</p>
          ) : !dadosCardapio ? (
            <p className="py-8 text-center text-[var(--brs-suave)]">Carregando o PDV…</p>
          ) : (
            <BraseiroPdv cardapio={cardapio} aoVender={aoVender} />
          ))}

        {aba === "brasa" && (
          <section>
            <h2 className="mb-3 text-lg font-bold text-white">Na brasa</h2>
            {!comandas.length ? (
              <Vazio texto="Nenhuma comanda na brasa." acao={() => setAba("pdv")} rotuloAcao="Abrir o PDV" />
            ) : (
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {comandas.map((c) => (
                  <li key={c.numero} className={`rounded-2xl border bg-[var(--brs-carvao)] p-4 ${c.etapa === "assando" ? "border-[var(--brs-brasa)]/60" : c.etapa === "pronto" ? "border-[var(--brs-vermelho)]" : "border-[var(--brs-linha)] opacity-60"}`}>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xl font-black text-white">{c.numero > 0 ? `#${String(c.numero).padStart(3, "0")}` : "Sem número"}</p>
                      <span className={`rounded-full px-3 py-1 text-xs font-bold ${ETAPA[c.etapa].cor}`}>{ETAPA[c.etapa].rotulo}</span>
                    </div>
                    <p className="text-xs text-[var(--brs-suave)]">
                      {c.hora} · {c.forma} · {real(c.total)}
                    </p>
                    <ul className="mt-3 flex flex-col gap-1 text-sm">
                      {c.itens.map(({ item, qtd }) => (
                        <li key={item.id} className="flex justify-between gap-2 text-white">
                          <span>{item.nome}</span>
                          <span className="font-bold text-[var(--brs-chama)]">× {qtd}</span>
                        </li>
                      ))}
                    </ul>
                    {c.etapa !== "entregue" && (
                      <button type="button" onClick={() => avancar(c.numero)} className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[var(--brs-vermelho)] text-sm font-bold text-white hover:bg-[var(--brs-vermelho)]">
                        {c.etapa === "assando" ? (
                          <>
                            <Check className="size-4" /> Marcar pronto
                          </>
                        ) : (
                          <>
                            <ShoppingBag className="size-4" /> Entregar
                          </>
                        )}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        {aba === "gerenciar" &&
          (liberada("braseiro") ? (
            <GerenciarCardapio itens={cardapio} />
          ) : (
            <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border border-[var(--brs-linha)] px-6 py-12 text-center">
              <Lock className="size-8 text-[var(--brs-chama)]" />
              <p className="text-white">O gerenciar do cardápio pede a senha do ADM.</p>
              <button type="button" onClick={() => void abrirGerenciar()} className="rounded-xl bg-[var(--brs-vermelho)] px-5 py-2.5 text-sm font-bold text-white">
                Digitar a senha
              </button>
            </div>
          ))}
        {aba === "controle" &&
          (liberada("braseiro") ? (
            <BraseiroControle itens={cardapio} />
          ) : (
            <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border border-[var(--brs-linha)] px-6 py-12 text-center">
              <Lock className="size-8 text-[var(--brs-chama)]" />
              <p className="text-white">O controle do Braseiro pede a senha do ADM.</p>
              <button type="button" onClick={() => void abrirControle()} className="rounded-xl bg-[var(--brs-vermelho)] px-5 py-2.5 text-sm font-bold text-white">Digitar a senha</button>
            </div>
          ))}
      </main>

    </div>
  );
}

function Vazio({ texto, acao, rotuloAcao }: { texto: string; acao: () => void; rotuloAcao: string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-[var(--brs-linha)] px-6 py-12 text-center">
      <IconeChama className="h-12 w-10 opacity-80" />
      <p className="text-[var(--brs-suave)]">{texto}</p>
      <button type="button" onClick={acao} className="rounded-xl bg-[var(--brs-vermelho)] px-5 py-2.5 text-sm font-bold text-white">
        {rotuloAcao}
      </button>
    </div>
  );
}
