import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Check, Flame, Minus, Plus, ShoppingBag, Trash2, X } from "lucide-react";
import { CenaBrasa, DesenhoProduto, IconeChama, type Desenho } from "@/modules/braseiro/ilustracoes";
import "@/modules/braseiro/braseiro.css";

// BRASEIRO — aba nova, com visual próprio (preto e vermelho).
// DEMONSTRAÇÃO: o cardápio e os pedidos ficam só nesta tela (nada é
// gravado no banco). Depois da aprovação do visual e do fluxo, ganha
// banco próprio, sem mexer no ADM - DEU SEDE!, no PDV nem no Calendário.

type Categoria = "espetinhos" | "acompanhamentos" | "bebidas" | "combos";

interface ItemCardapio {
  id: string;
  nome: string;
  descricao: string;
  preco: number;
  categoria: Categoria;
  desenho: Desenho;
  /** para testar: produto que acabou (aparece, mas não dá para pedir) */
  esgotado?: boolean;
}

const CATEGORIAS: { valor: Categoria | "todos"; rotulo: string }[] = [
  { valor: "todos", rotulo: "Todos" },
  { valor: "espetinhos", rotulo: "Espetinhos" },
  { valor: "acompanhamentos", rotulo: "Acompanhamentos" },
  { valor: "bebidas", rotulo: "Bebidas" },
  { valor: "combos", rotulo: "Combos" },
];

// PRODUTOS DE TESTE (ainda não é o cardápio de verdade): nomes e preços
// só para experimentar o fluxo. Trocar quando o cardápio existir.
const CARDAPIO: ItemCardapio[] = [
  // espetinhos
  { id: "carne", nome: "Espetinho de carne", descricao: "Alcatra temperada no sal grosso", preco: 9, categoria: "espetinhos", desenho: "carne" },
  { id: "frango", nome: "Espetinho de frango", descricao: "Peito de frango com tempero da casa", preco: 7, categoria: "espetinhos", desenho: "frango" },
  { id: "linguica", nome: "Linguiça toscana", descricao: "Linguiça artesanal na brasa", preco: 7, categoria: "espetinhos", desenho: "linguica" },
  { id: "coracao", nome: "Coraçãozinho", descricao: "Coração de frango no alho", preco: 8, categoria: "espetinhos", desenho: "coracao" },
  { id: "queijo", nome: "Queijo coalho", descricao: "Com mel de engenho ou orégano", preco: 8, categoria: "espetinhos", desenho: "queijo" },
  { id: "kafta", nome: "Kafta", descricao: "Carne moída com hortelã", preco: 9, categoria: "espetinhos", desenho: "kafta", esgotado: true },
  { id: "misto", nome: "Espetinho misto", descricao: "Carne, frango e linguiça", preco: 10, categoria: "espetinhos", desenho: "misto" },
  { id: "pao", nome: "Pão de alho", descricao: "Cremoso, dourado na grelha", preco: 6, categoria: "espetinhos", desenho: "pao" },
  { id: "picanha", nome: "Espetinho de picanha", descricao: "Picanha com a gordurinha", preco: 14, categoria: "espetinhos", desenho: "carne" },
  { id: "medalhao", nome: "Medalhão de frango", descricao: "Frango enrolado no bacon", preco: 10, categoria: "espetinhos", desenho: "frango" },
  // acompanhamentos
  { id: "farofa", nome: "Farofa da casa", descricao: "Farofa de bacon, porção individual", preco: 5, categoria: "acompanhamentos", desenho: "farofa" },
  { id: "vinagrete", nome: "Vinagrete", descricao: "Tomate, cebola e cheiro-verde", preco: 5, categoria: "acompanhamentos", desenho: "vinagrete" },
  { id: "mandioca", nome: "Mandioca frita", descricao: "Porção para 2 pessoas", preco: 14, categoria: "acompanhamentos", desenho: "mandioca" },
  { id: "arroz", nome: "Arroz branco", descricao: "Porção individual", preco: 6, categoria: "acompanhamentos", desenho: "arroz" },
  { id: "tropeiro", nome: "Feijão tropeiro", descricao: "Com linguiça e couve", preco: 10, categoria: "acompanhamentos", desenho: "tropeiro" },
  // bebidas
  { id: "refri", nome: "Refrigerante lata", descricao: "Cola 350 ml, bem gelado", preco: 6, categoria: "bebidas", desenho: "lata-refri" },
  { id: "guarana", nome: "Guaraná lata", descricao: "350 ml", preco: 6, categoria: "bebidas", desenho: "lata-guarana" },
  { id: "cerveja-lata", nome: "Cerveja lata", descricao: "350 ml", preco: 6, categoria: "bebidas", desenho: "lata-cerveja" },
  { id: "cerveja-600", nome: "Cerveja 600 ml", descricao: "Garrafa, trincando", preco: 13, categoria: "bebidas", desenho: "garrafa-cerveja" },
  { id: "agua", nome: "Água mineral", descricao: "500 ml, com ou sem gás", preco: 4, categoria: "bebidas", desenho: "agua", esgotado: true },
  // combos
  { id: "combo-1", nome: "Combo individual", descricao: "2 espetinhos + farofa + refrigerante", preco: 25, categoria: "combos", desenho: "combo" },
  { id: "combo-2", nome: "Combo casal", descricao: "5 espetinhos + mandioca + 2 latas", preco: 59, categoria: "combos", desenho: "combo" },
  { id: "combo-3", nome: "Combo galera", descricao: "12 espetinhos + 2 acompanhamentos + 4 latas", preco: 129, categoria: "combos", desenho: "combo" },
];

type Aba = "cardapio" | "pedido" | "brasa";
type Etapa = "assando" | "pronto" | "entregue";
interface Comanda {
  numero: number;
  itens: { item: ItemCardapio; qtd: number }[];
  total: number;
  forma: string;
  etapa: Etapa;
  hora: string;
}

const real = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);

// Formas de pagamento, nesta ordem. O PIX usa o mesmo QR code do PDV
// (public/pix-qrcode.png).
const FORMAS = ["Dinheiro", "Cartão", "Pix"] as const;
const QR_PIX = "/pix-qrcode.png";
const ETAPA: Record<Etapa, { rotulo: string; cor: string }> = {
  assando: { rotulo: "Na brasa", cor: "bg-[var(--brs-brasa)] text-black" },
  pronto: { rotulo: "Pronto", cor: "bg-[var(--brs-vermelho)] text-white" },
  entregue: { rotulo: "Entregue", cor: "bg-[var(--brs-carvao-2)] text-[var(--brs-suave)]" },
};

export function BraseiroPage() {
  const [aba, setAba] = useState<Aba>("cardapio");
  const [carrinho, setCarrinho] = useState<Record<string, number>>({});
  const [forma, setForma] = useState<string>(FORMAS[0]);
  const [pixGrande, setPixGrande] = useState(false);
  const [comandas, setComandas] = useState<Comanda[]>([]);
  const [aviso, setAviso] = useState<string | null>(null);
  const [categoria, setCategoria] = useState<Categoria | "todos">("todos");
  const visiveis = CARDAPIO.filter((i) => categoria === "todos" || i.categoria === categoria);

  const itensPedido = useMemo(
    () => CARDAPIO.filter((i) => carrinho[i.id]).map((item) => ({ item, qtd: carrinho[item.id] })),
    [carrinho],
  );
  const total = itensPedido.reduce((s, x) => s + x.item.preco * x.qtd, 0);
  const qtdPedido = itensPedido.reduce((s, x) => s + x.qtd, 0);
  const naBrasa = comandas.filter((c) => c.etapa !== "entregue").length;

  const mudar = (id: string, delta: number) =>
    setCarrinho((c) => {
      const n = Math.max(0, (c[id] ?? 0) + delta);
      const novo = { ...c };
      if (n) novo[id] = n;
      else delete novo[id];
      return novo;
    });

  function mandarPraBrasa() {
    if (!itensPedido.length) return;
    const numero = (comandas[0]?.numero ?? 0) + 1;
    setComandas((cs) => [
      { numero, itens: itensPedido, total, forma, etapa: "assando", hora: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) },
      ...cs,
    ]);
    setCarrinho({});
    setAviso(`Comanda #${String(numero).padStart(3, "0")} foi pra brasa!`);
    setAba("brasa");
    setTimeout(() => setAviso(null), 3000);
  }
  const avancar = (numero: number) =>
    setComandas((cs) => cs.map((c) => (c.numero === numero ? { ...c, etapa: c.etapa === "assando" ? "pronto" : "entregue" } : c)));

  return (
    <div className="braseiro">
      {/* cabeçalho */}
      <header className="sticky top-0 z-30 border-b border-[var(--brs-linha)] bg-[var(--brs-preto)]/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <Link to="/calendarios" aria-label="Voltar" className="flex size-10 shrink-0 items-center justify-center rounded-xl text-[var(--brs-suave)] hover:bg-[var(--brs-carvao-2)] hover:text-white">
            <ArrowLeft className="size-5" />
          </Link>
          <IconeChama className="h-9 w-8 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-2xl leading-none font-black tracking-[0.2em] text-[var(--brs-vermelho)] sm:text-3xl">BRASEIRO</p>
            <p className="mt-1 text-xs tracking-wide text-[var(--brs-suave)] uppercase">Espetinhos na brasa</p>
          </div>
          <span className="hidden rounded-full border border-[var(--brs-chama)]/50 px-3 py-1 text-xs font-semibold text-[var(--brs-chama)] sm:inline">Demonstração</span>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2" aria-label="Seções do BRASEIRO">
          {(
            [
              ["cardapio", "Cardápio", null],
              ["pedido", "Pedido", qtdPedido],
              ["brasa", "Na brasa", naBrasa],
            ] as [Aba, string, number | null][]
          ).map(([v, rotulo, n]) => (
            <button
              key={v}
              type="button"
              onClick={() => setAba(v)}
              aria-pressed={aba === v}
              className={`flex h-10 shrink-0 items-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors ${
                aba === v ? "bg-[var(--brs-vermelho)] text-white" : "text-[var(--brs-suave)] hover:bg-[var(--brs-carvao-2)] hover:text-white"
              }`}
            >
              {rotulo}
              {!!n && <span className="rounded-full bg-black/40 px-2 text-xs">{n}</span>}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-4 pt-4 pb-28">
        {aviso && (
          <div role="status" className="mb-4 flex items-center gap-2 rounded-xl border border-[var(--brs-brasa)]/50 bg-[var(--brs-brasa)]/10 px-4 py-3 text-sm font-semibold text-[var(--brs-chama)]">
            <Flame className="size-4" /> {aviso}
          </div>
        )}

        {aba === "cardapio" && (
          <>
            {/* destaque com a brasa acesa */}
            <section className="relative overflow-hidden rounded-2xl border border-[var(--brs-linha)]">
              <CenaBrasa className="mx-auto block h-auto max-h-[440px] w-full" />
              <div className="absolute inset-x-0 top-0 bg-gradient-to-b from-black/80 to-transparent p-4 sm:p-6">
                <p className="text-xs font-semibold tracking-[0.3em] text-[var(--brs-chama)] uppercase">Brasa acesa</p>
                <h1 className="mt-1 text-2xl font-black text-white sm:text-4xl">
                  Churrasquinho <span className="text-[var(--brs-vermelho)]">no ponto</span>
                </h1>
              </div>
            </section>

            <div className="mt-6 mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-bold text-white">Cardápio</h2>
              <span className="text-xs text-[var(--brs-suave)]">Produtos de teste · {CARDAPIO.length} itens</span>
            </div>
            <div className="mb-3 flex gap-2 overflow-x-auto pb-1" role="radiogroup" aria-label="Categoria">
              {CATEGORIAS.map((c) => (
                <button
                  key={c.valor}
                  type="button"
                  role="radio"
                  aria-checked={categoria === c.valor}
                  onClick={() => setCategoria(c.valor)}
                  className={`h-9 shrink-0 rounded-full border px-4 text-sm font-semibold ${
                    categoria === c.valor ? "border-[var(--brs-vermelho)] bg-[var(--brs-vermelho)] text-white" : "border-[var(--brs-linha)] text-[var(--brs-suave)] hover:text-white"
                  }`}
                >
                  {c.rotulo}
                </button>
              ))}
            </div>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {visiveis.map((i) => {
                const n = carrinho[i.id] ?? 0;
                return (
                  <li key={i.id} className={`relative flex flex-col rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] p-3 transition-colors ${i.esgotado ? "opacity-55" : "hover:border-[var(--brs-vermelho)]/70"}`}>
                    {i.esgotado && (
                      <span className="absolute top-3 right-3 z-10 rounded-full bg-[var(--brs-preto)] px-2.5 py-1 text-xs font-bold tracking-wide text-[var(--brs-vermelho)] uppercase ring-1 ring-[var(--brs-vermelho)]">
                        Esgotado
                      </span>
                    )}
                    <div className="flex h-24 items-center justify-center rounded-xl bg-[radial-gradient(ellipse_at_bottom,rgba(215,38,30,0.35),transparent_70%)]">
                      <DesenhoProduto desenho={i.desenho} className="h-auto w-[85%]" />
                    </div>
                    <p className="mt-2 font-bold text-white">{i.nome}</p>
                    <p className="text-sm text-[var(--brs-suave)]">{i.descricao}</p>
                    <div className="mt-auto flex items-center justify-between gap-2 pt-3">
                      <span className="text-xl font-black text-[var(--brs-chama)] tabular-nums">{real(i.preco)}</span>
                      {i.esgotado ? (
                        <span className="text-sm font-semibold text-[var(--brs-suave)]">Acabou por hoje</span>
                      ) : n === 0 ? (
                        <button type="button" onClick={() => mudar(i.id, 1)} className="flex h-10 items-center gap-1.5 rounded-xl bg-[var(--brs-vermelho)] px-4 text-sm font-bold text-white hover:bg-[var(--brs-vermelho-escuro)]">
                          <Plus className="size-4" /> Adicionar
                        </button>
                      ) : (
                        <Quantidade n={n} aoMudar={(d) => mudar(i.id, d)} nome={i.nome} />
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        {aba === "pedido" && (
          <section className="mx-auto max-w-2xl">
            <h2 className="mb-3 text-lg font-bold text-white">Pedido</h2>
            {!itensPedido.length ? (
              <Vazio texto="Nenhum espetinho no pedido ainda." acao={() => setAba("cardapio")} rotuloAcao="Ver cardápio" />
            ) : (
              <div className="rounded-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)]">
                <ul className="divide-y divide-[var(--brs-linha)]">
                  {itensPedido.map(({ item, qtd }) => (
                    <li key={item.id} className="flex flex-wrap items-center gap-3 p-3">
                      <DesenhoProduto desenho={item.desenho} className="h-auto w-20 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-white">{item.nome}</p>
                        <p className="text-sm text-[var(--brs-suave)]">{real(item.preco)} cada</p>
                      </div>
                      <Quantidade n={qtd} aoMudar={(d) => mudar(item.id, d)} nome={item.nome} />
                      <span className="w-20 text-right font-bold text-white tabular-nums">{real(item.preco * qtd)}</span>
                      <button type="button" aria-label={`Tirar ${item.nome}`} onClick={() => mudar(item.id, -qtd)} className="flex size-9 items-center justify-center rounded-lg text-[var(--brs-suave)] hover:text-[var(--brs-vermelho)]">
                        <Trash2 className="size-4" />
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="border-t border-[var(--brs-linha)] p-4">
                  <p className="mb-2 text-sm text-[var(--brs-suave)]">Pagamento</p>
                  <div className="mb-4 grid grid-cols-3 gap-2">
                    {FORMAS.map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setForma(f)}
                        aria-pressed={forma === f}
                        className={`h-11 rounded-xl border text-sm font-semibold ${forma === f ? "border-[var(--brs-vermelho)] bg-[var(--brs-vermelho)]/15 text-white" : "border-[var(--brs-linha)] text-[var(--brs-suave)]"}`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                  {/* PIX: o mesmo QR code do PDV, para o cliente ler */}
                  {forma === "Pix" && (
                    <div className="mb-4 flex items-center gap-3 rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-preto)] p-3">
                      <span className="shrink-0 rounded-lg bg-white p-1.5">
                        <img src={QR_PIX} alt="QR code do PIX" width={400} height={400} className="size-28 sm:size-32" />
                      </span>
                      <div className="flex min-w-0 flex-col gap-1 text-sm">
                        <p className="font-bold text-white">Pague com PIX</p>
                        <p className="text-[var(--brs-suave)]">
                          Leia o QR code e pague <strong className="text-[var(--brs-chama)] tabular-nums">{real(total)}</strong>.
                        </p>
                        <button type="button" onClick={() => setPixGrande(true)} className="self-start text-sm font-semibold text-[var(--brs-chama)] underline">
                          Mostrar grande
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="flex items-baseline justify-between text-2xl font-black text-white">
                    <span>Total</span>
                    <span className="text-[var(--brs-chama)] tabular-nums">{real(total)}</span>
                  </div>
                  <button type="button" onClick={mandarPraBrasa} className="mt-4 flex h-13 w-full items-center justify-center gap-2 rounded-xl bg-[var(--brs-vermelho)] text-lg font-black text-white hover:bg-[var(--brs-vermelho-escuro)]">
                    <Flame className="size-5" /> Mandar pra brasa
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {aba === "brasa" && (
          <section>
            <h2 className="mb-3 text-lg font-bold text-white">Na brasa</h2>
            {!comandas.length ? (
              <Vazio texto="Nenhuma comanda na brasa." acao={() => setAba("cardapio")} rotuloAcao="Fazer pedido" />
            ) : (
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {comandas.map((c) => (
                  <li key={c.numero} className={`rounded-2xl border bg-[var(--brs-carvao)] p-4 ${c.etapa === "assando" ? "border-[var(--brs-brasa)]/60" : c.etapa === "pronto" ? "border-[var(--brs-vermelho)]" : "border-[var(--brs-linha)] opacity-60"}`}>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xl font-black text-white">#{String(c.numero).padStart(3, "0")}</p>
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
      </main>

      {/* atalho fixo do pedido (celular e computador) */}
      {aba === "cardapio" && qtdPedido > 0 && (
        <button
          type="button"
          onClick={() => setAba("pedido")}
          className="fixed inset-x-4 bottom-4 z-30 mx-auto flex h-14 max-w-md items-center justify-between rounded-2xl bg-[var(--brs-vermelho)] px-5 font-bold text-white shadow-[0_8px_30px_rgba(215,38,30,0.45)]"
        >
          <span className="flex items-center gap-2">
            <ShoppingBag className="size-5" /> Ver pedido ({qtdPedido})
          </span>
          <span className="tabular-nums">{real(total)}</span>
        </button>
      )}

      {pixGrande && <PixGrande total={total} aoFechar={() => setPixGrande(false)} />}
    </div>
  );
}

// QR code do PIX em tela cheia, para o cliente ler de perto.
function PixGrande({ total, aoFechar }: { total: number; aoFechar: () => void }) {
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => e.key === "Escape" && aoFechar();
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [aoFechar]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Pague com PIX">
      <button type="button" className="absolute inset-0 bg-black/75" aria-label="Fechar" onClick={aoFechar} />
      <div className="relative flex w-full flex-col items-center gap-3 rounded-t-2xl border border-[var(--brs-linha)] bg-[var(--brs-carvao)] px-5 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-center sm:max-w-md sm:rounded-2xl">
        <div className="flex w-full items-center justify-between">
          <p className="text-lg font-black text-white">Pague com PIX</p>
          <button type="button" onClick={aoFechar} aria-label="Fechar" className="flex size-10 items-center justify-center rounded-xl text-[var(--brs-suave)] hover:bg-[var(--brs-carvao-2)] hover:text-white">
            <X className="size-5" />
          </button>
        </div>
        <span className="rounded-2xl bg-white p-3">
          <img src={QR_PIX} alt="QR code do PIX" width={400} height={400} className="size-[min(72vw,20rem)]" />
        </span>
        <p className="text-[var(--brs-suave)]">Leia o QR code no app do banco e pague:</p>
        <p className="text-3xl font-black text-[var(--brs-chama)] tabular-nums">{real(total)}</p>
      </div>
    </div>
  );
}

function Quantidade({ n, aoMudar, nome }: { n: number; aoMudar: (d: number) => void; nome: string }) {
  return (
    <div className="flex items-center rounded-xl border border-[var(--brs-linha)] bg-[var(--brs-preto)]">
      <button type="button" aria-label={`Menos ${nome}`} onClick={() => aoMudar(-1)} className="flex size-10 items-center justify-center text-white">
        <Minus className="size-4" />
      </button>
      <span className="w-8 text-center font-bold text-white tabular-nums">{n}</span>
      <button type="button" aria-label={`Mais ${nome}`} onClick={() => aoMudar(1)} className="flex size-10 items-center justify-center text-[var(--brs-vermelho)]">
        <Plus className="size-4" />
      </button>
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
