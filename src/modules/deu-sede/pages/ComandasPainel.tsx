import { useMemo, useRef, useState } from "react";
import { ArrowLeft, Ban, Check, GripVertical, HandCoins, Merge, Minus, Move, Pencil, Plus, Receipt, Settings2, Trash2, Undo2, Users, Wallet, X } from "lucide-react";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Confirmar, Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { Campo, Input, Textarea } from "@/modules/deu-sede/components/ui/input";
import { executar, useAoVivo, useConsulta } from "@/modules/deu-sede/data/cliente";
import type { ProdutoPdv } from "@/modules/deu-sede/data/tipos";
import { agruparItensComanda, comandasComAlgo, contasParaJuntar, linhasPromocaoComanda, listaFiados, ordemPadrao, ordenarMesas, pagoComanda, rotuloComanda, rotuloConta, separarParte, separarPorMesa, type Comanda, type GrupoComanda, type MesaOrigem, type ItemComanda, type ListaComandas, type PagamentoComanda, vaziaComNome, vaziaDaMesa } from "@/modules/deu-sede/domain/comandas";
import { dataHoraBR, lerDecimal, moeda, numero, paraCampo } from "@/modules/deu-sede/domain/formatos";
import { rotuloDescontoComanda, valorDescontoComanda } from "@/modules/deu-sede/domain/comandas";
import { precoTabela } from "@/modules/deu-sede/domain/pdv";
import { useSenha } from "@/modules/deu-sede/senha";
import { cn } from "@/lib/utils";
import { BuscaProdutoPdv } from "@/modules/deu-sede/components/BuscaProdutoPdv";
import { semEnterNosBotoes } from "@/modules/deu-sede/domain/semEnterNosBotoes";
import { ItemOutroDialogo } from "@/modules/deu-sede/components/ItemOutroDialogo";
import { useArrastarMesas } from "@/modules/deu-sede/components/useArrastarMesas";
import { aplicarPromocoes, descreverPromocao, precoItem, soCarteira, ROTULO_FORMA, type ItemCarrinho, type PromocaoProduto } from "@/modules/deu-sede/domain/pdv";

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
      // desconto dado na comanda (0131): depois das promoções, nunca passa do total
      const descontoComanda = valorDescontoComanda(c, desconto);
      const total = Math.round((Number(c.total) - desconto - descontoComanda) * 100) / 100;
      // pago por valor (0103): o que falta receber
      const pago = pagoComanda(c);
      return { aplicadas, desconto, descontoComanda, total, pago, falta: Math.max(0, Math.round((total - pago) * 100) / 100) };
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
  // Fiado (0104): a comanda que virou fiado sai da mesa e fica nesta aba
  const [aba, setAba] = useState<"comandas" | "fiado">("comandas");
  // todas as abertas (inclusive vazias): para achar a que está na tela
  const todasAbertas = useMemo(() => (lista.dados?.comandas ?? []).filter((c) => c.status === "aberta"), [lista.dados]);
  // COMANDA VAZIA: sem produto e sem valor pago não conta como aberta (a mesa fica livre)
  const comandas = useMemo(() => comandasComAlgo(todasAbertas), [todasAbertas]);
  const fiados = useMemo(() => listaFiados(lista.dados?.comandas ?? []), [lista.dados]);
  const porMesa = useMemo(() => new Map(comandas.filter((c) => c.mesa).map((c) => [c.mesa as number, c])), [comandas]);
  const qtdMesas = Number(lista.dados?.qtd_mesas ?? 0);
  const aberta = todasAbertas.find((c) => c.id === abertaId) ?? fiados.find((c) => c.id === abertaId) ?? null;
  const totalFiado = Math.round(fiados.reduce((s, c) => s + promo.calcular(c).falta, 0) * 100) / 100;
  // ORGANIZAR MESAS (0115): arrastar e soltar; a ordem fica no banco para todos os aparelhos
  const [organizando, setOrganizando] = useState(false);
  const [ordemLocal, setOrdemLocal] = useState<number[] | null>(null);
  const [salvandoOrdem, setSalvandoOrdem] = useState(0);
  const filaOrdem = useRef<Promise<unknown>>(Promise.resolve());
  const ordemSalva = useMemo(() => ordenarMesas(qtdMesas, lista.dados?.ordem_mesas), [qtdMesas, lista.dados?.ordem_mesas]);
  const ordem = ordemLocal && ordemLocal.length === ordemSalva.length ? ordemLocal : ordemSalva;
  function salvarOrdem(nova: number[]) {
    setOrdemLocal(nova);
    setErro(null);
    setSalvandoOrdem((n) => n + 1);
    // uma gravação de cada vez, na ordem em que a pessoa soltou
    filaOrdem.current = filaOrdem.current
      .then(() => executar("comanda_mesas_ordem_salvar", { ordem: ordemPadrao(nova) ? null : nova }))
      .catch((e: Error) => {
        setErro(e.message);
        setOrdemLocal(null);
      })
      .finally(() => setSalvandoOrdem((n) => n - 1));
  }
  const arraste = useArrastarMesas(ordem, salvarOrdem);

  async function abrir(dados: { mesa?: number; nome?: string }) {
    setErro(null);
    // já tem uma comanda vazia nessa mesa (ou com esse nome): usa a mesma, não abre outra
    const vazia = dados.mesa ? vaziaDaMesa(todasAbertas, dados.mesa) : dados.nome ? vaziaComNome(todasAbertas, dados.nome) : undefined;
    if (vazia) {
      setNomeNovo("");
      setAbertaId(vazia.id);
      return;
    }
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

  if (aberta)
    return (
      <ComandaAberta
        comanda={aberta}
        outras={contasParaJuntar(lista.dados.comandas, aberta.id)}
        aoVoltar={() => setAbertaId(null)}
        aoReceber={(parte) => aoReceber(aberta, parte)}
        aoVoltarDoFiado={() => setAba("comandas")}
        aoVirarFiado={() => {
          setAbertaId(null);
          setAba("fiado");
        }}
      />
    );

  return (
    <div className="mx-auto grid max-w-6xl gap-5">
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {/* Comandas (mesas e com nome) | Fiado */}
      <div role="tablist" aria-label="Comandas ou fiado" className="grid grid-cols-2 gap-2 sm:max-w-md">
        {(
          [
            ["comandas", `Comandas (${comandas.length})`],
            ["fiado", `Fiado (${fiados.length})${fiados.length ? ` · ${moeda(totalFiado)}` : ""}`],
          ] as const
        ).map(([a, rotulo]) => (
          <button
            key={a}
            type="button"
            role="tab"
            aria-selected={aba === a}
            onClick={() => setAba(a)}
            className={cn("min-h-11 rounded-xl border px-3 text-sm font-bold", aba === a ? "border-verde bg-verde text-creme" : "border-linha bg-superficie text-verde")}
          >
            {rotulo}
          </button>
        ))}
      </div>

      {aba === "fiado" ? (
        <ListaFiado fiados={fiados} total={totalFiado} calcular={promo.calcular} aoAbrir={setAbertaId} />
      ) : (
      <>
      <section className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-verde">Mesas</h2>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {organizando ? (
              <>
                {!ordemPadrao(arraste.lista) && (
                  <button type="button" className="text-sm font-medium text-marrom underline" disabled={salvandoOrdem > 0} onClick={() => salvarOrdem(ordenarMesas(qtdMesas, null))}>
                    Voltar para 1, 2, 3…
                  </button>
                )}
                <Button
                  size="sm"
                  disabled={salvandoOrdem > 0}
                  onClick={() => {
                    setOrganizando(false);
                    setOrdemLocal(null);
                  }}
                >
                  <Check className="size-4" /> {salvandoOrdem > 0 ? "Salvando…" : "Pronto"}
                </Button>
              </>
            ) : (
              <>
                {qtdMesas > 1 && (
                  <button type="button" className="flex items-center gap-1.5 text-sm font-medium text-marrom underline" onClick={() => setOrganizando(true)}>
                    <Move className="size-4" /> Organizar mesas
                  </button>
                )}
                <button type="button" className="flex items-center gap-1.5 text-sm font-medium text-marrom underline" onClick={async () => (await pedirSenha("pdv_desconto")) && setMesas(true)}>
                  <Settings2 className="size-4" /> Quantas mesas ({qtdMesas})
                </button>
              </>
            )}
          </div>
        </div>
        {organizando && qtdMesas > 0 && (
          <p className="rounded-xl border border-amarelo bg-amarelo/15 px-3 py-2 text-sm text-verde">
            Arraste cada mesa para o lugar que quiser. A ordem fica salva e aparece igual em todos os aparelhos.
          </p>
        )}
        {qtdMesas === 0 ? (
          <p className="text-sm text-texto-suave">Nenhuma mesa. Toque em “Quantas mesas” para colocar.</p>
        ) : (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-8">
            {arraste.lista.map((m) => {
              const c = porMesa.get(m);
              return (
                <div key={m} className={cn("group relative grid min-w-0 grid-cols-1", !organizando && "hover:z-40", arraste.arrastando === m && "z-50")}>
                  <button
                    type="button"
                    {...(organizando ? { ...arraste.props(m), "aria-label": `Mesa ${m}: arraste ou use as setas para mudar de lugar` } : { onClick: () => (c ? setAbertaId(c.id) : void abrir({ mesa: m })) })}
                    className={cn(
                      "relative flex min-h-20 min-w-0 flex-col items-center justify-center rounded-2xl border p-2 text-center transition-colors",
                      c ? "border-amarelo bg-amarelo/25 text-verde hover:border-verde" : "border-linha bg-superficie text-texto-suave hover:border-verde hover:text-verde",
                      // no modo organizar o dedo arrasta a mesa (não rola a tela nem seleciona texto)
                      organizando && "cursor-grab touch-none border-dashed select-none",
                      arraste.arrastando === m && "scale-105 cursor-grabbing border-solid border-verde shadow-lg ring-2 ring-verde",
                    )}
                  >
                    {organizando && <GripVertical aria-hidden className="absolute top-1 left-1 size-4 opacity-60" />}
                    <span className="text-lg font-black">Mesa {m}</span>
                    <span className="text-xs font-medium">{c ? (promo.calcular(c).pago > 0 ? `falta ${moeda(promo.calcular(c).falta)}` : moeda(promo.calcular(c).total)) : "livre"}</span>
                    {/* nome grande quebra em até 2 linhas e corta com "…", sem passar para a mesa do lado */}
                    {c && c.nome && (
                      <span className="line-clamp-2 w-full text-xs leading-tight break-words" title={c.nome}>
                        {c.nome}
                      </span>
                    )}
                  </button>
                  {/* passar o mouse mostra os itens da mesa sem abrir a comanda (só em aparelho com mouse) */}
                  {c && !organizando && <ItensDaMesa comanda={c} total={promo.calcular(c).total} pago={promo.calcular(c).pago} />}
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
                    <span className="font-bold text-verde tabular-nums">{promo.calcular(c).pago > 0 ? `falta ${moeda(promo.calcular(c).falta)}` : moeda(promo.calcular(c).total)}</span>
                  </button>
                </li>
              ))}
          </ul>
        )}
      </section>
      </>
      )}
      {mesas && <QuantasMesas atual={qtdMesas} aoFechar={() => setMesas(false)} />}
    </div>
  );
}

// Fiado (0104): quem levou e paga depois, com o total que falta de cada um.
function ListaFiado({ fiados, total, calcular, aoAbrir }: { fiados: Comanda[]; total: number; calcular: Calcular; aoAbrir: (id: string) => void }) {
  if (fiados.length === 0)
    return <p className="text-sm text-texto-suave">Nenhum fiado. Para passar uma comanda para o fiado, abra a comanda e toque em “Passar para fiado”.</p>;
  return (
    <section className="grid gap-3" aria-label="Fiado">
      <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-2xl border border-linha bg-offwhite/60 px-4 py-3">
        <span className="font-semibold text-verde">
          {fiados.length} {fiados.length === 1 ? "fiado" : "fiados"} em aberto
        </span>
        <span className="text-2xl font-black text-verde tabular-nums">{moeda(total)}</span>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {fiados.map((c) => {
          const contas = calcular(c);
          return (
            // passar o mouse mostra os produtos sem abrir (igual à mesa)
            <li key={c.id} className="group relative hover:z-40">
              <button type="button" onClick={() => aoAbrir(c.id)} className="flex w-full items-center gap-3 rounded-2xl border border-marrom/40 bg-superficie px-4 py-3 text-left hover:border-verde">
                <Wallet className="size-5 shrink-0 text-marrom" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold text-verde" title={c.nome ?? ""}>
                    {c.nome ?? rotuloComanda(c)}
                  </span>
                  <span className="block text-xs text-texto-suave">
                    desde {dataHoraBR(c.fiado_em ?? c.aberta_em)}
                    {contas.pago > 0 ? ` · já pagou ${moeda(contas.pago)}` : ""}
                  </span>
                  {c.fiado_obs && <span className="block truncate text-xs text-marrom">{c.fiado_obs}</span>}
                  {/* celular (sem mouse): os produtos aparecem direto no cartão */}
                  <span className="hidden text-xs text-verde [@media(hover:none)]:line-clamp-2">
                    {agruparItensComanda(c.itens)
                      .map((g) => `${numero(g.quantidade)} × ${g.item.descricao}`)
                      .join(" · ")}
                  </span>
                </span>
                <span className="font-bold text-verde tabular-nums">{moeda(contas.falta)}</span>
              </button>
              <ItensDaMesa comanda={c} total={contas.total} pago={contas.pago} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// Resumo que aparece ao passar o mouse na mesa ocupada: os itens e o total.
function ItensDaMesa({ comanda: c, total, pago }: { comanda: Comanda; total: number; pago: number }) {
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
      {pago > 0 && (
        <>
          <div className="flex justify-between text-xs text-sucesso">
            <span>Já pago</span>
            <span className="tabular-nums">− {moeda(pago)}</span>
          </div>
          <div className="flex justify-between text-sm font-bold text-verde">
            <span>Falta</span>
            <span className="tabular-nums">{moeda(Math.max(0, total - pago))}</span>
          </div>
        </>
      )}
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

function ComandaAberta({ comanda: c, outras, aoVoltar, aoReceber, aoVirarFiado, aoVoltarDoFiado }: { comanda: Comanda; outras: Comanda[]; aoVoltar: () => void; aoReceber: (parte?: Parte) => void; aoVirarFiado: () => void; aoVoltarDoFiado: () => void }) {
  const promo = usePromocoes();
  // Fiado (0104): recebe tudo no PDV ou um valor por conta. Também lança mais
  // produtos ou volta para as comandas (0113); para tirar item, volta para a comanda.
  const fiado = c.status === "fiado";
  const [virandoFiado, setVirandoFiado] = useState(false);
  const produtos = { dados: promo.produtos };
  const contas = promo.calcular(c);
  const { operador, confirmarComSenha, desbloqueado } = useSenha();
  // aumentar o fiado pede a senha de um administrador, uma vez enquanto a tela está aberta
  const [fiadoLiberado, setFiadoLiberado] = useState(false);
  const [voltando, setVoltando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [cancelando, setCancelando] = useState(false);
  const [outro, setOutro] = useState(false);
  const [parte, setParte] = useState(false);
  // JUNTAR CONTAS (0122): trazer outra mesa, comanda ou fiado para esta
  const [juntando, setJuntando] = useState(false);
  // MESA POR MESA (0132): conta juntada mostra os produtos separados pela mesa de onde vieram
  const origens = useConsulta<MesaOrigem[]>("comanda_mesas_origem", (c.juntadas?.length ?? 0) > 0 ? { comanda_id: c.id } : null);
  const mesasDaConta = separarPorMesa(c, Array.isArray(origens.dados) ? origens.dados : null);

  async function lancar(itens: object[]) {
    setErro(null);
    if (fiado && !desbloqueado && !fiadoLiberado) {
      if (!(await confirmarComSenha(`Adicionar produtos no fiado de ${c.nome ?? rotuloComanda(c)}`))) return false;
      setFiadoLiberado(true);
    }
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
  // o fiado volta a ser comanda aberta (0113), com os mesmos itens e pagamentos
  async function voltarParaComanda() {
    setErro(null);
    setVoltando(true);
    try {
      await executar("comanda_voltar_do_fiado", { id: c.id });
      aoVoltarDoFiado();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setVoltando(false);
    }
  }
  async function desfazerPagamento(g: PagamentoComanda) {
    setErro(null);
    if (!(await confirmarComSenha(`Desfazer o pagamento de ${moeda(g.valor)} (${ROTULO_FORMA[g.forma]}) da comanda`))) return;
    try {
      await executar("comanda_desfazer_pagamento", { id: g.id, quem: operador?.nome, motivo: "Desfeito na comanda" });
    } catch (e) {
      setErro((e as Error).message);
    }
  }
  async function remover(id: string, nome: string) {
    // pago por valor (0103): o que sobra na comanda não pode ficar menor que o já pago
    if (contas.pago > 0) {
      const restantes = c.itens.filter((i) => i.id !== id);
      const tirado = c.itens.filter((i) => i.id === id).reduce((s, i) => s + Number(i.quantidade) * Number(i.preco_unitario), 0);
      const sobra = promo.calcular({ ...c, itens: restantes, total: Math.round((Number(c.total) - tirado) * 100) / 100 }).total;
      if (sobra < contas.pago - 0.005) return setErro(`Já pagaram ${moeda(contas.pago)} por valor nesta comanda. Sem "${nome}", a comanda fica em ${moeda(sobra)}. Desfaça um pagamento antes de tirar.`);
    }
    if (!(await confirmarComSenha(`Tirar "${nome}" da comanda`))) return;
    try {
      await executar("comanda_remover_item", { item_id: id });
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  // uma linha da comanda (produtos iguais juntos)
  const linhaItem = (g: GrupoComanda) => {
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
                    {!fiado && (
                    <>
                    {/* tira a linha lançada por último inteira (um churrasquinho ou "Outro" pode ter vindo com quantidade > 1) */}
                    <button type="button" aria-label={Number(ultima.quantidade) === 1 ? `Tirar um ${i.descricao}` : `Tirar ${numero(ultima.quantidade)} × ${i.descricao}`} title={g.linhas.length > 1 ? "Tirar o último lançado" : "Tirar"} onClick={() => void remover(ultima.id, Number(ultima.quantidade) === 1 ? i.descricao : `${numero(ultima.quantidade)} × ${i.descricao}`)} className="flex size-9 items-center justify-center rounded-lg border border-linha text-texto-suave hover:bg-offwhite">
                      {g.linhas.length > 1 ? <Minus className="size-4" /> : <Trash2 className="size-4" />}
                    </button>
                    </>
                    )}
                    <button type="button" aria-label={`Mais um ${i.descricao}`} title="Mais um igual" onClick={() => maisUm(i)} className="flex size-9 items-center justify-center rounded-lg border border-linha text-verde hover:bg-offwhite">
                      <Plus className="size-4" />
                    </button>
                  </li>
                );
  };

  // a mesma pesquisa do PDV: setas e Enter escolhem, Esc limpa, Outro
  const busca = (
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
  );

  return (
    <div className="mx-auto grid max-w-5xl gap-4" onKeyDownCapture={semEnterNosBotoes}>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="fantasma" onClick={aoVoltar}>
          <ArrowLeft className="size-4" /> {fiado ? "Fiado" : "Mesas"}
        </Button>
        {fiado && <span className="rounded-lg bg-marrom px-2 py-1 text-sm font-black text-creme">Fiado</span>}
        <NomeComanda comanda={c} />
        <span className="text-sm text-texto-suave">
          Comanda nº {c.numero} · aberta {dataHoraBR(c.aberta_em)}
          {c.aberta_por ? ` por ${c.aberta_por}` : ""}
          {fiado && c.fiado_em ? ` · fiado desde ${dataHoraBR(c.fiado_em)}${c.fiado_por ? ` por ${c.fiado_por}` : ""}` : ""}
        </span>
      </div>
      {fiado && c.fiado_obs && <p className="text-sm text-marrom">Obs.: {c.fiado_obs}</p>}
      {/* JUNTAR CONTAS (0122): de onde vieram os itens */}
      {(c.juntadas?.length ?? 0) > 0 && (
        <p className="text-sm text-texto-suave">
          Juntou aqui:{" "}
          {c.juntadas!
            .map((j) => `${j.status === "fiado" ? `Fiado · ${j.nome ?? ""}` : rotuloComanda(j)} (nº ${j.numero}, ${moeda(j.total)})`)
            .join(", ")}
        </p>
      )}
      {erro && <Aviso tom="erro">{erro}</Aviso>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="grid content-start gap-4">
        <section className="rounded-2xl border border-linha bg-superficie" aria-label="Itens da comanda">
          {c.itens.length === 0 ? (
            <p className="p-6 text-center text-texto-suave">Nenhum item ainda. Pesquise o produto para lançar (como no PDV).</p>
          ) : (
            mesasDaConta ? (
              <div className="divide-y divide-linha">
                {mesasDaConta.map((m) => (
                  <div key={m.chave}>
                    <div className="flex items-baseline justify-between gap-2 bg-offwhite/60 px-4 py-2">
                      <span className="font-bold text-verde">
                        {m.rotulo}
                        {m.propria ? <span className="ml-1 text-xs font-normal text-texto-suave">(esta conta)</span> : null}
                      </span>
                      <span className="text-sm font-semibold tabular-nums text-verde">{moeda(m.subtotal)}</span>
                    </div>
                    <ul className="divide-y divide-linha">{agruparItensComanda(m.itens).map(linhaItem)}</ul>
                  </div>
                ))}
              </div>
            ) : (
            <ul className="divide-y divide-linha">
              {agruparItensComanda(c.itens).map(linhaItem)}
            </ul>
            )
          )}
          {(contas.desconto > 0 || contas.descontoComanda > 0) && (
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
              {contas.descontoComanda > 0 && (
                <div className="flex justify-between gap-2 text-sucesso">
                  <span className="min-w-0">
                    Desconto na comanda{c.desconto_tipo === "porcentagem" ? ` (${rotuloDescontoComanda(c)})` : ""}
                    {c.desconto_por ? <span className="text-xs text-texto-suave"> · {c.desconto_por}</span> : null}
                  </span>
                  <span className="shrink-0 tabular-nums">− {moeda(contas.descontoComanda)}</span>
                </div>
              )}
            </div>
          )}
          <div className="flex items-baseline justify-between border-t border-linha bg-offwhite/60 px-4 py-3">
            <span className="font-semibold text-verde">Total da comanda</span>
            <span className="text-3xl font-black text-verde tabular-nums">{moeda(contas.total)}</span>
          </div>
          {/* pago por valor (0103): fica na comanda até ela ser recebida no PDV */}
          {contas.pago > 0 && (
            <div className="grid gap-1 border-t border-linha px-4 py-3">
              <p className="text-sm font-semibold text-verde">Já pago por valor</p>
              <ul className="grid gap-1 text-sm">
                {(c.pagamentos ?? []).map((g) => (
                  <li key={g.id} className="flex items-center justify-between gap-2 text-sucesso">
                    <span className="min-w-0">
                      {ROTULO_FORMA[g.forma]} · {dataHoraBR(g.feito_em).slice(-5)}
                      {g.feito_por ? ` · ${g.feito_por}` : ""}{" "}
                      <button type="button" className="text-xs font-medium text-marrom underline" onClick={() => void desfazerPagamento(g)}>
                        desfazer
                      </button>
                    </span>
                    <span className="shrink-0 tabular-nums">− {moeda(g.valor)}</span>
                  </li>
                ))}
              </ul>
              <div className="flex items-baseline justify-between pt-1">
                <span className="font-semibold text-verde">Falta</span>
                <span className="text-3xl font-black text-verde tabular-nums">{moeda(contas.falta)}</span>
              </div>
            </div>
          )}
        </section>
        {/* desconto na comanda (0131): fica guardado e vai junto para a venda */}
        <DescontoComanda comanda={c} descontoAtual={contas.descontoComanda} quem={operador?.nome} />
        {/* observação da comanda (0118): fica guardada e vai junto para a venda */}
        <ObservacaoComanda key={c.id} comanda={c} />
        </div>

        {fiado ? (
          <section className="grid content-start gap-3" aria-label="Adicionar produtos e receber o fiado">
            {busca}
            <Button size="lg" variant="contorno" disabled={voltando} onClick={() => void voltarParaComanda()}>
              <Undo2 className="size-5" /> {voltando ? "Voltando…" : "Voltar para a comanda"}
            </Button>
            <p className="text-xs text-texto-suave">Sai do fiado e volta para as comandas abertas, com os mesmos itens. Depois dá para passar para o fiado de novo.</p>
            <Button size="lg" disabled={c.itens.length === 0} onClick={() => aoReceber()}>
              <Receipt className="size-5" /> Receber tudo · {moeda(contas.falta)}
            </Button>
            <p className="text-xs text-texto-suave">
              Leva os itens para o PDV e recebe como numa venda normal. O fiado sai da lista quando a venda for concluída.
              {contas.pago > 0 ? ` O que já foi pago (${moeda(contas.pago)}) vai junto e não é cobrado de novo.` : ""}
            </p>
            <Button size="lg" variant="contorno" disabled={contas.falta <= 0} onClick={() => setParte(true)}>
              <HandCoins className="size-5" /> Pagar um valor
            </Button>
            <p className="text-xs text-texto-suave">O cliente paga uma parte (ex.: R$ 50 por conta). Fica anotado aqui e o resto continua no fiado.</p>
            <Button size="lg" variant="contorno" disabled={outras.length === 0} onClick={() => setJuntando(true)}>
              <Merge className="size-5" /> Juntar outra conta aqui
            </Button>
            <p className="text-xs text-texto-suave">{outras.length === 0 ? "Não há outra mesa, comanda ou fiado aberto para juntar." : "Traz os produtos de outra mesa, comanda ou fiado para esta conta. A outra sai da lista."}</p>
            <Button
              variant="fantasma"
              onClick={async () => {
                if (contas.pago > 0) return setErro(`Este fiado tem ${moeda(contas.pago)} pagos. Desfaça os pagamentos antes de cancelar.`);
                if (await confirmarComSenha(`Cancelar o fiado de ${c.nome ?? rotuloComanda(c)}`)) setCancelando(true);
              }}
            >
              <Ban className="size-4" /> Cancelar fiado
            </Button>
          </section>
        ) : (
        <section className="grid content-start gap-3" aria-label="Lançar na comanda">
          {busca}
          <Button size="lg" disabled={c.itens.length === 0} onClick={() => aoReceber()}>
            <Receipt className="size-5" /> Fechar e receber · {moeda(contas.falta)}
          </Button>
          <p className="text-xs text-texto-suave">
            Leva os itens para o PDV: recebe como numa venda normal (dinheiro, Pix, cartão, dividir). A comanda fecha quando a venda for concluída.
            {contas.pago > 0 ? ` O que já foi pago por valor (${moeda(contas.pago)}) vai junto e não é cobrado de novo.` : ""}
          </p>
          {/* mesa que divide: cada um paga o seu e vai embora */}
          <Button size="lg" variant="contorno" disabled={c.itens.length === 0} onClick={() => setParte(true)}>
            <HandCoins className="size-5" /> Receber parte
          </Button>
          <p className="text-xs text-texto-suave">Escolha os produtos que vão ser pagos agora ou digite um valor. O resto continua na mesa.</p>
          <Button size="lg" variant="contorno" disabled={outras.length === 0} onClick={() => setJuntando(true)}>
            <Merge className="size-5" /> Juntar outra conta aqui
          </Button>
          <p className="text-xs text-texto-suave">{outras.length === 0 ? "Não há outra mesa, comanda ou fiado aberto para juntar." : "Traz os produtos de outra mesa, comanda ou fiado para esta conta. A outra sai da lista."}</p>
          {/* Fiado (0104): o cliente leva e paga depois; a mesa fica livre */}
          <Button size="lg" variant="contorno" disabled={c.itens.length === 0 || contas.falta <= 0} onClick={() => setVirandoFiado(true)}>
            <Wallet className="size-5" /> Passar para fiado
          </Button>
          <Button
            variant="fantasma"
            onClick={async () => {
              if (contas.pago > 0) return setErro(`Esta comanda tem ${moeda(contas.pago)} pagos por valor. Desfaça os pagamentos antes de cancelar.`);
              if (await confirmarComSenha(`Cancelar a comanda ${rotuloComanda(c)}`)) setCancelando(true);
            }}
          >
            <Ban className="size-4" /> Cancelar comanda
          </Button>
        </section>
        )}
      </div>

      <Confirmar
        aberto={cancelando}
        titulo={fiado ? `Cancelar o fiado de ${c.nome ?? rotuloComanda(c)}?` : `Cancelar a comanda ${rotuloComanda(c)}?`}
        mensagem={fiado ? "O fiado sai da lista e nada é vendido (estoque e caixa não mudam). Fica guardado como cancelado." : "A comanda sai da mesa e nada é vendido (estoque e caixa não mudam)."}
        pedirMotivo
        rotuloMotivo="Motivo"
        perigo
        textoConfirmar={fiado ? "Cancelar fiado" : "Cancelar comanda"}
        aoFechar={() => setCancelando(false)}
        aoConfirmar={async (motivo) => {
          await executar("comanda_cancelar", { id: c.id, motivo });
          aoVoltar();
        }}
      />
      {parte && (
        <ReceberParte
          comanda={c}
          soValor={fiado}
          calcular={promo.calcular}
          quem={operador?.nome}
          aoFechar={() => setParte(false)}
          aoReceber={(p) => {
            setParte(false);
            aoReceber(p);
          }}
        />
      )}
      {juntando && <JuntarContas destino={c} outras={outras} calcular={promo.calcular} quem={operador?.nome} aoFechar={() => setJuntando(false)} />}
      {virandoFiado && (
        <VirarFiado
          comanda={c}
          falta={contas.falta}
          quem={operador?.nome}
          aoFechar={() => setVirandoFiado(false)}
          aoVirar={() => {
            setVirandoFiado(false);
            aoVirarFiado();
          }}
        />
      )}
      {outro && <ItemOutroDialogo comCusto={false} textoBotao={fiado ? "Lançar no fiado" : "Lançar na comanda"} aoFechar={() => setOutro(false)} aoAdicionar={(i) => void lancarAvulso(i).then((ok) => ok && setOutro(false))} />}
    </div>
  );
}

// DESCONTO NA COMANDA (0131): R$ ou %, com a senha do desconto do PDV. Fica
// guardado (todos os aparelhos veem), já sai no total da mesa e, quando a
// comanda toda é recebida no PDV, vai para o "Desconto" da venda.
function DescontoComanda({ comanda: c, descontoAtual, quem }: { comanda: Comanda; descontoAtual: number; quem?: string }) {
  const { pedirSenha } = useSenha();
  const tem = Number(c.desconto ?? 0) > 0;
  const [aberto, setAberto] = useState(false);
  const [valor, setValor] = useState("");
  const [tipo, setTipo] = useState<"valor" | "porcentagem">("valor");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  async function abrir() {
    if (!(await pedirSenha("pdv_desconto"))) return;
    setValor(tem ? paraCampo(Number(c.desconto), 2) : "");
    setTipo(c.desconto_tipo === "porcentagem" ? "porcentagem" : "valor");
    setErro(null);
    setAberto(true);
  }
  async function salvar(desconto: number) {
    setErro(null);
    if (desconto < 0) return setErro("O desconto não pode ser negativo.");
    if (tipo === "porcentagem" && desconto > 100) return setErro("A porcentagem vai até 100%.");
    if (tipo === "valor" && desconto > Number(c.total) + 0.005) return setErro(`O desconto passa do total dos itens (${moeda(c.total)}).`);
    setSalvando(true);
    try {
      await executar("comanda_desconto", { id: c.id, desconto, desconto_tipo: tipo, quem });
      setAberto(false);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }
  const num = lerDecimal(valor);
  const previa = num && num > 0 ? valorDescontoComanda({ desconto: num, desconto_tipo: tipo, total: c.total }) : 0;
  return (
    <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-linha bg-superficie p-3" aria-label="Desconto na comanda">
      <span className="min-w-0 flex-1 text-sm">
        <span className="font-semibold text-verde">Desconto</span>{" "}
        {tem ? (
          <span className="text-sucesso">
            {rotuloDescontoComanda(c)}
            {c.desconto_tipo === "porcentagem" ? ` · − ${moeda(descontoAtual)}` : ""}
          </span>
        ) : (
          <span className="text-texto-suave">nenhum</span>
        )}
      </span>
      <Button size="sm" variant="contorno" onClick={() => void abrir()}>
        {tem ? "Mudar desconto" : "Dar desconto"}
      </Button>
      {aberto && (
        <Dialogo
          aberto
          titulo="Desconto na comanda"
          aoFechar={() => setAberto(false)}
          rodape={
            <>
              {tem ? (
                <Button variant="contorno" disabled={salvando} onClick={() => void salvar(0)}>
                  Tirar desconto
                </Button>
              ) : (
                <Button variant="fantasma" onClick={() => setAberto(false)}>
                  Cancelar
                </Button>
              )}
              <Button data-principal disabled={salvando || num === null} onClick={() => void salvar(num ?? 0)}>
                <Check className="size-4" /> {salvando ? "Salvando…" : "Salvar desconto"}
              </Button>
            </>
          }
        >
          <div role="radiogroup" aria-label="Tipo do desconto" className="mb-3 grid grid-cols-2 gap-2">
            {(
              [
                ["valor", "Valor (R$)"],
                ["porcentagem", "Porcentagem (%)"],
              ] as const
            ).map(([t, rotulo]) => (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={tipo === t}
                onClick={() => setTipo(t)}
                className={cn("min-h-11 rounded-xl border px-3 text-sm font-semibold", tipo === t ? "border-verde bg-verde text-creme" : "border-linha bg-superficie text-verde")}
              >
                {rotulo}
              </button>
            ))}
          </div>
          <Campo rotulo={tipo === "valor" ? "Desconto (R$)" : "Desconto (%)"}>
            {(id) => <Input id={id} autoFocus inputMode="decimal" placeholder={tipo === "valor" ? "Ex.: 5,00" : "Ex.: 10"} value={valor} onChange={(e) => setValor(e.target.value)} />}
          </Campo>
          {previa > 0 && (
            <p className="mt-3 text-sm text-verde">
              Sai <strong>{moeda(previa)}</strong> dos {moeda(c.total)} dos itens.
            </p>
          )}
          <p className="mt-3 text-xs text-texto-suave">O desconto fica na comanda e já sai no total da mesa. Quando a comanda toda for recebida no PDV, ele vai junto para a venda.</p>
          {erro && <Aviso tom="erro" className="mt-3">{erro}</Aviso>}
        </Dialogo>
      )}
    </section>
  );
}

// Observação da comanda (0118): embaixo da comanda. Fica guardada (todos os
// aparelhos veem) e, quando a comanda toda é recebida no PDV, vai para a venda.
function ObservacaoComanda({ comanda: c }: { comanda: Comanda }) {
  const salva = c.observacao ?? "";
  const [texto, setTexto] = useState(salva);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [salvou, setSalvou] = useState(false);
  // a última observação guardada; se vier uma nova de outro aparelho e aqui
  // não tem nada sendo escrito, a caixa mostra a nova
  const [base, setBase] = useState(salva);
  const [doBanco, setDoBanco] = useState(salva);
  if (doBanco !== salva) {
    setDoBanco(salva);
    if (texto.trim() === base.trim()) setTexto(salva);
    setBase(salva);
  }
  const mudou = texto.trim() !== base.trim();
  async function salvar() {
    setErro(null);
    setSalvando(true);
    try {
      await executar("comanda_observacao", { id: c.id, observacao: texto.trim() });
      setBase(texto.trim());
      setSalvou(true);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }
  return (
    <section className="grid gap-2 rounded-2xl border border-linha bg-superficie p-3" aria-label="Observação da comanda">
      <label htmlFor={`obs-${c.id}`} className="text-sm font-semibold text-verde">
        Observação
      </label>
      <Textarea
        id={`obs-${c.id}`}
        rows={2}
        maxLength={300}
        placeholder="Ex.: sem gelo, paga no Pix, volta mais tarde"
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          setSalvou(false);
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        {mudou && (
          <Button size="sm" disabled={salvando} onClick={() => void salvar()}>
            <Check className="size-4" /> {salvando ? "Salvando…" : "Salvar observação"}
          </Button>
        )}
        {!mudou && salvou && <span className="text-xs text-sucesso">Observação salva.</span>}
        {erro && <span className="text-sm text-perigo">{erro}</span>}
      </div>
    </section>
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
// POR VALOR (0103): ou digita um valor ("toma R$ 50 por conta"), com a forma.
type Calcular = (c: Comanda) => { total: number; pago: number; falta: number };
const FORMAS_VALOR: PagamentoComanda["forma"][] = ["dinheiro", "pix", "debito", "credito"];

function ReceberParte({ comanda: c, soValor, calcular, quem, aoFechar, aoReceber }: { comanda: Comanda; soValor?: boolean; calcular: Calcular; quem?: string; aoFechar: () => void; aoReceber: (p?: Parte) => void }) {
  const grupos = useMemo(() => agruparItensComanda(c.itens), [c.itens]);
  // fiado (0104): só por valor
  const [modo, setModo] = useState<"produto" | "valor">(soValor ? "valor" : "produto");
  const [qtd, setQtd] = useState<Map<string, number>>(new Map());
  const mudar = (chave: string, n: number, max: number) =>
    setQtd((m) => new Map(m).set(chave, Math.max(0, Math.min(max, n))));
  const total = grupos.reduce((s, g) => s + (qtd.get(g.chave) ?? 0) * Number(g.item.preco_unitario), 0);
  const algum = [...qtd.values()].some((n) => n > 0);
  const contas = calcular(c);
  // por produto com valor já pago: escolher tudo é fechar a comanda (o pago vai junto);
  // e o que sobra na mesa não pode ficar menor que o já pago
  const todos = grupos.every((g) => (qtd.get(g.chave) ?? 0) >= g.quantidade);
  // com valor pago ou desconto na comanda (0131), escolher tudo é fechar a comanda toda
  const fechaTudo = todos && (contas.pago > 0 || Number(c.desconto ?? 0) > 0);
  const separada = algum ? separarParte(c, qtd) : null;
  const sobra = separada && !todos ? restoDaComanda(c, separada, calcular) : null;
  const sobraPequena = contas.pago > 0 && sobra !== null && sobra < contas.pago - 0.005;

  // por valor
  const [valor, setValor] = useState("");
  const [forma, setForma] = useState<PagamentoComanda["forma"]>("dinheiro");
  const [recebido, setRecebido] = useState("");
  const [chave] = useState(() => crypto.randomUUID());
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const valorNum = lerDecimal(valor);
  const recebidoNum = lerDecimal(recebido);
  const troco = forma === "dinheiro" && valorNum && recebidoNum !== null && recebidoNum >= valorNum ? Math.round((recebidoNum - valorNum) * 100) / 100 : null;
  async function pagarValor() {
    setErro(null);
    if (!valorNum || valorNum <= 0) return setErro("Digite o valor pago.");
    if (valorNum > contas.falta + 0.005) return setErro(`O valor passa do que falta na comanda (${moeda(contas.falta)}).`);
    if (forma === "dinheiro" && recebidoNum !== null && recebidoNum < valorNum) return setErro("O recebido em dinheiro é menor que o valor.");
    setSalvando(true);
    try {
      await executar("comanda_pagar_valor", { comanda_id: c.id, forma, valor: valorNum, quem, chave_idempotencia: chave });
      aoFechar();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Dialogo
      aberto
      titulo={soValor ? "Pagar uma parte do fiado" : "Pagar uma parte da comanda"}
      aoFechar={aoFechar}
      rodape={
        <>
          <Button variant="fantasma" onClick={aoFechar}>
            Voltar
          </Button>
          {modo === "produto" ? (
            <Button disabled={!algum || sobraPequena} onClick={() => (fechaTudo ? aoReceber() : aoReceber(separarParte(c, qtd)))}>
              <Receipt className="size-4" /> Receber · {moeda(fechaTudo ? contas.falta : total)}
            </Button>
          ) : (
            <Button data-principal disabled={salvando || !valorNum} onClick={() => void pagarValor()}>
              <HandCoins className="size-4" /> {salvando ? "Registrando…" : `Registrar pagamento · ${moeda(valorNum ?? 0)}`}
            </Button>
          )}
        </>
      }
    >
      {/* escolha: pagar escolhendo os produtos ou digitando um valor (no fiado, só valor) */}
      <div role="radiogroup" aria-label="Como vai pagar" className={cn("mb-3 grid grid-cols-2 gap-2", soValor && "hidden")}>
        {(
          [
            ["produto", "Escolher produtos"],
            ["valor", "Digitar um valor"],
          ] as const
        ).map(([m, rotulo]) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={modo === m}
            onClick={() => (setModo(m), setErro(null))}
            className={cn("min-h-11 rounded-xl border px-3 text-sm font-semibold", modo === m ? "border-verde bg-verde text-creme" : "border-linha bg-superficie text-verde")}
          >
            {rotulo}
          </button>
        ))}
      </div>
      {contas.pago > 0 && (
        <p className="mb-3 text-sm text-verde">
          Total {moeda(contas.total)} · já pago {moeda(contas.pago)} · <strong>falta {moeda(contas.falta)}</strong>
        </p>
      )}

      {modo === "produto" ? (
        <>
          <p className="mb-3 text-sm text-texto-suave">Toque no + para escolher o que vai ser pago agora. Vai para o PDV e, ao concluir, sai da comanda.</p>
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
          {fechaTudo && (
            <Aviso className="mt-3">
              Escolheu tudo: a comanda fecha no PDV{contas.pago > 0 ? " e o que já foi pago por valor vai junto" : ""}
              {Number(c.desconto ?? 0) > 0 ? `${contas.pago > 0 ? "; o" : ". O"} desconto da comanda também vai` : ""}.
            </Aviso>
          )}
          {Number(c.desconto ?? 0) > 0 && algum && !todos && (
            <p className="mt-3 text-xs text-texto-suave">O desconto da comanda ({rotuloDescontoComanda(c)}) continua na mesa e entra quando o resto for recebido.</p>
          )}
          {sobraPequena && sobra !== null && (
            <Aviso tom="erro" className="mt-3">
              Já pagaram {moeda(contas.pago)} por valor. Com esses produtos, o que sobra na mesa ({moeda(sobra)}) fica menor que isso. Escolha menos produtos ou escolha todos.
            </Aviso>
          )}
        </>
      ) : (
        <div className="grid gap-3">
          <Campo rotulo="Valor pago agora">
            {(id) => (
              <div className="flex items-center gap-2">
                <Input id={id} autoFocus inputMode="decimal" placeholder="R$" value={valor} onChange={(e) => setValor(e.target.value)} className="min-w-0 flex-1" />
                <button type="button" className="shrink-0 text-sm font-medium text-marrom underline" onClick={() => setValor(paraCampo(contas.falta, 2))}>
                  Tudo que falta ({moeda(contas.falta)})
                </button>
              </div>
            )}
          </Campo>
          <div role="radiogroup" aria-label="Forma de pagamento" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {FORMAS_VALOR.map((f) => (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={forma === f}
                onClick={() => setForma(f)}
                className={cn("min-h-10 rounded-xl border px-2 text-sm font-semibold", forma === f ? "border-verde bg-verde text-creme" : "border-linha bg-superficie text-verde")}
              >
                {ROTULO_FORMA[f]}
              </button>
            ))}
          </div>
          {forma === "dinheiro" && (
            <Campo rotulo="Recebido em dinheiro (para o troco)">
              {(id) => <Input id={id} inputMode="decimal" placeholder="Opcional" value={recebido} onChange={(e) => setRecebido(e.target.value)} />}
            </Campo>
          )}
          {troco !== null && <p className="text-lg font-semibold text-sucesso">Troco {moeda(troco)}</p>}
          {valorNum !== null && valorNum > 0 && valorNum <= contas.falta + 0.005 && (
            <p className="text-sm text-verde">
              Depois deste pagamento, falta <strong>{moeda(Math.max(0, contas.falta - valorNum))}</strong> na comanda.
            </p>
          )}
          <p className="text-xs text-texto-suave">
            {soValor
              ? "O valor fica anotado no fiado. Quando o fiado for recebido no PDV, a venda sai com todos os itens e esse valor já entra no pagamento, sem cobrar de novo."
              : "O valor fica anotado na comanda. Ao fechar a comanda no PDV, a venda sai com todos os itens e esse valor já entra no pagamento, sem cobrar de novo."}
          </p>
          {erro && <Aviso tom="erro">{erro}</Aviso>}
        </div>
      )}
    </Dialogo>
  );
}

// o total do que fica na mesa depois de receber esta parte (com as promoções)
function restoDaComanda(c: Comanda, parte: Parte, calcular: Calcular): number {
  const tirar = new Map(parte.parte.map((x) => [x.item_id, x.quantidade]));
  const itens = c.itens
    .map((i) => ({ ...i, quantidade: Number(i.quantidade) - (tirar.get(i.id) ?? 0) }))
    .filter((i) => i.quantidade > 0);
  const total = Math.round(itens.reduce((s, i) => s + i.quantidade * Number(i.preco_unitario), 0) * 100) / 100;
  return calcular({ ...c, itens, total, pago: 0, pagamentos: [] }).total;
}

// Fiado (0104): nome de quem vai pagar (obrigatório) e uma observação. Pede a senha de um administrador.
function VirarFiado({ comanda: c, falta, quem, aoFechar, aoVirar }: { comanda: Comanda; falta: number; quem?: string; aoFechar: () => void; aoVirar: () => void }) {
  const [nome, setNome] = useState(c.nome ?? "");
  const [obs, setObs] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  async function virar() {
    setErro(null);
    if (!nome.trim()) return setErro("Escreva o nome de quem vai pagar o fiado.");
    setSalvando(true);
    try {
      await executar("comanda_virar_fiado", { id: c.id, nome: nome.trim(), obs: obs.trim(), quem });
      aoVirar();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }
  return (
    <Dialogo
      aberto
      titulo={`Passar ${rotuloComanda(c)} para fiado`}
      aoFechar={aoFechar}
      rodape={
        <>
          <Button variant="fantasma" onClick={aoFechar}>
            Voltar
          </Button>
          <Button data-principal disabled={salvando || !nome.trim()} onClick={() => void virar()}>
            <Wallet className="size-4" /> {salvando ? "Passando…" : "Passar para fiado"}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <p className="text-sm text-verde">
          Vai ficar devendo <strong>{moeda(falta)}</strong>. A comanda sai da mesa e vai para a aba Fiado. Estoque e caixa só mudam quando o fiado for recebido no PDV.
        </p>
        <Campo rotulo="Nome de quem vai pagar">
          {(id) => <Input id={id} autoFocus maxLength={60} placeholder="Ex.: João da oficina" value={nome} onChange={(e) => setNome(e.target.value)} />}
        </Campo>
        <Campo rotulo="Observação (opcional)">
          {(id) => <Input id={id} maxLength={200} placeholder="Ex.: paga na sexta, WhatsApp" value={obs} onChange={(e) => setObs(e.target.value)} />}
        </Campo>
        {erro && <Aviso tom="erro">{erro}</Aviso>}
      </div>
    </Dialogo>
  );
}

// JUNTAR CONTAS (0122): escolhe as outras contas abertas (mesa, comanda com
// nome ou fiado) e os produtos delas vêm para esta. Nada é cobrado nem sai do
// estoque agora; a outra conta fica guardada como "juntada".
function JuntarContas({ destino: d, outras, calcular, quem, aoFechar }: { destino: Comanda; outras: Comanda[]; calcular: Calcular; quem?: string; aoFechar: () => void }) {
  const { confirmarComSenha, desbloqueado } = useSenha();
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [chave] = useState(() => crypto.randomUUID());
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const escolhidas = outras.filter((o) => marcadas.has(o.id));
  // o desconto da outra conta (0131) não vem junto: só os produtos e o que foi pago
  const semDesconto = (o: Comanda) => calcular({ ...o, desconto: null, desconto_tipo: null });
  const somaTotal = Math.round(escolhidas.reduce((s, o) => s + semDesconto(o).falta, 0) * 100) / 100;
  const temFiado = d.status === "fiado" || escolhidas.some((o) => o.status === "fiado");
  const alternar = (id: string) =>
    setMarcadas((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  async function juntar() {
    setErro(null);
    // fiado envolvido: muda quem deve, então pede a senha de um administrador
    if (temFiado && !desbloqueado && !(await confirmarComSenha(`Juntar ${escolhidas.map(rotuloConta).join(", ")} em ${rotuloConta(d)}`))) return;
    setSalvando(true);
    try {
      await executar("comanda_juntar", { destino_id: d.id, origens: escolhidas.map((o) => o.id), quem, chave_idempotencia: chave });
      aoFechar();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }
  return (
    <Dialogo
      aberto
      titulo={`Juntar em ${rotuloConta(d)}`}
      aoFechar={aoFechar}
      rodape={
        <>
          <Button variant="fantasma" onClick={aoFechar}>
            Voltar
          </Button>
          <Button disabled={escolhidas.length === 0 || salvando} onClick={() => void juntar()}>
            <Merge className="size-4" /> {salvando ? "Juntando…" : `Juntar ${escolhidas.length || ""} · ${moeda(somaTotal)}`}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-texto-suave">
        Marque as contas que vão vir para {d.status === "fiado" ? "este fiado" : "esta conta"}. Os produtos e o que já foi pago por valor passam para cá, do jeito que foram lançados. A outra conta sai da lista (a mesa fica livre) e fica guardada como juntada.
        {d.status === "fiado" ? " Continua no fiado de " + (d.nome ?? "") + "." : ""}
      </p>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <ul className="grid gap-2">
        {outras.map((o) => {
          const contas = semDesconto(o);
          const sim = marcadas.has(o.id);
          return (
            <li key={o.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={sim}
                onClick={() => alternar(o.id)}
                className={cn("flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left", sim ? "border-verde bg-verde/10" : "border-linha bg-superficie hover:border-verde")}
              >
                <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-md border", sim ? "border-verde bg-verde text-creme" : "border-linha")}>{sim && <Check className="size-4" />}</span>
                {o.status === "fiado" && <Wallet className="size-4 shrink-0 text-marrom" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold text-verde">{rotuloConta(o)}</span>
                  <span className="block truncate text-xs text-texto-suave">
                    {agruparItensComanda(o.itens)
                      .map((g) => `${numero(g.quantidade)} × ${g.item.descricao}`)
                      .join(" · ") || "sem produtos"}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-bold text-verde tabular-nums">{moeda(contas.falta)}</span>
                  {contas.pago > 0 && <span className="block text-xs text-sucesso">já pagou {moeda(contas.pago)}</span>}
                  {Number(o.desconto ?? 0) > 0 && <span className="block text-xs text-texto-suave">sem o desconto de {rotuloDescontoComanda(o)}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Dialogo>
  );
}
