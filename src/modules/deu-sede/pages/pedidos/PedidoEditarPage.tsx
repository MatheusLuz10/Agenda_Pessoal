import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Save } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { Button, LinkBotao } from "@/modules/deu-sede/components/ui/button";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Input } from "@/modules/deu-sede/components/ui/input";
import { CampoBusca } from "@/modules/deu-sede/components/ui/filtros";
import { Confirmar } from "@/modules/deu-sede/components/ui/dialogo";
import { Secao } from "@/modules/deu-sede/components/ui/secao";
import { rota } from "@/modules/deu-sede/config/modules";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { useCadastros } from "@/modules/deu-sede/data/hooks";
import { registrarAtividade } from "@/modules/deu-sede/data/atividades";
import type { Cadastros, EdicaoPedido, Embalagem, FornecedorProduto, ItemEstoque, PedidoDetalhe } from "@/modules/deu-sede/data/tipos";
import { pedidoPermiteEditarItens } from "@/modules/deu-sede/domain/status";
import { arredondar, contemBusca, descreverEmbalagem, lerDecimal, moeda, paraCampo } from "@/modules/deu-sede/domain/formatos";
import { cn } from "@/lib/utils";
import { Contador } from "./Contador";
import { precoDePartida } from "./precoBase";

/** Uma linha da lista: produto que já está no pedido ou que pode entrar. */
interface Linha {
  chave: string;
  itemId: string | null;
  produtoId: string;
  nome: string;
  detalhe: string;
  tipo: Embalagem;
  unidades: number;
  /** quantidade e valor de quando a tela abriu (só itens do pedido) */
  qtdAntes: number | null;
  precoAntes: number | null;
  precoPartida: number | null;
  /** desconto que o item já tinha (no total, igual ao banco: nunca maior que o item) */
  desconto: number;
}

interface Marcado {
  qtd: string;
  preco: string;
}

// Editar os produtos de um pedido já feito: a mesma lista do Montar pedido,
// começando com o que está no pedido. Desmarcar tira, marcar acrescenta.
export function PedidoEditarPage() {
  const { id = "" } = useParams();
  const pedido = useConsulta<PedidoDetalhe | null>("obter_pedido", { id });
  const { dados: cad, vinculosPorFornecedor, erro } = useCadastros();
  const estoque = useConsulta<ItemEstoque[]>("estoque");

  const falha = pedido.erro ?? erro ?? estoque.erro;
  if (falha) return <Aviso tom="erro">{falha}</Aviso>;
  if (pedido.dados === undefined || !cad || !estoque.dados) return <Carregando />;
  const p = pedido.dados;
  if (!p) return <Aviso tom="erro">Pedido não encontrado.</Aviso>;

  const recebido = p.recebimentos.some((r) => !r.cancelado_em);
  if (!pedidoPermiteEditarItens(p.status) || recebido) {
    return (
      <>
        <PageHeader title={`Editar pedido ${p.numero_formatado}`} />
        <Aviso tom="atencao">
          {p.status === "cancelado"
            ? "Pedido cancelado: os produtos não mudam mais."
            : p.status === "recebido"
              ? "Pedido concluído: os produtos não mudam mais."
              : "Este pedido já tem recebimento: os produtos não mudam mais. Faça outro pedido para o que faltar."}{" "}
          <Link to={rota("pedidos", p.id)} className="font-semibold underline">
            Voltar ao pedido
          </Link>
        </Aviso>
      </>
    );
  }
  return (
    <Editor
      // recomeça se o pedido mudar por fora
      key={`${p.id}:${p.itens.map((i) => `${i.id}=${i.quantidade_embalagens}x${i.preco_embalagem}`).join(",")}`}
      pedido={p}
      cad={cad}
      vinculos={vinculosPorFornecedor.get(p.fornecedor_id ?? "") ?? []}
      estoque={estoque.dados}
    />
  );
}

function Editor({ pedido, cad, vinculos, estoque }: { pedido: PedidoDetalhe; cad: Cadastros; vinculos: FornecedorProduto[]; estoque: ItemEstoque[] }) {
  const navigate = useNavigate();
  const [busca, setBusca] = useState("");
  const [soMarcados, setSoMarcados] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [marcados, setMarcados] = useState<Record<string, Marcado>>(() =>
    Object.fromEntries(
      pedido.itens.map((i) => [`i:${i.id}`, { qtd: paraCampo(Number(i.quantidade_embalagens)), preco: Number(i.preco_embalagem) > 0 ? paraCampo(Number(i.preco_embalagem), 2) : "" }]),
    ),
  );

  const linhas = useMemo<Linha[]>(() => {
    const custoEntrada = new Map(estoque.map((e) => [e.produto_id, e.ultimo_custo_unitario]));
    const produtos = new Map(cad.produtos.map((x) => [x.id, x]));
    const doPedido: Linha[] = pedido.itens
      .map((i) => {
        const prod = produtos.get(i.produto_id);
        return {
          chave: `i:${i.id}`,
          itemId: i.id,
          produtoId: i.produto_id,
          nome: i.produto_nome,
          detalhe: [prod?.codigo, descreverEmbalagem(i.tipo_embalagem, i.unidades_por_embalagem)].filter(Boolean).join(" · "),
          tipo: i.tipo_embalagem,
          unidades: i.unidades_por_embalagem,
          qtdAntes: Number(i.quantidade_embalagens),
          precoAntes: Number(i.preco_embalagem),
          precoPartida: Number(i.preco_embalagem) > 0 ? Number(i.preco_embalagem) : null,
          desconto: Number(i.desconto_valor) || 0,
        };
      })
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    const noPedido = new Set(pedido.itens.map((i) => i.produto_id));
    const outros: Linha[] = cad.produtos
      .filter((x) => x.ativo && !noPedido.has(x.id))
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
      .map((x) => {
        const b = precoDePartida(x, vinculos, custoEntrada);
        return {
          chave: `p:${x.id}`,
          itemId: null,
          produtoId: x.id,
          nome: x.nome,
          detalhe: [x.codigo, descreverEmbalagem(b.tipo, b.unidades), b.origem].filter(Boolean).join(" · "),
          tipo: b.tipo,
          unidades: b.unidades,
          qtdAntes: null,
          precoAntes: null,
          precoPartida: b.preco,
          desconto: 0,
        };
      });
    return [...doPedido, ...outros];
  }, [pedido.itens, cad.produtos, vinculos, estoque]);

  const calc = linhas.map((l) => {
    const m = marcados[l.chave];
    const preco = m ? lerDecimal(m.preco) : null;
    const qtd = m ? lerDecimal(m.qtd) : null;
    const total = m && preco !== null && qtd !== null && !Number.isNaN(preco) && !Number.isNaN(qtd) ? arredondar(arredondar(preco * qtd) - Math.min(l.desconto, arredondar(preco * qtd))) : null;
    return { l, m, preco, qtd, total };
  });
  const produtosPorId = new Map(cad.produtos.map((x) => [x.id, x]));
  const visiveis = calc.filter(({ l, m }) => (!soMarcados || m) && contemBusca(busca, l.nome, produtosPorId.get(l.produtoId)?.codigo, produtosPorId.get(l.produtoId)?.marca));
  const escolhidas = calc.filter((c) => c.m);
  const totalNovo = arredondar(escolhidas.reduce((s, c) => s + (c.total ?? 0), 0) - Number(pedido.desconto_geral) + Number(pedido.frete));
  const totalAntes = Number(pedido.valor_total);

  // o que muda (para o resumo e para saber se tem algo a salvar)
  const entram = escolhidas.filter((c) => !c.l.itemId);
  const saem = calc.filter((c) => c.l.itemId && !c.m);
  const mudam = escolhidas.filter((c) => c.l.itemId && (c.qtd !== c.l.qtdAntes || arredondar(c.preco ?? 0) !== c.l.precoAntes));
  const aOrcar = escolhidas.filter((c) => !(c.preco !== null && c.preco > 0)).length;
  const textoPreco = (v: number | null) => (v !== null && v > 0 ? moeda(v) : "a orçar");
  const temMudanca = entram.length + saem.length + mudam.length > 0;
  const jaEnviado = ["enviado", "confirmado", "em_transporte"].includes(pedido.status);

  const marcar = (chave: string, m: Marcado | null) =>
    setMarcados((x) => {
      const novos = { ...x };
      if (m) novos[chave] = m;
      else delete novos[chave];
      return novos;
    });

  function revisar() {
    if (escolhidas.length === 0) return setErro("O pedido precisa de ao menos um produto. Para desistir de tudo, cancele o pedido.");
    for (const c of escolhidas) {
      if (c.qtd === null || Number.isNaN(c.qtd) || c.qtd <= 0) return setErro(`Informe a quantidade de "${c.l.nome}".`);
      // sem valor: fica como solicitação de orçamento
      if (c.preco !== null && (Number.isNaN(c.preco) || c.preco < 0)) return setErro(`Valor inválido em "${c.l.nome}".`);
    }
    setErro(null);
    setConfirmar(true);
  }

  async function salvar() {
    const r = await executar<EdicaoPedido>("editar_itens_pedido", {
      id: pedido.id,
      itens: escolhidas.map((c) =>
        c.l.itemId
          ? { id: c.l.itemId, quantidade_embalagens: c.qtd, preco_embalagem: c.preco ?? 0 }
          : { produto_id: c.l.produtoId, tipo_embalagem: c.l.tipo, unidades_por_embalagem: c.l.unidades, quantidade_embalagens: c.qtd, preco_embalagem: c.preco ?? 0 },
      ),
    });
    if (r.mudou) {
      registrarAtividade(
        "pedidos",
        "editou_pedido",
        `Alterou os produtos do pedido ${pedido.numero_formatado} — ${pedido.fornecedor_nome} — ${moeda(r.total_antes)} → ${moeda(r.total_depois)}`,
        { pedido_id: pedido.id, pedido: pedido.numero_formatado, entrou: r.entrou ?? [], saiu: r.saiu ?? [], mudou: r.mudou_itens ?? [], conta: r.conta },
      );
    }
    navigate(rota("pedidos", pedido.id), { state: { edicao: r } });
  }

  const grupo = (titulo: string, itens: typeof visiveis) =>
    itens.length > 0 && (
      <>
        <li className="bg-fundo px-3 py-1.5 text-xs font-semibold tracking-wide text-texto-suave uppercase">{titulo}</li>
        {itens.map(({ l, m, total }) => (
          <li
            key={l.chave}
            className={cn(
              "grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:grid-cols-[auto_minmax(0,1fr)_7.5rem_9rem_7rem]",
              m ? "bg-offwhite" : "bg-superficie",
            )}
          >
            <input
              type="checkbox"
              className="size-5 accent-verde"
              checked={!!m}
              onChange={(e) =>
                marcar(l.chave, e.target.checked ? { qtd: l.qtdAntes !== null ? paraCampo(l.qtdAntes) : "1", preco: paraCampo(l.precoPartida, 2) } : null)
              }
              aria-label={`${l.itemId ? "Manter" : "Acrescentar"} ${l.nome}`}
            />
            <div className="min-w-0">
              <p className={cn("font-medium break-words text-verde", l.itemId && !m && "text-texto-suave line-through")}>
                {l.nome}
                {l.itemId && !m && <Badge tone="perigo" className="ml-2 no-underline">sai do pedido</Badge>}
                {!l.itemId && m && <Badge tone="amarelo" className="ml-2">entra</Badge>}
              </p>
              <p className="text-xs text-texto-suave">{l.detalhe}</p>
            </div>
            <div className="col-start-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:contents">
              <Input
                aria-label={`Valor por embalagem de ${l.nome}`}
                inputMode="decimal"
                placeholder="a orçar"
                className="h-10"
                value={m?.preco ?? paraCampo(l.precoPartida, 2)}
                onChange={(e) => marcar(l.chave, { qtd: m?.qtd ?? (l.qtdAntes !== null ? paraCampo(l.qtdAntes) : "1"), preco: e.target.value })}
              />
              <Contador
                nome={l.nome}
                valor={m?.qtd ?? ""}
                aoMudar={(qtd) => marcar(l.chave, qtd === null ? null : { preco: m?.preco ?? paraCampo(l.precoPartida, 2), qtd })}
              />
              <p
                className={cn(
                  "col-span-2 text-right font-semibold text-verde tabular-nums sm:col-span-1",
                  total === null && !m && "hidden sm:block",
                  m && !(total !== null && total > 0) && "text-sm font-medium text-marrom",
                )}
              >
                {!m ? "—" : total !== null && total > 0 ? moeda(total) : "a orçar"}
              </p>
            </div>
          </li>
        ))}
      </>
    );

  const linhaResumo = (c: (typeof calc)[number]) => `${paraCampo(c.qtd)} × ${c.l.nome}`;

  return (
    <>
      <PageHeader
        title={`Editar pedido ${pedido.numero_formatado}`}
        description={`${pedido.fornecedor_nome} · desmarque para tirar, marque para acrescentar, mude quantidade e valor.`}
        actions={
          <LinkBotao to={rota("pedidos", pedido.id)} variant="contorno">
            Voltar sem salvar
          </LinkBotao>
        }
      />
      {jaEnviado && (
        <Aviso tom="atencao" className="mb-4">
          Este pedido já foi enviado ao fornecedor. Depois de salvar, mande a lista nova pelo WhatsApp (botão “Reenviar no WhatsApp” no pedido).
        </Aviso>
      )}
      <div className="grid gap-5">
        <Secao titulo="Produtos" descricao="Os do pedido vêm primeiro. Valor por embalagem: o do pedido, ou o preço do fornecedor / último custo para os que entram.">
          <div className="sticky top-0 z-20 -mx-4 mb-3 flex flex-col gap-2 bg-superficie px-4 py-2 sm:-mx-5 sm:flex-row sm:items-center sm:px-5">
            <CampoBusca valor={busca} aoMudar={setBusca} placeholder="Pesquisar produto para acrescentar" className="sm:flex-1" />
            <label className="flex h-11 items-center gap-2 text-sm font-medium text-verde">
              <input type="checkbox" className="size-5 accent-verde" checked={soMarcados} onChange={(e) => setSoMarcados(e.target.checked)} />
              Só os marcados ({escolhidas.length})
            </label>
          </div>
          <div className="overflow-hidden rounded-xl border border-linha">
            <div className="hidden grid-cols-[auto_minmax(0,1fr)_7.5rem_9rem_7rem] gap-x-3 border-b border-linha bg-fundo px-3 py-2 text-xs font-semibold tracking-wide text-texto-suave uppercase sm:grid">
              <span className="w-5" />
              <span>Produto</span>
              <span>Valor/emb.</span>
              <span>Qtd.</span>
              <span className="text-right">Total</span>
            </div>
            {visiveis.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-texto-suave">Nenhum produto encontrado.</p>
            ) : (
              <ul className="divide-y divide-linha" aria-label="Produtos">
                {grupo("No pedido", visiveis.filter((c) => c.l.itemId))}
                {grupo("Acrescentar outros produtos", visiveis.filter((c) => !c.l.itemId))}
              </ul>
            )}
          </div>
        </Secao>

        {erro && <Aviso tom="erro">{erro}</Aviso>}
        <div className="sticky bottom-20 z-10 flex items-center justify-between gap-2 rounded-xl border border-linha bg-superficie p-2 shadow-lg sm:gap-3 sm:p-3 lg:bottom-4">
          <p className="min-w-0 leading-tight text-verde">
            <span className="block text-xs sm:text-sm">
              {escolhidas.length} {escolhidas.length === 1 ? "produto" : "produtos"}
              {aOrcar > 0 && ` (${aOrcar} a orçar)`} · antes {moeda(totalAntes)}
            </span>
            <strong className="text-base tabular-nums sm:text-lg">
              <span className="hidden sm:inline">Total </span>
              {moeda(totalNovo)}
            </strong>
          </p>
          <Button className="h-11 shrink-0 px-4 sm:h-13 sm:px-6 sm:text-base" aria-label="Salvar alterações" onClick={revisar} disabled={!temMudanca}>
            <Save className="size-5" /> Salvar<span className="hidden sm:inline"> alterações</span>
          </Button>
        </div>
      </div>

      <Confirmar
        aberto={confirmar}
        titulo={`Salvar o pedido ${pedido.numero_formatado}?`}
        mensagem={
          <div className="flex flex-col gap-2">
            {entram.length > 0 && (
              <p>
                <strong>Entram:</strong> {entram.map(linhaResumo).join("; ")}
              </p>
            )}
            {saem.length > 0 && (
              <p>
                <strong>Saem:</strong> {saem.map((c) => `${paraCampo(c.l.qtdAntes)} × ${c.l.nome}`).join("; ")}
              </p>
            )}
            {mudam.length > 0 && (
              <p>
                <strong>Mudam:</strong>{" "}
                {mudam
                  .map((c) => {
                    const mudouQtd = c.qtd !== c.l.qtdAntes;
                    const mudouPreco = arredondar(c.preco ?? 0) !== c.l.precoAntes;
                    return `${c.l.nome}: ${mudouQtd ? `${paraCampo(c.l.qtdAntes)} → ${paraCampo(c.qtd)}` : ""}${mudouQtd && mudouPreco ? ", " : ""}${mudouPreco ? `${textoPreco(c.l.precoAntes)} → ${textoPreco(c.preco)}` : ""}`;
                  })
                  .join("; ")}
              </p>
            )}
            <p className="font-semibold">
              Total{aOrcar > 0 ? " (com preço)" : ""}: {moeda(totalAntes)} → {moeda(totalNovo)}
            </p>
            {aOrcar > 0 && <p className="text-sm">{aOrcar === 1 ? "1 produto continua" : `${aOrcar} produtos continuam`} sem valor (solicitação de orçamento).</p>}
            <p className="text-sm text-texto-suave">
              Se o pedido está em Contas a pagar, a conta acompanha o novo total (pago à vista: a diferença sai ou volta para o caixa).
              {jaEnviado && " Depois, mande a lista nova ao fornecedor."}
            </p>
          </div>
        }
        textoConfirmar="Salvar alterações"
        aoFechar={() => setConfirmar(false)}
        aoConfirmar={salvar}
      />
    </>
  );
}
