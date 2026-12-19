import { useMemo, useState } from "react";
import { ArrowLeft, Ban, Check, HandCoins, Minus, Pencil, Plus, Receipt, Settings2, Trash2, Users, X } from "lucide-react";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Confirmar, Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { Campo, Input } from "@/modules/deu-sede/components/ui/input";
import { executar, useAoVivo, useConsulta } from "@/modules/deu-sede/data/cliente";
import type { ProdutoPdv } from "@/modules/deu-sede/data/tipos";
import { agruparItensComanda, linhasPromocaoComanda, rotuloComanda, separarParte, type Comanda, type ItemComanda, type ListaComandas } from "@/modules/deu-sede/domain/comandas";
import { dataHoraBR, moeda, numero } from "@/modules/deu-sede/domain/formatos";
import { precoTabela } from "@/modules/deu-sede/domain/pdv";
import { useSenha } from "@/modules/deu-sede/senha";
import { cn } from "@/lib/utils";
import { BuscaProdutoPdv } from "@/modules/deu-sede/components/BuscaProdutoPdv";
import { semEnterNosBotoes } from "@/modules/deu-sede/domain/semEnterNosBotoes";
import { ItemOutroDialogo } from "@/modules/deu-sede/components/ItemOutroDialogo";
import { aplicarPromocoes, descreverPromocao, precoItem, soCarteira, type ItemCarrinho, type PromocaoProduto } from "@/modules/deu-sede/domain/pdv";

// Promoção por produto (0083): o total da comanda já mostra o desconto
// ("3 Brahma por R$ 10"). Os itens ficam como foram lançados; o desconto
// entra sozinho quando a comanda é recebida no PDV.
function usePromocoes() {
  const promocoes = useConsulta<PromocaoProduto[]>("listar_promocoes_produto", { so_ativos: true });
  const produtos = useConsulta<ProdutoPdv[]>("pdv_produtos");
  const lista = Array.isArray(promocoes.dados) ? promocoes.dados : [];
  const prods = Array.isArray(produtos.dados) ? produtos.dados : [];
  return {
    promocoes: lista,
    produtos: produtos.dados,
    calcular(c: Comanda) {
      const aplicadas = lista.length && prods.length ? aplicarPromocoes(linhasPromocaoComanda(c, prods), lista) : [];
      const desconto = Math.min(Number(c.total), Math.round(aplicadas.reduce((s, x) => s + x.valor, 0) * 100) / 100);
      return { aplicadas, desconto, total: Math.round((Number(c.total) - desconto) * 100) / 100 };
    },
  };
}

// COMANDAS POR MESA (0072): mesas numeradas e comandas com nome livre.
// Lançar itens não mexe no estoque nem no caixa; "Fechar e receber" leva os
// itens para o PDV, e a comanda fecha quando a venda for concluída.

type Parte = ReturnType<typeof separarParte>;

export function ComandasPainel({ aoReceber }: { aoReceber: (c: Comanda, parte?: Parte) => void }) {
  const lista = useConsulta<ListaComandas>("comandas_listar", {});
  // ao vivo: o que outro aparelho lança aparece aqui na hora (e confere a cada 5 s)
  useAoVivo("comandas", 5);
  const { operador, pedirSenha } = useSenha();
  const promo = usePromocoes();
  const [abertaId, setAbertaId] = useState<string | null>(null);
  const [nomeNovo, setNomeNovo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [mesas, setMesas] = useState(false);
  const comandas = useMemo(() => (lista.dados?.comandas ?? []).filter((c) => c.status === "aberta"), [lista.dados]);
  const porMesa = useMemo(() => new Map(comandas.filter((c) => c.mesa).map((c) => [c.mesa as number, c])), [comandas]);
  const qtdMesas = Number(lista.dados?.qtd_mesas ?? 0);
  const aberta = comandas.find((c) => c.id === abertaId) ?? null;

  async function abrir(dados: { mesa?: number; nome?: string }) {
    setErro(null);
    try {
      const c = await executar<Comanda>("comanda_abrir", { ...dados, quem: operador?.nome, chave_idempotencia: crypto.randomUUID() });
      setNomeNovo("");
      setAbertaId(c.id);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  if (lista.erro && !lista.dados) return <Aviso tom="erro">{lista.erro}</Aviso>;
  if (!lista.dados) return <Carregando />;

  if (aberta) return <ComandaAberta comanda={aberta} aoVoltar={() => setAbertaId(null)} aoReceber={(parte) => aoReceber(aberta, parte)} />;

  return (
    <div className="mx-auto grid max-w-6xl gap-5">
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <section className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-verde">Mesas</h2>
          <button type="button" className="flex items-center gap-1.5 text-sm font-medium text-marrom underline" onClick={async () => (await pedirSenha("pdv_desconto")) && setMesas(true)}>
            <Settings2 className="size-4" /> Quantas mesas ({qtdMesas})
          </button>
        </div>
        {qtdMesas === 0 ? (
          <p className="text-sm text-texto-suave">Nenhuma mesa. Toque em “Quantas mesas” para colocar.</p>
        ) : (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-8">
            {Array.from({ length: qtdMesas }, (_, i) => i + 1).map((m) => {
              const c = porMesa.get(m);
              return (
                <div key={m} className="group relative grid min-w-0 grid-cols-1 hover:z-40">
                  <button
                    type="button"
                    onClick={() => (c ? setAbertaId(c.id) : void abrir({ mesa: m }))}
                    className={cn(
                      "flex min-h-20 min-w-0 flex-col items-center justify-center rounded-2xl border p-2 text-center transition-colors",
                      c ? "border-amarelo bg-amarelo/25 text-verde hover:border-verde" : "border-linha bg-superficie text-texto-suave hover:border-verde hover:text-verde",
                    )}
                  >
                    <span className="text-lg font-black">Mesa {m}</span>
                    <span className="text-xs font-medium">{c ? moeda(promo.calcular(c).total) : "livre"}</span>
                    {/* nome grande quebra em até 2 linhas e corta com "…", sem passar para a mesa do lado */}
                    {c && c.nome && (
                      <span className="line-clamp-2 w-full text-xs leading-tight break-words" title={c.nome}>
                        {c.nome}
                      </span>
                    )}
                  </button>
                  {/* passar o mouse mostra os itens da mesa sem abrir a comanda (só em aparelho com mouse) */}
                  {c && <ItensDaMesa comanda={c} total={promo.calcular(c).total} />}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="grid gap-3">
        <h2 className="text-lg font-bold text-verde">Comanda com nome</h2>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (nomeNovo.trim()) void abrir({ nome: nomeNovo.trim() });
          }}
        >
          <Input aria-label="Nome da comanda" placeholder="Ex.: Balcão, João, Entrega 2" maxLength={60} value={nomeNovo} onChange={(e) => setNomeNovo(e.target.value)} className="min-w-0 flex-1" />
          <Button type="submit" disabled={!nomeNovo.trim()}>
            <Plus className="size-4" /> Abrir
          </Button>
        </form>
        {comandas.filter((c) => !c.mesa).length > 0 && (
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {comandas
              .filter((c) => !c.mesa)
              .map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => setAbertaId(c.id)} className="flex w-full items-center gap-3 rounded-2xl border border-amarelo bg-amarelo/15 px-4 py-3 text-left">
                    <Users className="size-5 shrink-0 text-verde" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold text-verde">{c.nome}</span>
                      <span className="text-xs text-texto-suave">
                        {c.itens.length} {c.itens.length === 1 ? "item" : "itens"} · desde {dataHoraBR(c.aberta_em).slice(-5)}
                      </span>
                    </span>
                    <span className="font-bold text-verde tabular-nums">{moeda(promo.calcular(c).total)}</span>
                  </button>
                </li>
              ))}
          </ul>
        )}
      </section>
      {mesas && <QuantasMesas atual={qtdMesas} aoFechar={() => setMesas(false)} />}
    </div>
  );
}

// Resumo que aparece ao passar o mouse na mesa ocupada: os itens e o total.
function ItensDaMesa({ comanda: c, total }: { comanda: Comanda; total: number }) {
  const grupos = agruparItensComanda(c.itens);
  return (
    <div
      role="tooltip"
      className="pointer-events-none invisible absolute top-full left-1/2 mt-1 w-64 -translate-x-1/2 rounded-xl border border-linha bg-superficie p-3 text-left opacity-0 shadow-lg transition-opacity group-hover:visible group-hover:opacity-100"
    >
      <p className="mb-1.5 text-sm font-bold break-words text-verde">{rotuloComanda(c)}</p>
      {grupos.length === 0 ? (
        <p className="text-xs text-texto-suave">Nenhum item ainda.</p>
      ) : (
        <ul className="grid max-h-60 gap-0.5 overflow-hidden text-xs">
          {grupos.map((g) => (
            <li key={g.chave} className="flex justify-between gap-2">
              <span className="min-w-0 truncate">
                {numero(g.quantidade)} × {g.item.descricao}
              </span>
              <span className="shrink-0 tabular-nums">{moeda(g.quantidade * Number(g.item.preco_unitario))}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex justify-between border-t border-linha pt-1.5 text-sm font-bold text-verde">
        <span>Total</span>
        <span className="tabular-nums">{moeda(total)}</span>
      </div>
    </div>
  );
}

function QuantasMesas({ atual, aoFechar }: { atual: number; aoFechar: () => void }) {
  const [qtd, setQtd] = useState(String(atual));
  const [erro, setErro] = useState<string | null>(null);
  async function salvar() {
    const n = Number(qtd);
    if (!Number.isInteger(n) || n < 0 || n > 200) return setErro("Informe de 0 a 200 mesas.");
    try {
      await executar("comanda_config_salvar", { qtd_mesas: n });
      aoFechar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }
  return (
    <Dialogo aberto titulo="Quantas mesas" aoFechar={aoFechar} rodape={<><Button variant="contorno" onClick={aoFechar}>Cancelar</Button><Button data-principal onClick={() => void salvar()}>Salvar</Button></>}>
      <Campo rotulo="Número de mesas">{(id) => <Input id={id} inputMode="numeric" value={qtd} onChange={(e) => setQtd(e.target.value.replace(/\D/g, ""))} />}</Campo>
      {erro && <Aviso tom="erro" className="mt-3">{erro}</Aviso>}
    </Dialogo>
  );
}

function ComandaAberta({ comanda: c, aoVoltar, aoReceber }: { comanda: Comanda; aoVoltar: () => void; aoReceber: (parte?: Parte) => void }) {
  const promo = usePromocoes();
  const produtos = { dados: promo.produtos };
  const contas = promo.calcular(c);
  const { operador, confirmarComSenha } = useSenha();
  const [erro, setErro] = useState<string | null>(null);
  const [cancelando, setCancelando] = useState(false);
  const [outro, setOutro] = useState(false);
  const [parte, setParte] = useState(false);

  async function lancar(itens: object[]) {
    setErro(null);
    try {
      await executar("comanda_adicionar_itens", { comanda_id: c.id, quem: operador?.nome, itens: itens.map((i) => ({ chave: crypto.randomUUID(), ...i })) });
      return true;
    } catch (e) {
      setErro((e as Error).message);
      return false;
    }
  }
  // Outro: o mesmo do PDV (item sem estoque, com nome e preço)
  const lancarAvulso = (i: ItemCarrinho) => lancar([{ descricao: i.produto.nome, quantidade: i.quantidade, preco_unitario: precoItem(i) }]);
  // mais um igual (como o + do carrinho do PDV)
  const maisUm = (i: ItemComanda) =>
    void lancar([
      i.combo_id
        ? { combo_id: i.combo_id, quantidade: 1, preco_unitario: i.preco_unitario }
        : i.produto_id
          ? { produto_id: i.produto_id, unidade_venda: i.unidade_venda, quantidade: 1, preco_unitario: i.preco_unitario }
          : { descricao: i.descricao, quantidade: 1, preco_unitario: i.preco_unitario },
    ]);
  function adicionar(p: ProdutoPdv, unidadePedida: "unidade" | "embalagem") {
    setErro(null);
    // cigarro: só a carteira fechada (igual ao PDV)
    const unidade = soCarteira(p) ? "embalagem" : unidadePedida;
    const preco = precoTabela(p, unidade);
    if (preco === null) return setErro(`"${p.nome}" está sem preço de venda.`);
    void lancar([p.combo ? { combo_id: p.produto_id, quantidade: 1, preco_unitario: preco } : { produto_id: p.produto_id, unidade_venda: unidade, quantidade: 1, preco_unitario: preco }]);
  }
  // botão da promoção na pesquisa: lança as N unidades de uma vez, no preço normal
  function adicionarPromocao(p: ProdutoPdv, quantidade: number) {
    setErro(null);
    const preco = precoTabela(p, "unidade");
    if (preco === null) return setErro(`"${p.nome}" está sem preço de venda.`);
    void lancar([{ produto_id: p.produto_id, unidade_venda: "unidade", quantidade, preco_unitario: preco }]);
  }
  async function remover(id: string, nome: string) {
    if (!(await confirmarComSenha(`Tirar "${nome}" da comanda`))) return;
    try {
      await executar("comanda_remover_item", { item_id: id });
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  return (
    <div className="mx-auto grid max-w-5xl gap-4" onKeyDownCapture={semEnterNosBotoes}>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="fantasma" onClick={aoVoltar}>
          <ArrowLeft className="size-4" /> Mesas
        </Button>
        <NomeComanda comanda={c} />
        <span className="text-sm text-texto-suave">
          Comanda nº {c.numero} · aberta {dataHoraBR(c.aberta_em)}
          {c.aberta_por ? ` por ${c.aberta_por}` : ""}
        </span>
      </div>
      {erro && <Aviso tom="erro">{erro}</Aviso>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <section className="self-start rounded-2xl border border-linha bg-superficie" aria-label="Itens da comanda">
          {c.itens.length === 0 ? (
            <p className="p-6 text-center text-texto-suave">Nenhum item ainda. Pesquise o produto para lançar (como no PDV).</p>
          ) : (
            <ul className="divide-y divide-linha">
              {agruparItensComanda(c.itens).map((g) => {
                const i = g.item;
                const ultima = g.linhas[0];
                return (
                  <li key={g.chave} className="flex items-center gap-3 px-4 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold text-verde">
                        {numero(g.quantidade)} × {i.descricao}
                      </span>
                      <span className="block text-xs text-texto-suave">
                        {moeda(i.preco_unitario)} cada · último {dataHoraBR(ultima.lancado_em).slice(-5)}
                        {ultima.lancado_por ? ` · ${ultima.lancado_por}` : ""}
                      </span>
                    </span>
                    <span className="font-semibold tabular-nums">{moeda(g.quantidade * Number(i.preco_unitario))}</span>
                    {/* tira a linha lançada por último inteira (um churrasquinho ou "Outro" pode ter vindo com quantidade > 1) */}
                    <button type="button" aria-label={Number(ultima.quantidade) === 1 ? `Tirar um ${i.descricao}` : `Tirar ${numero(ultima.quantidade)} × ${i.descricao}`} title={g.linhas.length > 1 ? "Tirar o último lançado" : "Tirar"} onClick={() => void remover(ultima.id, Number(ultima.quantidade) === 1 ? i.descricao : `${numero(ultima.quantidade)} × ${i.descricao}`)} className="flex size-9 items-center justify-center rounded-lg border border-linha text-texto-suave hover:bg-offwhite">
                      {g.linhas.length > 1 ? <Minus className="size-4" /> : <Trash2 className="size-4" />}
                    </button>
                    <button type="button" aria-label={`Mais um ${i.descricao}`} title="Mais um igual" onClick={() => maisUm(i)} className="flex size-9 items-center justify-center rounded-lg border border-linha text-verde hover:bg-offwhite">
                      <Plus className="size-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {contas.desconto > 0 && (
            <div className="grid gap-1 border-t border-linha px-4 py-2 text-sm">
              <div className="flex justify-between text-texto-suave">
                <span>Subtotal</span>
                <span className="tabular-nums">{moeda(c.total)}</span>
              </div>
              {contas.aplicadas.map((x) => (
                <div key={x.promocao.id} className="flex justify-between gap-2 text-sucesso">
                  <span className="min-w-0">
                    Promoção {x.promocao.produto_nome ?? ""} {descreverPromocao(x.promocao)}
                    {x.vezes > 1 ? ` (${x.vezes}×)` : ""}
                  </span>
                  <span className="shrink-0 tabular-nums">− {moeda(x.valor)}</span>
                </div>
              ))}
            </div>
          )}
          <div className="flex items-baseline justify-between border-t border-linha bg-offwhite/60 px-4 py-3">
            <span className="font-semibold text-verde">Total da comanda</span>
            <span className="text-3xl font-black text-verde tabular-nums">{moeda(contas.total)}</span>
          </div>
        </section>

        <section className="grid content-start gap-3" aria-label="Lançar na comanda">
          {/* a mesma pesquisa do PDV: Esc limpa, Outro (Enter não lança item) */}
          <div className="relative z-30 rounded-2xl border border-linha bg-superficie p-3">
            <BuscaProdutoPdv
              produtos={produtos.dados}
              aoAdicionar={adicionar}
              aoOutro={() => setOutro(true)}
              placeholder="Pesquisar produto ou código"
              promocoes={promo.promocoes}
              aoAdicionarPromocao={adicionarPromocao}
            />
          </div>
          <Button size="lg" disabled={c.itens.length === 0} onClick={() => aoReceber()}>
            <Receipt className="size-5" /> Fechar e receber · {moeda(contas.total)}
          </Button>
          <p className="text-xs text-texto-suave">Leva os itens para o PDV: recebe como numa venda normal (dinheiro, PIX, cartão, dividir). A comanda fecha quando a venda for concluída.</p>
          {/* mesa que divide: cada um paga o seu e vai embora */}
          <Button size="lg" variant="contorno" disabled={c.itens.length === 0} onClick={() => setParte(true)}>
            <HandCoins className="size-5" /> Receber parte
          </Button>
          <p className="text-xs text-texto-suave">Escolha os itens que vão ser pagos agora. Eles vão para o PDV (todas as opções da venda) e, ao concluir, saem da comanda. O resto continua na mesa.</p>
          <Button variant="fantasma" onClick={async () => (await confirmarComSenha(`Cancelar a comanda ${rotuloComanda(c)}`)) && setCancelando(true)}>
            <Ban className="size-4" /> Cancelar comanda
          </Button>
        </section>
      </div>

      <Confirmar
        aberto={cancelando}
        titulo={`Cancelar a comanda ${rotuloComanda(c)}?`}
        mensagem="A comanda sai da mesa e nada é vendido (estoque e caixa não mudam)."
        pedirMotivo
        rotuloMotivo="Motivo"
        perigo
        textoConfirmar="Cancelar comanda"
        aoFechar={() => setCancelando(false)}
        aoConfirmar={async (motivo) => {
          await executar("comanda_cancelar", { id: c.id, motivo });
          aoVoltar();
        }}
      />
      {parte && <ReceberParte comanda={c} aoFechar={() => setParte(false)} aoReceber={(p) => { setParte(false); aoReceber(p); }} />}
      {outro && <ItemOutroDialogo comCusto={false} textoBotao="Lançar na comanda" aoFechar={() => setOutro(false)} aoAdicionar={(i) => void lancarAvulso(i).then((ok) => ok && setOutro(false))} />}
    </div>
  );
}

// Nome da comanda aberta (0075): "Mesa 1 · João". Quando a conta fecha, a mesa volta a ser só "Mesa 1".
function NomeComanda({ comanda: c }: { comanda: Comanda }) {
  const [editando, setEditando] = useState(false);
  const [nome, setNome] = useState(c.nome ?? "");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  async function salvar() {
    setErro(null);
    if (!c.mesa && !nome.trim()) return setErro("Comanda sem mesa precisa de um nome.");
    setSalvando(true);
    try {
      await executar("comanda_renomear", { id: c.id, nome: nome.trim() });
      setEditando(false);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }
  if (!editando)
    return (
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <h2 className="min-w-0 truncate text-2xl font-black text-verde" title={rotuloComanda(c)}>
          {rotuloComanda(c)}
        </h2>
        <button
          type="button"
          onClick={() => {
            setNome(c.nome ?? "");
            setEditando(true);
          }}
          className="flex h-9 min-w-9 shrink-0 items-center justify-center gap-1 rounded-lg border border-linha px-2 text-sm font-medium text-verde hover:bg-offwhite"
          aria-label={c.nome ? "Editar o nome" : "Colocar um nome"}
        >
          {/* no celular só o lápis, para o nome da mesa caber inteiro */}
          <Pencil className="size-4" /> <span className="hidden sm:inline">{c.nome ? "Editar nome" : "Colocar nome"}</span>
        </button>
      </div>
    );
  return (
    <form
      className="flex min-w-0 basis-full flex-wrap items-center gap-2 sm:flex-1"
      onSubmit={(e) => {
        e.preventDefault();
        void salvar();
      }}
    >
      {c.mesa && <span className="text-lg font-black text-verde sm:text-2xl">Mesa {c.mesa} ·</span>}
      <Input autoFocus aria-label="Nome da comanda" placeholder="Ex.: João, aniversário" maxLength={60} value={nome} onChange={(e) => setNome(e.target.value)} className="min-w-0 flex-1 basis-24 sm:basis-40" />
      <Button type="submit" size="sm" disabled={salvando}>
        <Check className="size-4" /> Salvar
      </Button>
      <Button type="button" size="sm" variant="fantasma" onClick={() => setEditando(false)} aria-label="Cancelar">
        <X className="size-4" />
      </Button>
      {erro && <p className="w-full text-sm text-perigo">{erro}</p>}
    </form>
  );
}

// RECEBER PARTE (0088): escolhe quantos de cada item serão pagos agora.
function ReceberParte({ comanda: c, aoFechar, aoReceber }: { comanda: Comanda; aoFechar: () => void; aoReceber: (p: Parte) => void }) {
  const grupos = useMemo(() => agruparItensComanda(c.itens), [c.itens]);
  const [qtd, setQtd] = useState<Map<string, number>>(new Map());
  const mudar = (chave: string, n: number, max: number) =>
    setQtd((m) => new Map(m).set(chave, Math.max(0, Math.min(max, n))));
  const total = grupos.reduce((s, g) => s + (qtd.get(g.chave) ?? 0) * Number(g.item.preco_unitario), 0);
  const algum = [...qtd.values()].some((n) => n > 0);
  return (
    <Dialogo
      aberto
      titulo="Receber parte da comanda"
      aoFechar={aoFechar}
      rodape={
        <>
          <Button variant="fantasma" onClick={aoFechar}>
            Voltar
          </Button>
          <Button disabled={!algum} onClick={() => aoReceber(separarParte(c, qtd))}>
            <Receipt className="size-4" /> Receber · {moeda(total)}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-texto-suave">Toque no + para escolher o que vai ser pago agora.</p>
      <ul className="divide-y divide-linha">
        {grupos.map((g) => {
          const n = qtd.get(g.chave) ?? 0;
          return (
            <li key={g.chave} className={cn("flex items-center gap-2 py-2", n > 0 && "bg-sucesso/5")}>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold break-words text-verde">{g.item.descricao}</span>
                <span className="text-xs text-texto-suave">
                  {numero(g.quantidade)} na comanda · {moeda(g.item.preco_unitario)} cada
                </span>
              </span>
              <button type="button" aria-label={`Menos ${g.item.descricao}`} disabled={n === 0} onClick={() => mudar(g.chave, n - 1, g.quantidade)} className="flex size-10 items-center justify-center rounded-lg border border-linha disabled:opacity-40">
                <Minus className="size-4" />
              </button>
              <span className="w-8 text-center text-lg font-bold tabular-nums">{numero(n)}</span>
              <button type="button" aria-label={`Mais ${g.item.descricao}`} disabled={n >= g.quantidade} onClick={() => mudar(g.chave, n + 1, g.quantidade)} className="flex size-10 items-center justify-center rounded-lg border border-linha disabled:opacity-40">
                <Plus className="size-4" />
              </button>
              <button type="button" className="text-xs font-medium text-marrom underline" onClick={() => mudar(g.chave, g.quantidade, g.quantidade)}>
                Todos
              </button>
            </li>
          );
        })}
      </ul>
    </Dialogo>
  );
}
