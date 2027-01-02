import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ClipboardList, Flame, LayoutDashboard, Minus, Pencil, Plus, Printer, ShoppingCart, Split, Trash2, Truck, X } from "lucide-react";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { CampoBusca } from "@/modules/deu-sede/components/ui/filtros";
import { Campo, Input, Interruptor, Select } from "@/modules/deu-sede/components/ui/input";
import { Confirmar, Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { Secao } from "@/modules/deu-sede/components/ui/secao";
import { FiltroPeriodo } from "@/modules/deu-sede/components/FiltroPeriodo";
import { chamar, executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { PendenteOffline } from "@/modules/deu-sede/data/offline";
import { StatusOffline } from "@/modules/deu-sede/components/StatusOffline";
import type { FormaPagamento, PartePagamento, ProdutoPdv, ResumoVendas, Venda, VendaResumo } from "@/modules/deu-sede/data/tipos";
// pagar parte da comanda por valor (0103)
import { juntarPagamentos, pagoComanda } from "@/modules/deu-sede/domain/comandas";
import { contaPartes, FORMAS_PAGAMENTO, precoBaseItem, precoItem, precoTabela, ROTULO_FORMA, soCarteira, subtotalItem, totaisCarrinho, unidadesDoItem, descontoAutomatico, descreverRegra, aplicarPromocoes, linhasPromocaoCarrinho, descreverPromocao, type ItemCarrinho, type RegraDesconto, type PromocaoProduto } from "@/modules/deu-sede/domain/pdv";
import { periodoDoAtalho, type Periodo } from "@/modules/deu-sede/domain/periodo";
import { apagarVendaAberta, guardarVendaAberta, lerVendaAberta, type VendaAberta } from "@/modules/deu-sede/domain/vendaAberta";
import { useNovosPedidosSite } from "@/modules/deu-sede/data/pedidosSite";
import type { PedidoSite } from "@/modules/deu-sede/domain/entrega";
import { pedidoSiteParaCarrinho } from "@/modules/deu-sede/domain/pedidoSite";
import { PedidosSitePainel } from "@/modules/deu-sede/pages/PedidosSitePainel";
import { DESCRICAO_TAXA, guardarTaxas, lerTaxas, padraoDaForma, pctDaForma, valorTaxa, type ConfigTaxas, type QuemPaga } from "@/modules/deu-sede/domain/taxaCartao";
import { contemBusca, dataBR, dataHoraBR, descreverEmbalagem, lerDecimal, moeda, numero, paraCampo } from "@/modules/deu-sede/domain/formatos";
import { PessoaAtual, useSenha } from "@/modules/deu-sede/senha";
import { semAdmin, soVenda } from "@/modules/deu-sede/soVenda";
import { cn } from "@/lib/utils";
import { veBraseiro } from "@/modules/deu-sede/acessoBraseiro";
import { DEU_SEDE_BASE } from "@/modules/deu-sede/config/modules";
import { BuscaProdutoPdv } from "@/modules/deu-sede/components/BuscaProdutoPdv";
import { BotoesDia, RelogioPdv } from "@/modules/deu-sede/components/EntradaExpediente";
import { diasNoPeriodo, duracao, horaDaEntrada, horaDePico, horasEMinutos, minutosTrabalhados, type DadosExpediente, type DiaExpediente, type RelatorioFechamento } from "@/modules/deu-sede/domain/expediente";
import { CalculadoraPdv } from "@/modules/deu-sede/components/CalculadoraPdv";
import { semEnterNosBotoes } from "@/modules/deu-sede/domain/semEnterNosBotoes";
import { ItemOutroDialogo } from "@/modules/deu-sede/components/ItemOutroDialogo";
import { lerChurrasquinho } from "@/modules/deu-sede/domain/churrasquinho";
import { MarcaDagua } from "@/components/layout/MarcaDagua";
import { DescansoPromocoes } from "@/modules/deu-sede/components/DescansoPromocoes";
import { ComandasPainel } from "@/modules/deu-sede/pages/ComandasPainel";
import { PontosClientePdv } from "@/modules/deu-sede/components/PontosClientePdv";
import { VirarComandaDialogo } from "@/modules/deu-sede/pages/VirarComanda";
import { comandaParaCarrinho, rotuloComanda, type Comanda } from "@/modules/deu-sede/domain/comandas";
import { descontoComandaParaVenda } from "@/modules/deu-sede/domain/comandas";
import { foneBonito, foneFidelidade } from "@/modules/deu-sede/domain/fidelidade";


const agoraISO = () => new Date().toISOString();

export function PdvPage() {
  const [abaEscolhida, setAba] = useState<"vender" | "comandas" | "site" | "vendas">("vender");
  // pedidos do site (0091): quantos novos e aviso sonoro quando chega
  const novosSite = useNovosPedidosSite();
  // atendente sem autorização: só Vender e Comandas (a aba Vendas, com a lista e os totais, some)
  const { operador, autorizador } = useSenha();
  const atendente = soVenda(operador, autorizador);
  const aba = atendente && abaEscolhida === "vendas" ? "vender" : abaEscolhida;
  const produtosPdv = useConsulta<ProdutoPdv[]>("pdv_produtos");
  // "Fechar e receber" da comanda: os itens vão para o carrinho do PDV
  // "Receber parte": só os itens escolhidos (parte); eles saem da comanda quando a venda for concluída
  function receberComanda(c: Comanda, parte?: { parte: { item_id: string; quantidade: number }[]; itens: Comanda["itens"] }) {
    const atual = lerVendaAberta();
    if (atual?.carrinho?.length && !window.confirm("Já tem uma venda em andamento no PDV. Trocar pelos itens da comanda?")) return;
    // desconto dado na comanda (0131): vai para o "Desconto" da venda quando a comanda toda é recebida
    const descontoDaComanda = parte ? null : descontoComandaParaVenda(c);
    guardarVendaAberta({
      carrinho: comandaParaCarrinho(parte ? { ...c, itens: parte.itens } : c, Array.isArray(produtosPdv.dados) ? produtosPdv.dados : []),
      desconto: descontoDaComanda?.desconto ?? "",
      descontoTipo: descontoDaComanda?.descontoTipo ?? "valor",
      // a senha do desconto já foi pedida na comanda
      descontoLiberado: descontoDaComanda !== null,
      forma: "dinheiro",
      recebido: "",
      cliente: c.nome ?? "",
      chave: crypto.randomUUID(),
      dividir: false,
      partes: [],
      entrega: false,
      frete: "",
      semAutomatico: false,
      aberta_em: c.aberta_em || null,
      comanda: {
        id: c.id,
        rotulo: rotuloComanda(c),
        ...(parte ? { parte: parte.parte } : {}),
        // pago por valor (0103): vai junto no pagamento da venda que fecha a comanda
        ...(!parte && pagoComanda(c) > 0 ? { pago: (c.pagamentos ?? []).map((g) => ({ forma: g.forma, valor: Number(g.valor) })) } : {}),
        // observação da comanda (0118): vai junto para a venda que fecha a comanda
        ...(!parte && c.observacao?.trim() ? { observacao: c.observacao.trim() } : {}),
      },
    });
    setAba("vender");
  }
  // "Receber no caixa" do pedido do site: itens, cliente e frete vão para o PDV
  function receberPedidoSite(p: PedidoSite) {
    const atual = lerVendaAberta();
    if (atual?.carrinho?.length && !window.confirm("Já tem uma venda em andamento no PDV. Trocar pelos itens do pedido do site?")) return;
    const taxa = p.tipo === "entrega" && p.taxa_entrega !== null ? Number(p.taxa_entrega) : 0;
    guardarVendaAberta({
      carrinho: pedidoSiteParaCarrinho(p, Array.isArray(produtosPdv.dados) ? produtosPdv.dados : []),
      desconto: "",
      descontoTipo: "valor",
      descontoLiberado: false,
      forma: p.forma_pagamento === "cartao" ? "debito" : p.forma_pagamento,
      recebido: p.forma_pagamento === "dinheiro" && p.troco_para !== null ? String(p.troco_para).replace(".", ",") : "",
      cliente: `${p.nome} (site nº ${p.numero})`.slice(0, 80),
      fone: p.telefone ?? "",
      chave: crypto.randomUUID(),
      dividir: false,
      partes: [],
      entrega: p.tipo === "entrega",
      frete: taxa > 0 ? String(taxa).replace(".", ",") : "",
      semAutomatico: false,
      comanda: null,
      pedidoSite: { id: p.id, numero: p.numero },
      aberta_em: p.criado_em || null,
    });
    setAba("vender");
  }
  return (
    <div className="relative isolate flex h-full min-h-0 flex-col overflow-hidden bg-fundo">
      <MarcaDagua />
      <header className="relative z-20 flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-linha bg-superficie px-3 py-2 sm:px-6 sm:py-3 baixa:py-1.5">
        <div className="flex min-w-0 items-center gap-3">
          {/* Voltar leva à página inicial do app (promoções); a atendente fica no PDV */}
          {!atendente && (
            <Link
              to="/"
              className="flex size-10 shrink-0 items-center justify-center rounded-xl text-verde hover:bg-offwhite"
              aria-label="Voltar"
              title="Voltar para a página inicial"
            >
              <ArrowLeft className="size-5" />
            </Link>
          )}
          <div className="min-w-0">
            <p className="hidden text-xs font-semibold tracking-widest text-texto-suave sm:block">DEU SEDE!</p>
            <h1 className="truncate text-lg font-bold leading-tight text-verde sm:text-xl">Ponto de venda</h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {/* data e hora de Brasília passando ao vivo */}
          <RelogioPdv />
          <PessoaAtual />
          {/* iniciar e finalizar o dia (0130): só os botões; as horas aparecem no relatório (aba Vendas) */}
          <BotoesDia />
          {/* calculadora: contas rápidas sem sair da venda */}
          <CalculadoraPdv />
          {/* PDV parado: passa as promoções (o ajuste do tempo fica escondido da atendente) */}
          <DescansoPromocoes mostrarConfig={!semAdmin(operador, autorizador)} />
          {/* atalhos (só ícones): ADM da DEU SEDE! (não para a atendente, que fica só na
              venda) e Braseiro (só para quem vê o Braseiro: administradores ou autorizado) */}
          {!atendente && (
            <Link to={DEU_SEDE_BASE} aria-label="ADM da DEU SEDE!" title="ADM da DEU SEDE!" className="flex size-10 items-center justify-center rounded-xl border border-linha bg-superficie text-verde hover:bg-offwhite">
              <LayoutDashboard className="size-5" />
            </Link>
          )}
          {veBraseiro(operador, autorizador) && (
            <Link to="/braseiro" aria-label="Braseiro" title="Braseiro" className="flex size-10 items-center justify-center rounded-xl bg-[#0b0b0b] text-[#f97316] hover:opacity-90">
              <Flame className="size-5" />
            </Link>
          )}
        </div>
        <div className="flex w-full shrink-0 rounded-xl bg-offwhite p-1 sm:w-auto" role="tablist" aria-label="Seções do PDV">
          {([
            ["vender", "Vender"],
            ["comandas", "Comandas"],
            ["site", novosSite > 0 ? `Site (${novosSite})` : "Site"],
            ["vendas", "Vendas"],
          ] as const)
            .filter(([valor]) => !atendente || valor !== "vendas")
            .map(([valor, rotulo]) => (
              <button
                key={valor}
                type="button"
                role="tab"
                aria-selected={aba === valor}
                onClick={() => setAba(valor)}
                className={cn(
                  "h-10 flex-1 rounded-lg px-4 text-sm font-semibold transition-colors sm:h-9 sm:flex-none",
                  aba === valor ? "bg-verde text-creme shadow-sm" : valor === "site" && novosSite > 0 ? "bg-perigo text-white" : "text-texto-suave hover:text-texto",
                )}
              >
                {rotulo}
              </button>
            ))}
        </div>
      </header>
      <div className="relative z-20 shrink-0">
        <StatusOffline />
      </div>
      {aba === "vender" ? (
        <Vender aoIrParaComandas={() => setAba("comandas")} />
      ) : (
        <div className="relative z-20 min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">{aba === "comandas" ? <ComandasPainel aoReceber={receberComanda} /> : aba === "site" ? <PedidosSitePainel aoReceber={receberPedidoSite} /> : <Vendas />}</div>
      )}
    </div>
  );
}

/** Cigarro cadastrado em cigarros (carteira c/ 20): no PDV vende só a carteira fechada.
 *  Só com 20: cigarro com "carteira c/ 10" é a unidade = 1 carteira (ex.: Dunhil a R$ 22), vende normal. */

function Vender({ aoIrParaComandas }: { aoIrParaComandas: () => void }) {
  const { dados: produtos, erro: erroProdutos } = useConsulta<ProdutoPdv[]>("pdv_produtos");
  const { pedirSenha, confirmarComSenha, operador } = useSenha();
  // venda em andamento guardada no aparelho (volta ao abrir o PDV de novo)
  const [salvo] = useState(lerVendaAberta);
  const [carrinhoGuardado, setCarrinho] = useState<ItemCarrinho[]>(salvo?.carrinho ?? []);
  const [desconto, setDesconto] = useState(salvo?.desconto ?? "");
  const [descontoTipo, setDescontoTipo] = useState<"valor" | "porcentagem">(salvo?.descontoTipo ?? "valor");
  const [descontoLiberado, setDescontoLiberado] = useState(salvo?.descontoLiberado ?? false);
  const [forma, setForma] = useState<FormaPagamento>(salvo?.forma ?? "dinheiro");
  const [recebido, setRecebido] = useState(salvo?.recebido ?? "");
  const [cliente, setCliente] = useState(salvo?.cliente ?? "");
  // WhatsApp do cliente (0102): pontos de cliente fiel
  const [fone, setFone] = useState(salvo?.fone ?? "");
  const [chave, setChave] = useState(() => salvo?.chave ?? crypto.randomUUID());
  // comanda sendo recebida (fecha quando a venda for concluída)
  const [comanda, setComanda] = useState<VendaAberta["comanda"]>(salvo?.comanda ?? null);
  // pedido do site (0091) sendo recebido
  const [pedidoSite, setPedidoSite] = useState<VendaAberta["pedidoSite"]>(salvo?.pedidoSite ?? null);
  // o carrinho guardado usa o preço e o estoque de agora (produto atualizado)
  const carrinho = useMemo(() => {
    const porId = new Map((produtos ?? []).map((p) => [p.produto_id, p]));
    return carrinhoGuardado.map((i) => (i.avulso ? i : { ...i, produto: porId.get(i.produto.produto_id) ?? i.produto }));
  }, [carrinhoGuardado, produtos]);
  const [finalizando, setFinalizando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [virando, setVirando] = useState(false);
  const [comprovante, setComprovante] = useState<Venda | null>(null);
  const [editandoPreco, setEditandoPreco] = useState<ItemCarrinho | null>(null);
  const [editandoOutro, setEditandoOutro] = useState<ItemCarrinho | null>(null);
  const [editandoDesconto, setEditandoDesconto] = useState<ItemCarrinho | null>(null);
  const [pixGrande, setPixGrande] = useState(false);
  // celular: o pagamento abre numa tela própria (o carrinho fica limpo)
  const [pagarAberto, setPagarAberto] = useState(false);
  // janelas das opções do pagamento (para a coluna caber sem rolagem)
  const [janela, setJanela] = useState<"dividir" | "entrega" | "desconto" | "cliente" | null>(null);
  // item "Outro" (sem cadastro) e pagamento dividido (0053)
  const [outroAberto, setOutroAberto] = useState(false);
  const [dividir, setDividir] = useState(salvo?.dividir ?? false);
  const [partes, setPartes] = useState<{ forma: PartePagamento["forma"]; valor: string }[]>(salvo?.partes ?? []);
  // Entrega (0063): o frete é cobrado do cliente, mas não entra no caixa
  const [entrega, setEntrega] = useState(salvo?.entrega ?? false);
  // desconto automático (0064): a melhor regra entra sozinha; dá para tirar nesta venda
  const regras = useConsulta<RegraDesconto[]>("listar_descontos_automaticos", { so_ativos: true });
  // promoção por produto (0083): "3 Brahma por R$ 10" entra sozinha, junto com o automático
  const promocoes = useConsulta<PromocaoProduto[]>("listar_promocoes_produto", { so_ativos: true });
  const listaPromocoes = Array.isArray(promocoes.dados) ? promocoes.dados : [];
  // o que vai dentro de cada combo (para o estoque do aparelho descontar sem internet)
  const combosLidos = useConsulta<{ id: string; itens: { produto_id: string; quantidade: number }[] }[]>("listar_combos");
  const componentesDe = useMemo(
    () => new Map((Array.isArray(combosLidos.dados) ? combosLidos.dados : []).map((c) => [c.id, c.itens.map((x) => ({ produto_id: x.produto_id, quantidade: Number(x.quantidade) }))])),
    [combosLidos.dados],
  );
  const [semAutomatico, setSemAutomatico] = useState(salvo?.semAutomatico ?? false);
  // hora em que a venda foi aberta (0112): marca quando entra o primeiro item
  const [abertaEm, setAbertaEm] = useState<string | null>(salvo?.aberta_em ?? null);
  if (carrinhoGuardado.length > 0 && !abertaEm) setAbertaEm(agoraISO());
  const [regrasAbertas, setRegrasAbertas] = useState(false);
  // taxa da maquininha (guardada no aparelho)
  const [taxas, setTaxas] = useState<ConfigTaxas>(lerTaxas);
  // quem paga a taxa: o padrão de cada forma (crédito e débito separados); dá para trocar na venda
  const [trocaQuemPaga, setTrocaQuemPaga] = useState<Partial<Record<string, "cliente" | "loja">>>({});
  const [taxasAbertas, setTaxasAbertas] = useState(false);
  const [frete, setFrete] = useState(salvo?.frete ?? "");
  const carrinhoRef = useRef<HTMLDivElement>(null);
  // carrinho SEM rolagem: no computador mostra só os itens que cabem (os mais
  // novos); os anteriores ficam no botão "+N itens anteriores"
  const listaRef = useRef<HTMLUListElement>(null);
  const [escondidos, setEscondidos] = useState(0);
  const [verTodos, setVerTodos] = useState(false);
  // pagamento SEM rolagem: se mesmo compacto não couber (tela muito baixa),
  // a coluna encolhe só o necessário (como o zoom do navegador, mas só nela)
  const pagamentoMioloRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const col = pagamentoRef.current;
    const miolo = pagamentoMioloRef.current;
    if (!col || !miolo) return;
    const ajustar = () => {
      miolo.style.zoom = "";
      if (!window.matchMedia("(min-width: 1024px)").matches) return;
      const livre = col.clientHeight - parseFloat(getComputedStyle(col).paddingTop) - parseFloat(getComputedStyle(col).paddingBottom);
      const precisa = miolo.scrollHeight;
      if (precisa > livre + 1) miolo.style.zoom = String(Math.max(0.7, Math.floor((livre / precisa) * 100) / 100));
    };
    const ro = new ResizeObserver(ajustar);
    ro.observe(col);
    ajustar();
    return () => ro.disconnect();
  });
  useLayoutEffect(() => {
    const ul = listaRef.current;
    if (!ul) return;
    const ajustar = () => {
      const lis = [...ul.querySelectorAll<HTMLElement>(":scope > li[data-item]")];
      const botao = ul.querySelector<HTMLElement>(":scope > li[data-anteriores]");
      lis.forEach((li) => (li.style.display = ""));
      if (botao) botao.style.display = "none";
      // no celular a página inteira desce; só no computador a tela é fixa
      if (!window.matchMedia("(min-width: 1024px)").matches || ul.scrollHeight <= ul.clientHeight + 1) return setEscondidos(0);
      if (botao) botao.style.display = "";
      let n = 0;
      while (n < lis.length - 1 && ul.scrollHeight > ul.clientHeight + 1) lis[n++].style.display = "none";
      setEscondidos(n);
    };
    const ro = new ResizeObserver(ajustar);
    ro.observe(ul);
    ajustar();
    return () => ro.disconnect();
  }, [carrinho, comanda]);
  const pagamentoRef = useRef<HTMLDivElement>(null);
  // carrinho vazio: a tela de pagamento não aparece (e fecha ao limpar a venda, abaixo)
  const pagamentoNaTela = pagarAberto && carrinho.length > 0;
  useEffect(() => {
    guardarVendaAberta({ carrinho: carrinhoGuardado, desconto, descontoTipo, descontoLiberado, forma, recebido, cliente, fone, chave, dividir, partes, entrega, frete, semAutomatico, comanda, pedidoSite, aberta_em: abertaEm });
  }, [carrinhoGuardado, desconto, descontoTipo, descontoLiberado, forma, recebido, cliente, fone, chave, dividir, partes, entrega, frete, semAutomatico, comanda, pedidoSite, abertaEm]);
  // depois de concluir ou cancelar: carrinho e campos zerados, chave nova
  function limparVenda() {
    setPagarAberto(false);
    setComanda(null);
    setPedidoSite(null);
    setTrocaQuemPaga({});
    setCarrinho([]);
    setDesconto("");
    setDescontoTipo("valor");
    setDescontoLiberado(false);
    setRecebido("");
    setCliente("");
    setFone("");
    setDividir(false);
    setPartes([]);
    setEntrega(false);
    setFrete("");
    setSemAutomatico(false);
    setAbertaEm(null);
    setErro(null);
    setChave(crypto.randomUUID());
    apagarVendaAberta();
  }

  // Resultados da pesquisa: com estoque primeiro, depois os que têm preço (até 20).
  const valorDesconto = lerDecimal(desconto) ?? 0;
  const subtotalItens = carrinho.reduce((s, i) => s + subtotalItem(i), 0);
  const descontoManual = descontoTipo === "porcentagem" ? (subtotalItens * Math.min(100, valorDesconto)) / 100 : valorDesconto;
  const auto = semAutomatico ? null : descontoAutomatico(Array.isArray(regras.dados) ? regras.dados : [], subtotalItens, carrinho.reduce((s, i) => s + i.quantidade, 0));
  const promosAplicadas = semAutomatico ? [] : aplicarPromocoes(linhasPromocaoCarrinho(carrinho), listaPromocoes);
  const valorPromos = promosAplicadas.reduce((s, x) => s + x.valor, 0);
  const t = totaisCarrinho(carrinho, valorPromos + descontoManual + (auto?.valor ?? 0), forma, lerDecimal(recebido));
  const descontoPromos = Math.min(valorPromos, t.desconto);
  const descontoAuto = auto ? Math.min(auto.valor, t.desconto - descontoPromos) : 0;
  // pago por valor na comanda (0103): já recebido; agora se cobra só o que falta
  const jaPago = comanda && !comanda.parte ? (comanda.pago ?? []) : [];
  const valorJaPago = Math.round(jaPago.reduce((s, x) => s + Number(x.valor), 0) * 100) / 100;
  const totalAgora = Math.max(0, Math.round((t.total - valorJaPago) * 100) / 100);
  const cp = contaPartes(totalAgora, partes.map((x) => ({ forma: x.forma, valor: lerDecimal(x.valor) })));
  // no pagamento dividido o dinheiro já vai na parte dele (sem "valor recebido" nem troco)
  const valorFrete = entrega ? Math.max(0, Math.round((lerDecimal(frete) ?? 0) * 100) / 100) : 0;
  // o cliente paga produtos + frete (o troco considera os dois)
  // taxa da maquininha (débito/crédito): o cliente paga a mais ou a loja absorve
  const pctTaxa = pctDaForma(taxas, forma, dividir);
  const taxa = valorTaxa(Math.round((totalAgora + valorFrete) * 100) / 100, pctTaxa);
  const quemPagaTaxa = trocaQuemPaga[forma] ?? padraoDaForma(taxas, forma);
  const setQuemPagaTaxa = (v: "cliente" | "loja") => setTrocaQuemPaga((x) => ({ ...x, [forma]: v }));
  const taxaDoCliente = quemPagaTaxa === "cliente" ? taxa : 0;
  const aCobrar = Math.round((totalAgora + valorFrete + taxaDoCliente) * 100) / 100;
  const recebidoNum = lerDecimal(recebido);
  const troco = dividir || forma !== "dinheiro" || recebidoNum === null || recebidoNum < aCobrar ? null : Math.round((recebidoNum - aCobrar) * 100) / 100;
  function ligarDividir() {
    setDividir(true);
    setPartes([
      { forma: forma === "misto" ? "dinheiro" : forma, valor: "" },
      { forma: forma === "pix" ? "dinheiro" : "pix", valor: "" },
    ]);
  }
  const mudarParte = (n: number, c: Partial<{ forma: PartePagamento["forma"]; valor: string }>) => setPartes((ps) => ps.map((x, i) => (i === n ? { ...x, ...c } : x)));

  function adicionar(p: ProdutoPdv, unidadePedida: "unidade" | "embalagem") {
    setErro(null);
    // cigarro: só a carteira fechada (não vende mais cigarro solto)
    const unidade = soCarteira(p) ? "embalagem" : unidadePedida;
    setCarrinho((c) => {
      const i = c.find((x) => x.produto.produto_id === p.produto_id && x.unidade_venda === unidade && x.preco_manual === null);
      if (i) return c.map((x) => (x === i ? { ...x, quantidade: x.quantidade + 1 } : x));
      return [...c, { chave: crypto.randomUUID(), produto: p, unidade_venda: unidade, quantidade: 1, preco_manual: null, desconto: 0, desconto_tipo: "valor" }];
    });
  }
  const mudar = (chaveItem: string, c: Partial<ItemCarrinho>) => setCarrinho((xs) => xs.map((x) => (x.chave === chaveItem ? { ...x, ...c } : x)));

  // Cancelar item (tirar do carrinho) ou diminuir a quantidade pede a senha
  // do administrador toda vez. Aumentar não pede.
  async function mudarItem(i: ItemCarrinho, c: Partial<ItemCarrinho>) {
    if (unidadesDoItem({ ...i, ...c }) < unidadesDoItem(i) && !(await confirmarComSenha(`Diminuir a quantidade de ${i.produto.nome}`))) return;
    mudar(i.chave, c);
  }
  async function cancelarItem(i: ItemCarrinho) {
    if (!(await confirmarComSenha(`Cancelar o item ${i.produto.nome}`))) return;
    setCarrinho((c) => c.filter((x) => x.chave !== i.chave));
  }

  async function finalizar() {
    if (carrinho.length === 0) return setErro("Adicione produtos ao carrinho.");
    if (t.semPreco.length) return setErro(`Sem preço de venda: ${t.semPreco.map((i) => i.produto.nome).join(", ")}. Cadastre o preço ou digite no item.`);
    // sem estoque não trava: a venda sai e o estoque fica negativo
    const rec = lerDecimal(recebido);
    if (valorJaPago > t.total + 0.005)
      return setErro(`Já pagaram ${moeda(valorJaPago)} nesta comanda, mais que o total da venda (${moeda(t.total)}). Tire o desconto ou desfaça um pagamento na comanda.`);
    if (valorJaPago > 0 && totalAgora <= 0.005) {
      // tudo já foi pago por valor: nada a cobrar agora
    } else if (dividir) {
      const valores = partes.map((x) => lerDecimal(x.valor));
      if (partes.length < 2 || valores.some((v) => v === null || Number.isNaN(v) || v <= 0)) return setErro("Pagamento dividido: informe o valor de cada parte (ou tire a parte vazia).");
      if (Math.abs(cp.falta) > 0.005) return setErro(cp.falta > 0 ? `Falta ${moeda(cp.falta)} nas partes do pagamento.` : `As partes passam do total em ${moeda(-cp.falta)}.`);
    } else if (forma === "dinheiro" && rec !== null && rec < aCobrar) return setErro(valorFrete > 0 ? "Valor recebido menor que o total com o frete." : "Valor recebido menor que o total.");
    if (entrega && frete.trim() && (lerDecimal(frete) === null || Number.isNaN(lerDecimal(frete)) || (lerDecimal(frete) ?? 0) < 0)) return setErro("Taxa de entrega inválida.");
    const pagamentos =
      valorJaPago > 0
        ? juntarPagamentos(
            jaPago,
            totalAgora <= 0.005
              ? []
              : dividir
                ? partes.map((x) => ({ forma: x.forma, valor: lerDecimal(x.valor) ?? 0 }))
                : [{ forma: forma === "misto" ? "dinheiro" : forma, valor: Math.round((totalAgora + taxaDoCliente) * 100) / 100 }],
          )
        : dividir
          ? partes.map((x) => ({ forma: x.forma, valor: lerDecimal(x.valor) ?? 0 }))
          : null;
    // o dinheiro já pago na comanda entra no "recebido" (o troco é só do que se cobra agora)
    const dinheiroJaPago = jaPago.filter((x) => x.forma === "dinheiro").reduce((s, x) => s + Number(x.valor), 0);
    setFinalizando(true);
    setErro(null);
    try {
      const venda = await executar<Venda>("registrar_venda", {
        chave_idempotencia: chave,
        forma_pagamento: pagamentos ? "misto" : forma,
        pagamentos: pagamentos ?? undefined,
        valor_recebido: !dividir && forma === "dinheiro" && rec !== null ? (valorJaPago > 0 ? (totalAgora > 0.005 ? Math.round((rec + dinheiroJaPago) * 100) / 100 : null) : rec) : null,
        desconto: t.desconto,
        taxa_entrega: valorFrete,
        cliente,
        // hora em que a venda foi aberta (0112): vai para o recibo
        aberta_em: abertaEm ?? undefined,
        // observação da comanda (0118): fica nas observações da venda
        observacoes: !comanda?.parte && comanda?.observacao ? `Obs. da comanda: ${comanda.observacao}` : undefined,
        // só para a lista de pendências do modo offline (o banco ignora)
        total_previsto: t.total,
        itens: carrinho.map((i) =>
          i.avulso
            ? { descricao: i.produto.nome, quantidade: i.quantidade, preco_unitario: precoItem(i), custo_unitario: i.avulso.custo }
            : i.produto.combo
            ? { combo_id: i.produto.produto_id, quantidade: i.quantidade, preco_unitario: precoItem(i), componentes: componentesDe.get(i.produto.produto_id) }
            : { produto_id: i.produto.produto_id, unidade_venda: i.unidade_venda, quantidade: i.quantidade, preco_unitario: precoItem(i) },
        ).concat(
          // taxa da maquininha: cobrada do cliente (preço) ou paga pela loja (custo, R$ 0,00 na venda)
          taxa > 0
            ? [
                quemPagaTaxa === "cliente"
                  ? { descricao: `${DESCRICAO_TAXA} (${ROTULO_FORMA[forma]} ${numero(pctTaxa, 2)}%)`, quantidade: 1, preco_unitario: taxa, custo_unitario: 0 }
                  : { descricao: `${DESCRICAO_TAXA} (${ROTULO_FORMA[forma]} ${numero(pctTaxa, 2)}%) paga pela loja`, quantidade: 1, preco_unitario: 0, custo_unitario: taxa },
              ]
            : [],
        ),
      }).catch((e) => {
        // sem internet: a venda ficou guardada no aparelho e será enviada
        // sozinha; o comprovante sai agora, marcado como "aguardando envio"
        if (e instanceof PendenteOffline) return vendaOffline(e.item.chave, pagamentos);
        throw e;
      });
      // sem a 0112 no banco (ou antes de a comanda fechar), a abertura vem da tela
      setComprovante({ ...venda, aberta_em: venda.aberta_em ?? abertaEm });
      setPagarAberto(false);
      // comanda recebida: fecha agora (sem internet, vai na fila logo depois da venda)
      // receber parte: só tira da comanda os itens pagos (ela continua aberta com o resto)
      if (comanda?.parte) await executar("comanda_baixar_itens", { id: comanda.id, venda_chave: chave, itens: comanda.parte }).catch(() => undefined);
      else if (comanda) await executar("comanda_fechar", { id: comanda.id, venda_chave: chave }).catch(() => undefined);
      // pedido do site: fica "concluído" (o cliente vê no site)
      if (pedidoSite) await executar("site_pedido_status", { id: pedidoSite.id, status: "concluido", venda_chave: chave }).catch(() => undefined);
      const foneVenda = pedidoSite ? null : foneFidelidade(fone);
      limparVenda();
      // cliente fiel (0102): venda no balcão com o WhatsApp do cliente (o banco só dá pontos com a chave do balcão ligada).
      // Vai depois de limpar e sem esperar: com internet lenta, a próxima venda já começada não perde os itens.
      if (foneVenda) void executar("fidelidade_venda_balcao", { venda_chave: chave, telefone: foneVenda }).catch(() => undefined);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setFinalizando(false);
    }
  }

  function vendaOffline(chaveFila: string, pagamentos: PartePagamento[] | null): Venda {
    const agora = new Date();
    return {
      id: chaveFila,
      numero_formatado: "(aguardando envio)",
      status: "concluida",
      forma_pagamento: pagamentos ? "misto" : forma,
      pagamentos,
      cliente: cliente || null,
      // a taxa do cartão cobrada do cliente entra no total (como na venda com internet)
      subtotal: Math.round((t.subtotal + taxaDoCliente) * 100) / 100,
      desconto: t.desconto,
      total: Math.round((t.total + taxaDoCliente) * 100) / 100,
      taxa_entrega: valorFrete,
      valor_recebido: !pagamentos && forma === "dinheiro" ? lerDecimal(recebido) : null,
      troco,
      observacoes: "Venda feita sem internet: será enviada quando a conexão voltar.",
      motivo_cancelamento: null,
      created_at: agora.toISOString(),
      aberta_em: abertaEm,
      data: agora.toISOString().slice(0, 10),
      empresa: null,
      itens: carrinho.map((i, n) => {
        const preco = precoItem(i) ?? 0;
        const porItem = i.unidade_venda === "embalagem" ? Number(i.produto.unidades_por_embalagem) || 1 : 1;
        return {
          id: `${chaveFila}-${n}`,
          produto_id: i.avulso || i.produto.combo ? null : i.produto.produto_id,
          produto_nome: i.produto.nome,
          unidade_venda: i.unidade_venda,
          unidades_por_item: porItem,
          quantidade: i.quantidade,
          quantidade_unidades: i.quantidade * porItem,
          preco_tabela: preco,
          preco_unitario: preco,
          desconto_item: 0,
          subtotal: subtotalItem(i),
        };
      }).concat(
        taxaDoCliente > 0
          ? [
              {
                id: `${chaveFila}-taxa`,
                produto_id: null,
                produto_nome: `${DESCRICAO_TAXA} (${ROTULO_FORMA[forma]} ${numero(pctTaxa, 2)}%)`,
                unidade_venda: "unidade" as const,
                unidades_por_item: 1,
                quantidade: 1,
                quantidade_unidades: 1,
                preco_tabela: taxaDoCliente,
                preco_unitario: taxaDoCliente,
                desconto_item: 0,
                subtotal: taxaDoCliente,
              },
            ]
          : [],
      ),
    };
  }

  if (erroProdutos) return <Aviso tom="erro">{erroProdutos}</Aviso>;
  if (!produtos) return <Carregando />;

  return (
    // Esquerda: o que o cliente está comprando (carrinho, letra grande).
    // Direita: a operação (pesquisar produto, entrega, pagamento, finalizar).
    // No celular: pesquisa, carrinho e pagamento, um embaixo do outro.
    <div onKeyDownCapture={semEnterNosBotoes} className="relative z-20 flex min-h-0 flex-1 flex-col overflow-hidden lg:grid lg:grid-cols-2 lg:grid-rows-[auto_minmax(0,1fr)] lg:content-stretch lg:overflow-hidden">
      <section aria-label="Pesquisar produto" className="relative z-30 shrink-0 border-b border-linha bg-superficie px-3 py-2 sm:px-6 sm:py-3 lg:col-start-2 lg:row-start-1 lg:border-l baixa:py-2">
        <BuscaProdutoPdv
          produtos={produtos}
          aoAdicionar={adicionar}
          aoOutro={() => setOutroAberto(true)}
          listaRolavel
          promocoes={listaPromocoes}
          aoAdicionarPromocao={(p, qtd) => {
            for (let n = 0; n < qtd; n++) adicionar(p, "unidade");
          }}
        />
      </section>

      <div className="contents">
        {/* ---------- Carrinho: à esquerda, com letra grande para o cliente ---------- */}
        <div
          ref={carrinhoRef}
          role="region"
          aria-label="Carrinho"
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-superficie lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:min-h-0 lg:overflow-hidden"
        >
          {foneFidelidade(fone) && <PontosClientePdv telefone={fone} nome={cliente} quem={operador?.nome} />}
          {pedidoSite && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amarelo bg-amarelo/20 px-4 py-2 text-sm text-verde sm:px-6">
              <span>
                Recebendo o <strong>pedido do site nº {pedidoSite.numero}</strong>. Ele fica concluído quando a venda for concluída.
              </span>
              <button type="button" className="font-medium text-marrom underline" onClick={() => limparVenda()}>
                Tirar do caixa
              </button>
            </div>
          )}
          {comanda && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amarelo bg-amarelo/20 px-4 py-2 text-sm text-verde sm:px-6">
              <span>
                {comanda.parte ? (
                  <>
                    Recebendo <strong>parte</strong> da comanda <strong>{comanda.rotulo}</strong>. Ao concluir, esses itens saem da comanda e ela continua aberta com o resto.
                  </>
                ) : (
                  <>
                    Recebendo a comanda <strong>{comanda.rotulo}</strong>. Ela fecha quando a venda for concluída.
                    {valorJaPago > 0 && <> Já pagaram <strong>{moeda(valorJaPago)}</strong> por valor: vai junto no pagamento.</>}
                  </>
                )}
              </span>
              {/* a comanda continua aberta na mesa, com os itens dela: só esvazia o
                  carrinho e volta para as comandas (antes os itens ficavam no carrinho
                  e o "Virar comanda" criava uma segunda comanda repetida) */}
              <button
                type="button"
                className="font-medium text-marrom underline"
                onClick={() => {
                  limparVenda();
                  aoIrParaComandas();
                }}
              >
                {comanda.parte ? "Voltar para a comanda" : "Não fechar a comanda"}
              </button>
            </div>
          )}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-linha px-4 py-2 sm:px-6 sm:py-3">
            <h2 className="text-lg font-bold text-verde sm:text-2xl">Carrinho</h2>
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <span className="text-sm text-texto-suave">
                {carrinho.length ? `${carrinho.length} ${carrinho.length === 1 ? "item" : "itens"}` : "vazio"}
              </span>
              {carrinho.length > 0 && (
                <Button
                  variant="fantasma"
                  size="sm"
                  onClick={async () => (await confirmarComSenha("Cancelar a venda em andamento (o carrinho é esvaziado)")) && limparVenda()}
                >
                  <X className="size-4" /> Cancelar<span className="hidden sm:inline"> venda</span>
                </Button>
              )}
              {carrinho.length > 0 && !comanda && (
                <Button variant="contorno" size="sm" onClick={() => setVirando(true)} title="Mandar os itens do carrinho para uma mesa ou comanda" aria-label="Virar comanda">
                  <ClipboardList className="size-4" /> <span className="hidden sm:inline">Virar comanda</span><span className="sm:hidden">Comanda</span>
                </Button>
              )}
            </div>
          </div>
          {carrinho.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-10 text-center text-texto-suave">
              <ShoppingCart className="size-10" aria-hidden />
              {/* no celular a pesquisa fica em cima; no computador, à direita */}
              <p className="text-base">
                Pesquise o produto <span className="lg:hidden">na barra acima</span>
                <span className="hidden lg:inline">à direita</span> para adicionar.
              </p>
            </div>
          ) : (
            <ul ref={listaRef} className="min-h-0 flex-1 divide-y divide-linha overflow-y-auto overscroll-contain px-4 sm:px-6 lg:overflow-hidden">
              <li data-anteriores className="py-2" style={{ display: "none" }}>
                <button type="button" onClick={() => setVerTodos(true)} className="w-full rounded-lg border border-linha bg-offwhite px-3 py-2 text-sm font-semibold text-verde hover:bg-linha/40">
                  + {escondidos} {escondidos === 1 ? "item anterior" : "itens anteriores"} · ver todos
                </button>
              </li>
              {carrinho.map((i) => {
                const preco = precoItem(i);
                return (
                  <li key={i.chave} data-item className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 min-[1600px]:gap-x-4">
                    <span className="order-1 min-w-0 flex-1 text-base leading-tight font-semibold break-words text-verde sm:text-lg lg:min-w-[8rem] min-[1600px]:min-w-[10rem]">
                      {i.produto.nome} {i.avulso && <Badge tone="marrom">{lerChurrasquinho(i.produto.nome) ? "Churrasquinho" : "Outro · sem estoque"}</Badge>}
                      {i.avulso && !lerChurrasquinho(i.produto.nome) && (
                        <button
                          type="button"
                          onClick={() => setEditandoOutro(i)}
                          aria-label={`Alterar ${i.produto.nome}`}
                          title="Alterar o que é, o preço ou a quantidade"
                          className="ml-1 inline-flex size-8 items-center justify-center rounded-lg border border-linha align-middle text-verde hover:bg-offwhite"
                        >
                          <Pencil className="size-3.5" />
                        </button>
                      )}
                      {i.produto.combo && <Badge tone="amarelo">Combo</Badge>}
                    </span>
                    {/* celular: quebra a linha (preço ao lado do nome; quantidade embaixo) */}
                    <span aria-hidden className="order-3 h-0 basis-full lg:hidden" />
                    <div className="order-4 flex items-center gap-2 lg:order-2">
                      <div className="flex items-center rounded-lg border border-linha">
                        <button
                          type="button"
                          aria-label="Menos"
                          className="flex size-10 items-center justify-center"
                          onClick={() => i.quantidade > 1 && void mudarItem(i, { quantidade: i.quantidade - 1 })}
                        >
                          <Minus className="size-4" />
                        </button>
                        <QuantidadeItem item={i} aoMudar={(q) => void mudarItem(i, { quantidade: q })} />
                        <button type="button" aria-label="Mais" className="flex size-10 items-center justify-center" onClick={() => mudar(i.chave, { quantidade: i.quantidade + 1 })}>
                          <Plus className="size-4" />
                        </button>
                      </div>
                      {i.produto.unidades_por_embalagem > 1 && !soCarteira(i.produto) && (
                        <Select
                          aria-label="Vender por"
                          className="h-10 w-24 text-sm sm:w-auto lg:w-24 min-[1600px]:w-auto"
                          value={i.unidade_venda}
                          onChange={(e) => void mudarItem(i, { unidade_venda: e.target.value as "unidade" | "embalagem", preco_manual: null })}
                        >
                          <option value="unidade">un</option>
                          <option value="embalagem">{descreverEmbalagem(i.produto.tipo_embalagem, i.produto.unidades_por_embalagem).toLowerCase()}</option>
                        </Select>
                      )}
                    </div>
                      <button
                        type="button"
                        className="order-2 shrink-0 text-right lg:order-3 lg:ml-auto lg:min-w-[6rem] min-[1600px]:min-w-[7rem]"
                        onClick={async () => (await pedirSenha("pdv_desconto")) && setEditandoPreco(i)}
                        title="Alterar o preço (pede senha)"
                      >
                        <span className={cn("block text-lg font-bold tabular-nums sm:text-xl", preco === null ? "text-perigo" : "text-verde")}>
                          {preco === null ? "Definir preço" : moeda(subtotalItem(i))}
                        </span>
                        {preco !== null && (
                          <span className="block text-sm text-texto-suave">
                            {moeda(preco)} cada {i.preco_manual !== null && "(manual)"}
                          </span>
                        )}
                      </button>
                    <div className="order-5 ml-auto flex items-center gap-2 lg:order-4 lg:ml-0 lg:gap-3">
                      <button type="button" className="text-xs font-medium text-marrom underline" title="Desconto no item" onClick={async () => (await pedirSenha("pdv_desconto")) && setEditandoDesconto(i)}>
                        {/* computador com o carrinho em meia tela (até 1599 px): só "Desconto", para o item caber numa linha */}
                        {(i.desconto ?? 0) > 0 ? "Editar desconto" : <>Desconto<span className="hidden sm:inline lg:hidden min-[1600px]:inline"> no item</span></>}
                      </button>
                      <button
                        type="button"
                        aria-label={`Cancelar ${i.produto.nome} (pede senha)`}
                        title="Cancelar item (pede a senha do administrador)"
                        className="flex size-10 items-center justify-center rounded-lg text-texto-suave hover:bg-offwhite hover:text-perigo"
                        onClick={() => void cancelarItem(i)}
                      >
                        <Trash2 className="size-5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {verTodos && (
            <Dialogo aberto titulo={`Carrinho (${carrinho.length} ${carrinho.length === 1 ? "item" : "itens"})`} aoFechar={() => setVerTodos(false)} rodape={<Button data-principal onClick={() => setVerTodos(false)}>Fechar</Button>}>
              <ul className="divide-y divide-linha">
                {carrinho.map((i) => (
                  <li key={i.chave} className="flex items-center gap-2 py-2">
                    <span className="min-w-0 flex-1 text-sm font-semibold break-words text-verde">{i.produto.nome}</span>
                    <div className="flex items-center rounded-lg border border-linha">
                      <button type="button" aria-label="Menos" className="flex size-9 items-center justify-center" onClick={() => i.quantidade > 1 && void mudarItem(i, { quantidade: i.quantidade - 1 })}>
                        <Minus className="size-4" />
                      </button>
                      <span className="w-8 text-center text-sm font-semibold tabular-nums">{i.quantidade}</span>
                      <button type="button" aria-label="Mais" className="flex size-9 items-center justify-center" onClick={() => mudar(i.chave, { quantidade: i.quantidade + 1 })}>
                        <Plus className="size-4" />
                      </button>
                    </div>
                    <span className="w-24 text-right text-sm font-bold tabular-nums text-verde">{precoItem(i) === null ? "—" : moeda(subtotalItem(i))}</span>
                    <button type="button" aria-label={`Cancelar ${i.produto.nome} (pede senha)`} className="flex size-9 items-center justify-center rounded-lg text-texto-suave hover:text-perigo" onClick={() => void cancelarItem(i)}>
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </Dialogo>
          )}
          {carrinho.length > 0 && (
            <div className="sticky bottom-0 mt-auto hidden items-baseline justify-between gap-3 border-t border-linha bg-offwhite px-6 py-4 lg:flex">
              <span className="text-lg font-semibold text-verde">{valorFrete > 0 ? "Total a cobrar (com frete)" : "Total"}</span>
              <span className="text-4xl font-black text-verde tabular-nums">{moeda(aCobrar)}</span>
            </div>
          )}
        </div>
      </div>

          {/* Pagamento e total (no computador fica preso embaixo) */}
          <div ref={pagamentoRef} className={cn("border-t border-linha bg-superficie px-4 pt-4 pb-4 sm:px-6 lg:static lg:z-auto lg:col-start-2 lg:row-start-2 lg:flex lg:min-h-0 lg:flex-col lg:justify-between lg:overflow-hidden lg:border-l lg:py-3 lg:border-t-0 baixa:py-2", pagamentoNaTela ? "fixed inset-0 z-40 flex flex-col overflow-y-auto overscroll-contain border-t-0 pt-0" : "hidden")}>
            {/* celular: topo da tela de pagamento (volta ao carrinho) */}
            <div className="sticky top-0 z-10 -mx-4 mb-3 flex items-center gap-2 border-b border-linha bg-superficie px-2 py-2 sm:-mx-6 lg:hidden">
              <button type="button" onClick={() => setPagarAberto(false)} className="flex size-11 items-center justify-center rounded-xl text-verde hover:bg-offwhite" aria-label="Voltar ao carrinho">
                <ArrowLeft className="size-5" />
              </button>
              <h2 className="flex-1 text-lg font-bold text-verde">Pagamento</h2>
              <span className="pr-2 text-sm text-texto-suave">
                {carrinho.length} {carrinho.length === 1 ? "item" : "itens"}
              </span>
            </div>
            {/* cliente fiel (0102): no celular o pagamento cobre o carrinho; o aviso de prêmio aparece aqui também */}
            {foneFidelidade(fone) && (
              <div className="-mx-4 -mt-3 mb-3 sm:-mx-6 lg:hidden">
                <PontosClientePdv telefone={fone} nome={cliente} quem={operador?.nome} />
              </div>
            )}
            <div ref={pagamentoMioloRef} className="grid gap-4 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col lg:gap-3 baixa:gap-2">
              {/* opções: tudo cabe na coluna (sem rolagem); o que é raro abre numa janela */}
              <div className="flex flex-col gap-2.5 lg:shrink-0 baixa:gap-2">
                <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Forma de pagamento">
                  {FORMAS_PAGAMENTO.map((f) => (
                    <button
                      key={f.valor}
                      type="button"
                      role="radio"
                      aria-checked={!dividir && forma === f.valor}
                      onClick={() => {
                        setDividir(false);
                        setForma(f.valor);
                      }}
                      className={cn(
                        "h-10 rounded-xl border text-sm font-medium baixa:h-9",
                        !dividir && forma === f.valor ? "border-verde bg-verde text-creme" : "border-linha bg-superficie text-verde",
                      )}
                    >
                      {f.rotulo}
                    </button>
                  ))}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={dividir}
                    onClick={() => {
                      if (!dividir) ligarDividir();
                      setJanela("dividir");
                    }}
                    className={cn(
                      "flex h-10 items-center justify-center gap-1.5 rounded-xl border text-sm font-medium baixa:h-9",
                      dividir ? "border-verde bg-verde text-creme" : "border-linha bg-superficie text-verde",
                    )}
                  >
                    <Split className="size-4" /> Dividir
                  </button>
                </div>
                {/* o que depende da forma: uma linha só */}
                {dividir ? (
                  <button type="button" onClick={() => setJanela("dividir")} className="flex min-h-10 items-center justify-between gap-2 rounded-xl border border-linha px-3 baixa:min-h-9 text-left text-sm">
                    <span className="min-w-0 truncate">
                      {partes.map((x) => `${ROTULO_FORMA[x.forma]} ${lerDecimal(x.valor) ? moeda(lerDecimal(x.valor) ?? 0) : "?"}`).join(" + ")}
                    </span>
                    <span className={cn("shrink-0 font-semibold", Math.abs(cp.falta) <= 0.005 ? "text-sucesso" : "text-perigo")}>
                      {Math.abs(cp.falta) <= 0.005 ? "fechou" : cp.falta > 0 ? `falta ${moeda(cp.falta)}` : `passou ${moeda(-cp.falta)}`} · editar
                    </span>
                  </button>
                ) : forma === "dinheiro" ? (
                  <label className="flex items-center gap-2 text-sm text-verde">
                    <span className="shrink-0 font-medium">Recebido R$</span>
                    <Input inputMode="decimal" value={recebido} onChange={(e) => setRecebido(e.target.value)} aria-label="Valor recebido (R$)" className="h-10 min-w-0 flex-1" />
                    {troco !== null && <span className="shrink-0 font-semibold text-sucesso tabular-nums">troco {moeda(troco)}</span>}
                  </label>
                ) : forma === "pix" ? (
                  <div className="flex min-h-10 items-center justify-between gap-2 rounded-xl border border-linha px-3 baixa:min-h-9 text-sm">
                    <span className="text-verde">Pix: o cliente lê o QR code</span>
                    <button type="button" className="font-semibold text-marrom underline" onClick={() => setPixGrande(true)}>
                      Mostrar QR code
                    </button>
                  </div>
                ) : null}
                {taxa > 0 && (
                  <div className="flex items-center justify-between gap-2 text-sm" role="radiogroup" aria-label="Quem paga a taxa do cartão">
                    <span className="min-w-0 truncate text-verde">
                      Taxa {numero(pctTaxa, 2)}% = {moeda(taxa)}
                    </span>
                    <div className="flex shrink-0 gap-1">
                      {(
                        [
                          ["cliente", "Cliente paga"],
                          ["loja", "Loja paga"],
                        ] as const
                      ).map(([v, r]) => (
                        <button
                          key={v}
                          type="button"
                          role="radio"
                          aria-checked={quemPagaTaxa === v}
                          onClick={() => setQuemPagaTaxa(v)}
                          className={cn("h-9 rounded-lg border px-2.5 text-xs font-medium", quemPagaTaxa === v ? "border-verde bg-verde text-creme" : "border-linha bg-superficie text-verde")}
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {/* o que é mais raro: botões pequenos (abrem uma janela) */}
                <div className="grid grid-cols-3 gap-1.5">
                  <BotaoOpcao ativo={entrega} onClick={() => (entrega ? setJanela("entrega") : (setEntrega(true), setJanela("entrega")))}>
                    <Truck className="size-3.5" /> {entrega && valorFrete > 0 ? `Frete ${moeda(valorFrete)}` : "Entrega"}
                  </BotaoOpcao>
                  <BotaoOpcao ativo={descontoManual > 0} onClick={async () => (descontoLiberado || (await pedirSenha("pdv_desconto"))) && (setDescontoLiberado(true), setJanela("desconto"))}>
                    {descontoManual > 0 ? `Desc. ${moeda(descontoManual)}` : "Desconto"}
                  </BotaoOpcao>
                  <BotaoOpcao ativo={!!cliente.trim() || !!foneFidelidade(fone)} onClick={() => setJanela("cliente")}>
                    <span className="truncate">{cliente.trim() || (foneFidelidade(fone) ? foneBonito(fone) : "Cliente")}</span>
                  </BotaoOpcao>
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
                  <button type="button" className="font-medium text-marrom underline" onClick={async () => (await pedirSenha("pdv_desconto")) && setRegrasAbertas(true)}>
                    Desconto automático e promoções{Array.isArray(regras.dados) && regras.dados.length + listaPromocoes.length ? ` (${regras.dados.length + listaPromocoes.length})` : ""}
                  </button>
                  <button type="button" className="font-medium text-marrom underline" onClick={async () => (await pedirSenha("pdv_desconto")) && setTaxasAbertas(true)}>
                    Taxa da maquininha
                  </button>
                  {semAutomatico && (
                    <button type="button" className="font-medium text-marrom underline" onClick={() => setSemAutomatico(false)}>
                      Voltar o desconto automático e as promoções
                    </button>
                  )}
                </div>
              </div>
              {/* janelas das opções */}
              {janela === "dividir" && dividir && (
                <Dialogo
                  aberto
                  titulo={`Pagamento dividido${valorFrete > 0 ? " (dos produtos)" : ""}`}
                  aoFechar={() => setJanela(null)}
                  rodape={
                    <>
                      <Button variant="contorno" onClick={() => (setDividir(false), setJanela(null))}>
                        Não dividir
                      </Button>
                      <Button data-principal onClick={() => setJanela(null)}>
                        Pronto
                      </Button>
                    </>
                  }
                >
                  <div className="flex flex-col gap-2">
                    {valorFrete > 0 && <p className="text-xs text-texto-suave">As partes somam o total dos produtos. O frete ({moeda(valorFrete)}) é cobrado à parte e não entra no caixa.</p>}
                    {partes.map((x, n) => (
                      <div key={n} className="grid grid-cols-[minmax(0,1fr)_7rem_auto] items-center gap-2">
                        <Select aria-label={`Forma da parte ${n + 1}`} value={x.forma} onChange={(e) => mudarParte(n, { forma: e.target.value as PartePagamento["forma"] })}>
                          {FORMAS_PAGAMENTO.map((f) => (
                            <option key={f.valor} value={f.valor}>
                              {f.rotulo}
                            </option>
                          ))}
                        </Select>
                        <Input aria-label={`Valor da parte ${n + 1}`} inputMode="decimal" placeholder="R$" value={x.valor} onChange={(e) => mudarParte(n, { valor: e.target.value })} />
                        <button
                          type="button"
                          aria-label={`Tirar a parte ${n + 1}`}
                          disabled={partes.length <= 2}
                          className="flex size-10 items-center justify-center rounded-lg text-texto-suave hover:bg-offwhite disabled:opacity-30"
                          onClick={() => setPartes((ps) => ps.filter((_, i) => i !== n))}
                        >
                          <X className="size-4" />
                        </button>
                      </div>
                    ))}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <button type="button" className="font-medium text-marrom underline" onClick={() => setPartes((ps) => [...ps, { forma: "debito", valor: "" }])}>
                        + Mais uma forma
                      </button>
                      {cp.falta > 0.005 && (
                        <button type="button" className="font-medium text-marrom underline" onClick={() => {
                          const n = partes.findIndex((x) => !(lerDecimal(x.valor) ?? 0));
                          if (n >= 0) mudarParte(n, { valor: paraCampo(cp.falta, 2) });
                        }}>
                          Pôr o que falta ({moeda(cp.falta)}) na parte vazia
                        </button>
                      )}
                    </div>
                    <p className={cn("text-sm font-semibold", Math.abs(cp.falta) <= 0.005 ? "text-sucesso" : "text-perigo")}>
                      {Math.abs(cp.falta) <= 0.005 ? `Fechou: ${moeda(cp.soma)}` : cp.falta > 0 ? `Falta ${moeda(cp.falta)}` : `Passou ${moeda(-cp.falta)} do total`}
                    </p>
                  </div>
                </Dialogo>
              )}
              {janela === "entrega" && (
                <Dialogo
                  aberto
                  titulo="Entrega"
                  aoFechar={() => setJanela(null)}
                  rodape={
                    <>
                      <Button variant="contorno" onClick={() => (setEntrega(false), setFrete(""), setJanela(null))}>
                        Tirar entrega
                      </Button>
                      <Button data-principal onClick={() => setJanela(null)}>
                        Pronto
                      </Button>
                    </>
                  }
                >
                  <Campo rotulo="Taxa de entrega / frete (R$)" ajuda="O cliente paga junto, mas o frete não entra no caixa: vai para o relatório de entregas.">
                    {(id) => <Input id={id} inputMode="decimal" autoFocus placeholder="Ex.: 5,00" value={frete} onChange={(e) => setFrete(e.target.value)} />}
                  </Campo>
                </Dialogo>
              )}
              {janela === "desconto" && (
                <Dialogo
                  aberto
                  titulo="Desconto na compra"
                  aoFechar={() => setJanela(null)}
                  rodape={
                    <>
                      <Button variant="contorno" onClick={() => (setDesconto(""), setJanela(null))}>
                        Tirar desconto
                      </Button>
                      <Button data-principal onClick={() => setJanela(null)}>
                        Pronto
                      </Button>
                    </>
                  }
                >
                  <div className="grid grid-cols-[9rem_1fr] gap-2">
                    <Campo rotulo="Tipo">
                      {(id) => (
                        <Select id={id} value={descontoTipo} onChange={(e) => setDescontoTipo(e.target.value as "valor" | "porcentagem")}>
                          <option value="valor">Valor (R$)</option>
                          <option value="porcentagem">Porcentagem (%)</option>
                        </Select>
                      )}
                    </Campo>
                    <Campo rotulo="Desconto">{(id) => <Input id={id} autoFocus inputMode="decimal" value={desconto} onChange={(e) => setDesconto(e.target.value)} />}</Campo>
                  </div>
                </Dialogo>
              )}
              {janela === "cliente" && (
                <Dialogo
                  aberto
                  titulo="Cliente (opcional)"
                  aoFechar={() => setJanela(null)}
                  rodape={
                    <Button data-principal onClick={() => setJanela(null)}>
                      Pronto
                    </Button>
                  }
                >
                  <Campo rotulo="Nome do cliente">{(id) => <Input id={id} autoFocus value={cliente} onChange={(e) => setCliente(e.target.value)} />}</Campo>
                  <Campo rotulo="WhatsApp do cliente (pontos)" ajuda="Com DDD. Mostra os pontos de cliente fiel e se ele tem prêmio para trocar.">
                    {(id) => <Input id={id} inputMode="tel" autoComplete="off" value={fone} maxLength={20} placeholder="(93) 9…" onChange={(e) => setFone(e.target.value)} />}
                  </Campo>
                </Dialogo>
              )}
              <div className="flex flex-col gap-3 lg:shrink-0 baixa:gap-2">
                <dl className="grid gap-1.5 rounded-xl bg-offwhite/60 p-4 text-base lg:gap-1 lg:p-3 baixa:gap-0 baixa:py-2 baixa:text-sm">
                  <div className="flex justify-between"><dt>Subtotal</dt><dd className="tabular-nums">{moeda(t.subtotal)}</dd></div>
                  {descontoPromos > 0 &&
                    promosAplicadas.map((x) => (
                      <div key={x.promocao.id} className="flex justify-between gap-2 text-sucesso">
                        <dt className="min-w-0">
                          Promoção {x.promocao.produto_nome ?? ""} {descreverPromocao(x.promocao)}
                          {x.vezes > 1 ? ` (${x.vezes}×)` : ""}{" "}
                          <button type="button" className="text-xs font-medium text-marrom underline" onClick={() => setSemAutomatico(true)}>
                            tirar
                          </button>
                        </dt>
                        <dd className="shrink-0 tabular-nums">− {moeda(x.valor)}</dd>
                      </div>
                    ))}
                  {auto && descontoAuto > 0 && (
                    <div className="flex justify-between gap-2 text-sucesso">
                      <dt title={descreverRegra(auto.regra)}>
                        Desconto automático <span className="text-xs text-texto-suave lg:hidden">({descreverRegra(auto.regra)})</span>{" "}
                        <button type="button" className="text-xs font-medium text-marrom underline" onClick={() => setSemAutomatico(true)}>
                          tirar
                        </button>
                      </dt>
                      <dd className="shrink-0 tabular-nums">− {moeda(descontoAuto)}</dd>
                    </div>
                  )}
                  {t.desconto - descontoAuto - descontoPromos > 0.005 && <div className="flex justify-between"><dt>Desconto</dt><dd className="tabular-nums">− {moeda(t.desconto - descontoAuto - descontoPromos)}</dd></div>}
                  <div className={cn("flex items-baseline justify-between font-bold text-verde", valorFrete > 0 ? "text-lg baixa:text-base" : "text-2xl sm:text-3xl baixa:text-xl")}><dt>{valorFrete > 0 ? "Total dos produtos" : "Total"}</dt><dd className="tabular-nums">{moeda(t.total)}</dd></div>
                  {valorJaPago > 0 && (
                    <>
                      <div className="flex justify-between gap-2 text-sm text-sucesso">
                        <dt className="min-w-0 truncate">Já pago na comanda ({[...new Set(jaPago.map((x) => ROTULO_FORMA[x.forma]))].join(" + ")})</dt>
                        <dd className="shrink-0 tabular-nums">− {moeda(valorJaPago)}</dd>
                      </div>
                      {valorFrete === 0 && !(taxa > 0 && quemPagaTaxa === "cliente") && (
                        <div className="flex items-baseline justify-between gap-2 text-2xl font-bold whitespace-nowrap text-verde sm:text-3xl lg:text-2xl xl:text-3xl baixa:text-xl"><dt>Falta cobrar</dt><dd className="tabular-nums">{moeda(aCobrar)}</dd></div>
                      )}
                    </>
                  )}
                  {taxa > 0 && (
                    <div className="flex justify-between text-sm text-marrom">
                      <dt>{quemPagaTaxa === "cliente" ? `Taxa do cartão (${numero(pctTaxa, 2)}%)` : `Taxa do cartão paga pela loja (sai do ganho)`}</dt>
                      <dd className="tabular-nums">{quemPagaTaxa === "cliente" ? `+ ${moeda(taxa)}` : moeda(taxa)}</dd>
                    </div>
                  )}
                  {valorFrete > 0 && (
                    <>
                      <div className="flex justify-between gap-2 text-sm text-marrom"><dt className="min-w-0 truncate">Entrega (frete) · não entra no caixa</dt><dd className="tabular-nums">+ {moeda(valorFrete)}</dd></div>
                      <div className="flex items-baseline justify-between gap-2 text-2xl font-bold whitespace-nowrap text-verde sm:text-3xl lg:text-2xl xl:text-3xl baixa:text-xl"><dt>Total a cobrar</dt><dd className="tabular-nums">{moeda(aCobrar)}</dd></div>
                    </>
                  )}
                  {taxa > 0 && quemPagaTaxa === "cliente" && valorFrete === 0 && (
                    <div className="flex items-baseline justify-between gap-2 text-2xl font-bold whitespace-nowrap text-verde sm:text-3xl lg:text-2xl xl:text-3xl baixa:text-xl"><dt>Total a cobrar</dt><dd className="tabular-nums">{moeda(aCobrar)}</dd></div>
                  )}
                  {troco !== null && <div className="flex justify-between text-lg font-semibold text-sucesso"><dt>Troco</dt><dd className="tabular-nums">{moeda(troco)}</dd></div>}
                </dl>
                {t.semSaldo.length > 0 && (
                  // uma linha só (o nome de todos aparece ao passar o dedo/mouse)
                  <p role="status" title={t.semSaldo.map((s) => s.produto.nome).join(", ")} className="truncate rounded-lg bg-amarelo/20 px-3 py-1.5 text-xs font-medium text-marrom">
                    Sem estoque, vai ficar negativo ({t.semSaldo.length}): {t.semSaldo.map((s) => s.produto.nome).join(", ")}
                  </p>
                )}
                {erro && <Aviso tom="erro">{erro}</Aviso>}
                <Button size="lg" className="baixa:h-11" onClick={finalizar} disabled={finalizando || carrinho.length === 0}>
                  {finalizando ? "Finalizando…" : `Finalizar venda · ${moeda(aCobrar)}`}
                </Button>
              </div>
            </div>
          </div>
          {/* Celular: total sempre à vista, embaixo; leva ao pagamento */}
          {carrinho.length > 0 && (
            <div className="z-10 flex shrink-0 items-center justify-between gap-3 border-t border-linha bg-superficie px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-4px_12px_rgba(0,0,0,0.06)] lg:hidden">
              <div className="min-w-0">
                <p className="text-xs text-texto-suave">
                  {carrinho.reduce((s, i) => s + i.quantidade, 0)} {carrinho.reduce((s, i) => s + i.quantidade, 0) === 1 ? "item" : "itens"} · total
                </p>
                <p className="text-2xl leading-tight font-black text-verde tabular-nums">{moeda(aCobrar)}</p>
              </div>
              <Button size="lg" className="shrink-0" onClick={() => setPagarAberto(true)}>
                Pagamento
              </Button>
            </div>
          )}

      {editandoPreco && (
        <PrecoManual
          item={editandoPreco}
          aoFechar={() => setEditandoPreco(null)}
          aoSalvar={(p) => {
            mudar(editandoPreco.chave, { preco_manual: p });
            setEditandoPreco(null);
          }}
        />
      )}
      {editandoDesconto && <DescontoItem item={editandoDesconto} aoFechar={() => setEditandoDesconto(null)} aoSalvar={(valor, tipo) => { mudar(editandoDesconto.chave, { desconto: valor, desconto_tipo: tipo }); setEditandoDesconto(null); }} />}
      {comprovante && <Comprovante venda={comprovante} aoAtualizar={setComprovante} aoFechar={() => setComprovante(null)} />}
      {virando && (
        <VirarComandaDialogo
          carrinho={carrinho}
          avisos={[
            ...(descontoManual > 0 ? [`O desconto da venda (${moeda(descontoManual)}) não vai para a comanda: dê na hora de receber.`] : []),
            ...(valorFrete > 0 ? [`O frete (${moeda(valorFrete)}) não vai para a comanda.`] : []),
          ]}
          aoFechar={() => setVirando(false)}
          aoVirar={() => {
            setVirando(false);
            limparVenda();
            aoIrParaComandas();
          }}
        />
      )}
      {editandoOutro && (
        <ItemOutroDialogo
          inicial={editandoOutro}
          textoBotao="Salvar alteração"
          aoFechar={() => setEditandoOutro(null)}
          aoAdicionar={async (novo) => {
            const antigo = editandoOutro;
            // o desconto do item continua (não some ao alterar)
            const trocado: ItemCarrinho = { ...novo, chave: antigo.chave, desconto: antigo.desconto, desconto_tipo: antigo.desconto_tipo };
            // diminuir o valor do item pede a senha (igual a diminuir a quantidade)
            if (subtotalItem(trocado) < subtotalItem(antigo) && !(await confirmarComSenha(`Diminuir o valor de ${antigo.produto.nome}`))) return;
            setCarrinho((c) => c.map((x) => (x.chave === antigo.chave ? trocado : x)));
            setEditandoOutro(null);
          }}
        />
      )}
      {outroAberto && (
        <ItemOutroDialogo
          aoFechar={() => setOutroAberto(false)}
          aoAdicionar={(i) => {
            setErro(null);
            setCarrinho((c) => [...c, i]);
            setOutroAberto(false);
          }}
        />
      )}
      {regrasAbertas && <RegrasDesconto aoFechar={() => setRegrasAbertas(false)} />}
      {taxasAbertas && (
        <TaxasMaquininha
          atual={taxas}
          aoFechar={() => setTaxasAbertas(false)}
          aoSalvar={(c) => {
            guardarTaxas(c);
            setTaxas(c);
            setTrocaQuemPaga({});
            setTaxasAbertas(false);
          }}
        />
      )}

      {pixGrande && (
        <Dialogo aberto titulo="Pague com Pix" aoFechar={() => setPixGrande(false)}>
          <div className="flex flex-col items-center gap-3 text-center">
            <span className="rounded-2xl bg-white p-3">
              <img src="/pix-qrcode-deusede.png" alt="QR code do Pix da Distribuidora DEU SEDE!" width={400} height={400} className="size-[min(72vw,20rem)]" />
            </span>
            <p className="text-base text-texto">Leia o QR code no app do banco e pague:</p>
            <p className="text-3xl font-bold text-verde tabular-nums">{moeda(aCobrar)}</p>
          </div>
        </Dialogo>
      )}
    </div>
  );
}

// Taxa da maquininha: % de débito e crédito e quem paga (guardado no aparelho).
function TaxasMaquininha({ atual, aoFechar, aoSalvar }: { atual: ConfigTaxas; aoFechar: () => void; aoSalvar: (c: ConfigTaxas) => void }) {
  const [debito, setDebito] = useState(paraCampo(atual.debito, 2));
  const [credito, setCredito] = useState(paraCampo(atual.credito, 2));
  const [padraoCredito, setPadraoCredito] = useState<QuemPaga>(atual.padraoCredito);
  const [padraoDebito, setPadraoDebito] = useState<QuemPaga>(atual.padraoDebito);
  const [erro, setErro] = useState<string | null>(null);
  function salvar() {
    const d = debito.trim() ? lerDecimal(debito) : 0;
    const c = credito.trim() ? lerDecimal(credito) : 0;
    if (d === null || c === null || Number.isNaN(d) || Number.isNaN(c) || d < 0 || c < 0 || d > 30 || c > 30) return setErro("Informe a % entre 0 e 30.");
    aoSalvar({ debito: d, credito: c, padraoCredito, padraoDebito });
  }
  return (
    <Dialogo aberto titulo="Taxa da maquininha" aoFechar={aoFechar} rodape={<><Button variant="contorno" onClick={aoFechar}>Cancelar</Button><Button data-principal onClick={salvar}>Salvar</Button></>}>
      <div className="grid gap-3">
        <p className="text-sm text-texto-suave">Ao escolher Crédito ou Débito no PDV, a taxa é calculada sozinha. Deixe 0 para não ter taxa.</p>
        {(
          [
            ["Crédito", credito, setCredito, padraoCredito, setPadraoCredito, "Ex.: 3,5"],
            ["Débito", debito, setDebito, padraoDebito, setPadraoDebito, "Ex.: 1,99"],
          ] as const
        ).map(([nome, pct, setPct, quem, setQuem, ex]) => (
          <fieldset key={nome} className="grid gap-2 rounded-xl border border-linha p-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
            <legend className="px-1 text-sm font-semibold text-verde">{nome}</legend>
            <Campo rotulo={`Taxa do ${nome.toLowerCase()} (%)`}>{(id) => <Input id={id} inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} placeholder={ex} />}</Campo>
            <Campo rotulo="Quem paga">
              {(id) => (
                <Select id={id} value={quem} onChange={(e) => setQuem(e.target.value as QuemPaga)}>
                  <option value="cliente">Cobrar do cliente (o total sobe)</option>
                  <option value="loja">A loja paga (sai do ganho)</option>
                </Select>
              )}
            </Campo>
          </fieldset>
        ))}
        <p className="text-xs text-texto-suave">“Quem paga” já vem marcado em cada venda; dá para trocar na hora.</p>
        <p className="text-xs text-texto-suave">Fica guardado neste aparelho. No pagamento dividido a taxa não entra sozinha.</p>
        {erro && <Aviso tom="erro">{erro}</Aviso>}
      </div>
    </Dialogo>
  );
}

// "Desativar todas": desliga de uma vez as regras (ou promoções) que estão
// ligadas. Nada é apagado: cada uma fica guardada e liga de novo na própria
// chave/caixinha. Só aparece quando há alguma ligada.
function DesativarTodas({ oque, ativas, ocupado, aoConfirmar }: { oque: string; ativas: number; ocupado: boolean; aoConfirmar: () => Promise<void> }) {
  const [perguntar, setPerguntar] = useState(false);
  if (ativas === 0) return null;
  return (
    <>
      <Button variant="contorno" size="sm" className="justify-self-start" disabled={ocupado} onClick={() => setPerguntar(true)}>
        Desativar todas ({ativas})
      </Button>
      <Confirmar
        aberto={perguntar}
        titulo={`Desativar todas ${oque}?`}
        mensagem={`${ativas === 1 ? "A que está ligada deixa" : `As ${ativas} que estão ligadas deixam`} de valer no PDV, nas comandas e no site. Nada é apagado: para voltar, ligue cada uma de novo.`}
        textoConfirmar="Desativar todas"
        aoFechar={() => setPerguntar(false)}
        aoConfirmar={aoConfirmar}
      />
    </>
  );
}

// Regras do desconto automático (0064): "acima de X, dar Y de desconto".
function RegrasDesconto({ aoFechar }: { aoFechar: () => void }) {
  const { dados, erro } = useConsulta<RegraDesconto[]>("listar_descontos_automaticos");
  const [condicao, setCondicao] = useState<RegraDesconto["condicao"]>("valor");
  const [minimo, setMinimo] = useState("");
  const [desconto, setDesconto] = useState("");
  const [tipo, setTipo] = useState<RegraDesconto["desconto_tipo"]>("valor");
  const [falha, setFalha] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const regras = Array.isArray(dados) ? dados : [];

  async function acao(fn: () => Promise<unknown>) {
    setSalvando(true);
    setFalha(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setFalha((e as Error).message);
      return false;
    } finally {
      setSalvando(false);
    }
  }
  async function adicionar() {
    const m = lerDecimal(minimo);
    const d = lerDecimal(desconto);
    if (!m || m <= 0) return setFalha(condicao === "valor" ? "Informe o valor da compra (acima de quanto)." : "Informe a quantidade de itens.");
    if (!d || d <= 0) return setFalha("Informe o desconto.");
    if (await acao(() => executar("salvar_desconto_automatico", { condicao, minimo: m, desconto: d, desconto_tipo: tipo }))) {
      setMinimo("");
      setDesconto("");
    }
  }

  return (
    <Dialogo aberto titulo="Desconto automático e promoções" aoFechar={aoFechar} rodape={<Button data-principal onClick={aoFechar}>Pronto</Button>}>
      <div className="grid gap-4">
        <p className="text-sm text-texto-suave">Quando a venda passa do valor (ou da quantidade de itens), o desconto entra sozinho. Se mais de uma regra valer, fica a que dá mais desconto.</p>
        {erro && <Aviso tom="erro">{erro}</Aviso>}
        {regras.length === 0 && dados && <p className="text-sm text-texto-suave">Nenhuma regra ainda.</p>}
        <DesativarTodas
          oque="as regras de desconto automático"
          ativas={regras.filter((r) => r.ativo).length}
          ocupado={salvando}
          aoConfirmar={async () => {
            for (const r of regras.filter((x) => x.ativo)) await executar("salvar_desconto_automatico", { ...r, ativo: false });
          }}
        />
        <ul className="grid gap-2">
          {regras.map((r) => (
            <li key={r.id} className={cn("flex items-center gap-2 rounded-xl border border-linha px-3 py-2 text-sm", !r.ativo && "opacity-60")}>
              <span className="min-w-0 flex-1">{descreverRegra(r)}</span>
              <Interruptor rotulo={r.ativo ? "Ligada" : "Desligada"} ligado={r.ativo} aoMudar={(v) => void acao(() => executar("salvar_desconto_automatico", { ...r, ativo: v }))} />
              <button type="button" aria-label={`Apagar a regra ${descreverRegra(r)}`} className="flex size-10 items-center justify-center rounded-lg text-texto-suave hover:bg-offwhite" onClick={() => void acao(() => executar("excluir_desconto_automatico", { id: r.id }))}>
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
        <div className="grid gap-2 rounded-xl border border-linha p-3">
          <p className="text-sm font-semibold text-verde">Nova regra</p>
          <div className="grid grid-cols-2 gap-2">
            <Campo rotulo="Quando">
              {(id) => (
                <Select id={id} value={condicao} onChange={(e) => setCondicao(e.target.value as RegraDesconto["condicao"])}>
                  <option value="valor">Compra acima de (R$)</option>
                  <option value="quantidade">A partir de (itens)</option>
                </Select>
              )}
            </Campo>
            <Campo rotulo={condicao === "valor" ? "Valor da compra (R$)" : "Quantidade de itens"}>
              {(id) => <Input id={id} inputMode="decimal" value={minimo} onChange={(e) => setMinimo(e.target.value)} placeholder={condicao === "valor" ? "Ex.: 100,00" : "Ex.: 6"} />}
            </Campo>
            <Campo rotulo="Tipo do desconto">
              {(id) => (
                <Select id={id} value={tipo} onChange={(e) => setTipo(e.target.value as RegraDesconto["desconto_tipo"])}>
                  <option value="valor">Valor (R$)</option>
                  <option value="porcentagem">Porcentagem (%)</option>
                </Select>
              )}
            </Campo>
            <Campo rotulo={tipo === "valor" ? "Desconto (R$)" : "Desconto (%)"}>
              {(id) => <Input id={id} inputMode="decimal" value={desconto} onChange={(e) => setDesconto(e.target.value)} placeholder={tipo === "valor" ? "Ex.: 10,00" : "Ex.: 5"} />}
            </Campo>
          </div>
          <Button onClick={() => void adicionar()} disabled={salvando} className="justify-self-end">
            <Plus className="size-4" /> Adicionar regra
          </Button>
        </div>
        {falha && <Aviso tom="erro">{falha}</Aviso>}
        <PromocoesProduto />
      </div>
    </Dialogo>
  );
}

// Promoção por produto (0083): "leve N por R$ X" (ex.: 3 Brahma lata por R$ 10).
// Entra sozinha no PDV e no total da comanda; os itens ficam no preço normal.
function PromocoesProduto() {
  const { dados, erro } = useConsulta<PromocaoProduto[]>("listar_promocoes_produto");
  const { dados: produtos } = useConsulta<ProdutoPdv[]>("pdv_produtos");
  const [produtoId, setProdutoId] = useState("");
  const [quantidade, setQuantidade] = useState("3");
  const [preco, setPreco] = useState("");
  const [ativa, setAtiva] = useState(true);
  const [falha, setFalha] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const promocoes = Array.isArray(dados) ? dados : [];
  const opcoes = useMemo(
    () => (produtos ?? []).filter((p) => !p.combo && p.preco_venda !== null).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    [produtos],
  );
  const escolhido = opcoes.find((p) => p.produto_id === produtoId);
  const qtd = Number(quantidade);
  const normal = escolhido && qtd >= 2 ? Number(escolhido.preco_venda) * qtd : null;

  async function acao(fn: () => Promise<unknown>) {
    setSalvando(true);
    setFalha(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setFalha((e as Error).message);
      return false;
    } finally {
      setSalvando(false);
    }
  }
  async function adicionar() {
    const v = lerDecimal(preco);
    if (!produtoId) return setFalha("Escolha o produto.");
    if (!Number.isInteger(qtd) || qtd < 2) return setFalha("A quantidade da promoção é de 2 para cima.");
    if (!v || v <= 0) return setFalha("Informe o preço da promoção.");
    if (normal !== null && v >= normal) return setFalha(`O preço precisa ser menor que ${moeda(normal)} (${qtd} no preço normal).`);
    if (await acao(() => executar("salvar_promocao_produto", { produto_id: produtoId, quantidade: qtd, preco: v, ativo: ativa }))) {
      setProdutoId("");
      setPreco("");
    }
  }

  return (
    <div className="grid gap-3 border-t border-linha pt-4">
      <p className="text-base font-bold text-verde">Promoção por produto</p>
      <p className="text-sm text-texto-suave">
        Ex.: 3 Brahma por R$ 10. A cada 3 unidades, o desconto entra sozinho na venda e no total da comanda. O que sobrar fica no preço normal. Marque para ativar, desmarque para desativar.
      </p>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {promocoes.length === 0 && dados && <p className="text-sm text-texto-suave">Nenhuma promoção ainda.</p>}
      <DesativarTodas
        oque="as promoções"
        ativas={promocoes.filter((x) => x.ativo).length}
        ocupado={salvando}
        aoConfirmar={async () => {
          for (const x of promocoes.filter((y) => y.ativo)) await executar("salvar_promocao_produto", { ...x, ativo: false });
        }}
      />
      <ul className="grid gap-2">
        {promocoes.map((x) => (
          <li key={x.id} className={cn("flex items-center gap-2 rounded-xl border border-linha px-3 py-2 text-sm", !x.ativo && "opacity-60")}>
            <span className="min-w-0 flex-1">
              <strong>{x.produto_nome}</strong>: {descreverPromocao(x)}
            </span>
            {/* marcada = promoção ativa; desmarcada = não vale (fica guardada para ligar de novo) */}
            <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-sm font-medium hover:bg-offwhite">
              <input
                type="checkbox"
                className="size-5 cursor-pointer accent-amarelo"
                checked={x.ativo}
                disabled={salvando}
                onChange={(e) => void acao(() => executar("salvar_promocao_produto", { ...x, ativo: e.target.checked }))}
              />
              <span className={x.ativo ? "text-sucesso" : "text-texto-suave"}>{x.ativo ? "Ativa" : "Desativada"}</span>
            </label>
            <button
              type="button"
              aria-label={`Apagar a promoção de ${x.produto_nome}`}
              className="flex size-10 items-center justify-center rounded-lg text-texto-suave hover:bg-offwhite"
              onClick={() => void acao(() => executar("excluir_promocao_produto", { id: x.id }))}
            >
              <Trash2 className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      <div className="grid gap-2 rounded-xl border border-linha p-3">
        <p className="text-sm font-semibold text-verde">Nova promoção</p>
        <Campo rotulo="Produto">
          {(id) => (
            <Select id={id} value={produtoId} onChange={(e) => setProdutoId(e.target.value)}>
              <option value="">Escolha o produto</option>
              {opcoes.map((p) => (
                <option key={p.produto_id} value={p.produto_id}>
                  {p.nome} ({moeda(Number(p.preco_venda))} a unidade)
                </option>
              ))}
            </Select>
          )}
        </Campo>
        <div className="grid grid-cols-2 gap-2">
          <Campo rotulo="Leve (unidades)">
            {(id) => <Input id={id} inputMode="numeric" value={quantidade} onChange={(e) => setQuantidade(e.target.value.replace(/\D/g, ""))} placeholder="Ex.: 3" />}
          </Campo>
          <Campo rotulo="Por (R$)">{(id) => <Input id={id} inputMode="decimal" value={preco} onChange={(e) => setPreco(e.target.value)} placeholder="Ex.: 10,00" />}</Campo>
        </div>
        {normal !== null && <p className="text-xs text-texto-suave">No preço normal, {qtd} sai por {moeda(normal)}.</p>}
        <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-verde">
          <input type="checkbox" className="size-5 cursor-pointer accent-amarelo" checked={ativa} onChange={(e) => setAtiva(e.target.checked)} />
          Promoção ativa (marcada vale na hora; desmarcada fica guardada sem valer)
        </label>
        <Button onClick={() => void adicionar()} disabled={salvando} className="justify-self-end">
          <Plus className="size-4" /> Adicionar promoção
        </Button>
      </div>
      {falha && <Aviso tom="erro">{falha}</Aviso>}
    </div>
  );
}

// Item "Outro": algo que não está cadastrado/no estoque (0053).
// Quantidade digitada: vale ao sair do campo (ou Enter), para que diminuir
// peça a senha uma vez só e não a cada tecla.
function QuantidadeItem({ item, aoMudar }: { item: ItemCarrinho; aoMudar: (q: number) => void }) {
  const [texto, setTexto] = useState<string | null>(null);
  function confirmar() {
    if (texto === null) return;
    const q = lerDecimal(texto);
    setTexto(null);
    if (q !== null && !Number.isNaN(q) && q > 0 && q !== item.quantidade) aoMudar(q);
  }
  return (
    <input
      aria-label={`Quantidade de ${item.produto.nome}`}
      inputMode="decimal"
      maxLength={80}
      className="h-10 w-14 border-x border-linha text-center text-base font-semibold"
      value={texto ?? paraCampo(item.quantidade)}
      onFocus={() => setTexto(paraCampo(item.quantidade))}
      onChange={(e) => setTexto(e.target.value)}
      onBlur={confirmar}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
    />
  );
}

function PrecoManual({ item, aoFechar, aoSalvar }: { item: ItemCarrinho; aoFechar: () => void; aoSalvar: (p: number | null) => void }) {
  const [valor, setValor] = useState(paraCampo(precoItem(item), 2));
  const [erro, setErro] = useState<string | null>(null);
  const tabela = precoTabela(item.produto, item.unidade_venda);
  return (
    <Dialogo
      aberto
      titulo="Preço deste item"
      aoFechar={aoFechar}
      rodape={
        <>
          {tabela !== null && (
            <Button variant="contorno" onClick={() => aoSalvar(null)}>
              Usar preço cadastrado ({moeda(tabela)})
            </Button>
          )}
          <Button
            data-principal
            onClick={() => {
              const p = lerDecimal(valor);
              if (p === null || Number.isNaN(p) || p < 0) return setErro("Preço inválido.");
              aoSalvar(p);
            }}
          >
            Aplicar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-texto">{item.produto.nome}</p>
        <Campo rotulo={`Preço por ${item.unidade_venda === "unidade" ? "unidade" : descreverEmbalagem(item.produto.tipo_embalagem, item.produto.unidades_por_embalagem).toLowerCase()} (R$)`}>
          {(id) => <Input id={id} inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} />}
        </Campo>
        {erro && <Aviso tom="erro">{erro}</Aviso>}
      </div>
    </Dialogo>
  );
}

function DescontoItem({ item, aoFechar, aoSalvar }: { item: ItemCarrinho; aoFechar: () => void; aoSalvar: (valor: number, tipo: "valor" | "porcentagem") => void }) {
  const [valor, setValor] = useState(paraCampo(item.desconto ?? 0, 2));
  const [tipo, setTipo] = useState<"valor" | "porcentagem">(item.desconto_tipo ?? "valor");
  const [erro, setErro] = useState<string | null>(null);
  const base = precoBaseItem(item) ?? 0;
  function confirmar() {
    const n = lerDecimal(valor);
    if (n === null || n < 0 || (tipo === "porcentagem" && n > 100) || (tipo === "valor" && n > base)) return setErro("Desconto inválido para o preço do item.");
    aoSalvar(n, tipo);
  }
  return <Dialogo aberto titulo={`Desconto: ${item.produto.nome}`} aoFechar={aoFechar} rodape={<><Button variant="contorno" onClick={() => aoSalvar(0, "valor")}>Remover desconto</Button><Button data-principal onClick={confirmar}>Aplicar</Button></>}>
    <div className="flex flex-col gap-3"><p className="text-sm text-texto">Preço: {moeda(base)}</p><Campo rotulo="Tipo">{(id) => <Select id={id} value={tipo} onChange={(e) => setTipo(e.target.value as "valor" | "porcentagem")}><option value="valor">Valor (R$)</option><option value="porcentagem">Porcentagem (%)</option></Select>}</Campo><Campo rotulo="Desconto">{(id) => <Input id={id} inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); confirmar(); } }} />}</Campo>{erro && <Aviso tom="erro">{erro}</Aviso>}</div>
  </Dialogo>;
}

function textoComprovante(v: Venda): string {
  const l: string[] = [];
  l.push(v.empresa?.nome || "DEU SEDE!");
  if (v.empresa?.cnpj) l.push(`CNPJ ${v.empresa.cnpj}`);
  if (v.empresa?.inscricao_estadual) l.push(`IE ${v.empresa.inscricao_estadual}`);
  l.push(`Venda ${v.numero_formatado}`);
  // abertura e fechamento (0112); vendas antigas de balcão não têm a abertura
  if (v.aberta_em) l.push(`Aberta:  ${dataHoraBR(v.aberta_em)}`);
  l.push(`Fechada: ${dataHoraBR(v.created_at)}`);
  l.push("--------------------------------");
  // a taxa paga pela loja (R$ 0,00) não aparece para o cliente
  for (const i of v.itens.filter((x) => !(x.produto_nome.startsWith(DESCRICAO_TAXA) && Number(x.subtotal) === 0))) {
    l.push(i.produto_nome);
    l.push(`  ${numero(i.quantidade)} ${i.unidade_venda === "unidade" ? "un" : `x${i.unidades_por_item}`} x ${moeda(i.preco_unitario)} = ${moeda(i.subtotal)}`);
    if (Number(i.desconto_item) > 0) l.push(`  Desconto no item: - ${moeda(i.desconto_item)}`);
  }
  l.push("--------------------------------");
  l.push(`Subtotal: ${moeda(v.subtotal)}`);
  if (Number(v.desconto) > 0) l.push(`Desconto: - ${moeda(v.desconto)}`);
  if (Number(v.taxa_entrega) > 0) {
    l.push(`Total dos produtos: ${moeda(v.total)}`);
    l.push(`Entrega (frete): ${moeda(v.taxa_entrega)}`);
    l.push(`Total a pagar: ${moeda(Number(v.total) + Number(v.taxa_entrega))}`);
  } else l.push(`Total: ${moeda(v.total)}`);
  l.push(`Pagamento: ${ROTULO_FORMA[v.forma_pagamento] ?? v.forma_pagamento}`);
  for (const x of v.pagamentos ?? []) l.push(`  ${ROTULO_FORMA[x.forma]}: ${moeda(x.valor)}`);
  if (v.valor_recebido !== null) l.push(`Recebido: ${moeda(v.valor_recebido)} · Troco: ${moeda(v.troco)}`);
  if (v.status === "cancelada") l.push(`Venda cancelada: ${v.motivo_cancelamento}`);
  l.push("Não é documento fiscal.");
  return l.join("\n");
}

function imprimir(v: Venda) {
  const janela = window.open("", "_blank", "width=380,height=600");
  if (!janela) return;
  const pre = janela.document.createElement("pre");
  pre.textContent = textoComprovante(v);
  pre.style.cssText = "font: 12px/1.4 monospace; margin: 8px; white-space: pre-wrap;";
  janela.document.title = v.numero_formatado;
  janela.document.body.appendChild(pre);
  janela.focus();
  janela.print();
}

function Comprovante({ venda, aoAtualizar, aoFechar }: { venda: Venda; aoAtualizar: (venda: Venda) => void; aoFechar: () => void }) {
  const { confirmarComSenha } = useSenha();
  const [editandoPagamento, setEditandoPagamento] = useState(false);
  const [formaNova, setFormaNova] = useState<FormaPagamento>(venda.forma_pagamento);
  const [salvandoPagamento, setSalvandoPagamento] = useState(false);
  const [erroPagamento, setErroPagamento] = useState<string | null>(null);
  const aguardandoEnvio = venda.observacoes?.includes("Venda feita sem internet") ?? false;

  async function salvarPagamento() {
    if (formaNova === venda.forma_pagamento || salvandoPagamento) return;
    setSalvandoPagamento(true);
    setErroPagamento(null);
    try {
      if (!(await confirmarComSenha(`Alterar a forma de pagamento da venda ${venda.numero_formatado}`))) return;
      const atualizada = await executar<Venda>("alterar_pagamento_venda", { id: venda.id, forma_pagamento: formaNova });
      aoAtualizar(atualizada);
      setEditandoPagamento(false);
    } catch (e) {
      setErroPagamento((e as Error).message);
    } finally {
      setSalvandoPagamento(false);
    }
  }

  return (
    <Dialogo
      aberto
      titulo={venda.status === "cancelada" ? `Venda ${venda.numero_formatado} (cancelada)` : `Venda ${venda.numero_formatado} concluída`}
      aoFechar={aoFechar}
      rodape={
        <>
          <Button variant="contorno" onClick={() => imprimir(venda)}>
            <Printer className="size-4" /> Imprimir
          </Button>
          <Button data-principal onClick={aoFechar}>
            {venda.status === "cancelada" ? "Fechar" : "Nova venda"}
          </Button>
        </>
      }
    >
      <pre className="rounded-xl bg-offwhite/60 p-3 font-mono text-xs whitespace-pre-wrap text-verde">{textoComprovante(venda)}</pre>
      <section className="mt-3 rounded-xl border border-linha p-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-texto-suave">Forma de pagamento</p>
            <p className="font-semibold text-verde">{ROTULO_FORMA[venda.forma_pagamento]}</p>
          </div>
          {venda.status === "concluida" && !aguardandoEnvio && !editandoPagamento && (
            <Button
              size="sm"
              variant="contorno"
              onClick={() => {
                setFormaNova(venda.forma_pagamento);
                setErroPagamento(null);
                setEditandoPagamento(true);
              }}
            >
              <Pencil className="size-4" /> Editar pagamento
            </Button>
          )}
        </div>
        {aguardandoEnvio && <p className="mt-2 text-xs text-texto-suave">Aguarde a venda sincronizar para editar o pagamento.</p>}
        {editandoPagamento && (
          <div className="mt-3 grid gap-3 border-t border-linha pt-3">
            <Campo rotulo="Nova forma de pagamento">
              {(id) => (
                <Select id={id} value={formaNova} onChange={(e) => setFormaNova(e.target.value as FormaPagamento)}>
                  {venda.forma_pagamento === "misto" && (
                    <option value="misto" disabled>
                      Escolha a forma
                    </option>
                  )}
                  {FORMAS_PAGAMENTO.map((f) => <option key={f.valor} value={f.valor}>{f.rotulo}</option>)}
                </Select>
              )}
            </Campo>
            {venda.forma_pagamento === "misto" && (
              <p className="text-xs text-texto-suave">Esta venda foi dividida em várias formas. Ao salvar, fica uma forma só, com o valor todo.</p>
            )}
            {erroPagamento && <Aviso tom="erro">{erroPagamento}</Aviso>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="contorno" disabled={salvandoPagamento} onClick={() => setEditandoPagamento(false)}>Voltar</Button>
              <Button data-principal disabled={salvandoPagamento || formaNova === venda.forma_pagamento} onClick={() => void salvarPagamento()}>
                {salvandoPagamento ? "Salvando…" : "Salvar pagamento"}
              </Button>
            </div>
          </div>
        )}
        {(venda.alteracoes_pagamento?.length ?? 0) > 0 && (
          <div className="mt-3 border-t border-linha pt-3">
            <p className="mb-1 text-xs font-semibold text-texto-suave">Alterações anteriores</p>
            <ul className="grid gap-1 text-xs text-texto-suave">
              {venda.alteracoes_pagamento!.map((a, i) => (
                <li key={`${a.em}-${i}`}>
                  {dataHoraBR(a.em)}: {ROTULO_FORMA[a.de]} → {ROTULO_FORMA[a.para]}{a.por && ` (${a.por})`}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </Dialogo>
  );
}

// "Caixa das entregas" (0063): os fretes do período, separados do caixa.
interface RelatorioEntregas {
  qtd: number;
  total_fretes: number;
  itens: { id: string; numero_formatado: string; created_at: string; cliente: string | null; taxa_entrega: number; total: number; status: "concluida" | "cancelada" }[];
}

// INICIAR E FINALIZAR O DIA (0130): início, fim e horas trabalhadas de cada dia,
// com o botão "Fechamento do dia" (relatório do expediente, só leitura)
function HorasTrabalhadas({ dias }: { dias: DiaExpediente[] }) {
  const total = minutosTrabalhados(dias);
  const [ver, setVer] = useState<string | null>(null);
  return (
    <Secao titulo="Dias de trabalho">
      <ul className="flex flex-col gap-2 text-sm">
        {dias.map((d) => (
          <li key={d.dia} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong className="text-verde">{dataBR(d.dia)}</strong>{" "}
              <span className="tabular-nums">
                {horaDaEntrada(d.entradas[0].entrada_em)} às {d.fechado_em ? horaDaEntrada(d.fechado_em) : <span className="text-texto-suave">sem finalizar</span>}
                {d.fechado_em && <span className="text-texto-suave"> · {duracao(d.entradas[0].entrada_em, d.fechado_em)} trabalhadas</span>}
              </span>
            </span>
            <Button size="sm" variant="contorno" onClick={() => setVer(d.dia)}>
              Fechamento do dia
            </Button>
          </li>
        ))}
        {dias.length > 1 && total > 0 && (
          <li className="flex justify-between border-t border-linha pt-1.5 font-semibold">
            <span>Total de horas trabalhadas</span>
            <span className="tabular-nums">{horasEMinutos(total)}</span>
          </li>
        )}
      </ul>
      {ver && (
        <Dialogo aberto titulo={`Fechamento do dia ${dataBR(ver)}`} aoFechar={() => setVer(null)}>
          <FechamentoDoDia dia={ver} />
        </Dialogo>
      )}
    </Secao>
  );
}

function FechamentoDoDia({ dia }: { dia: string }) {
  const { dados: r, erro } = useConsulta<RelatorioFechamento>("expediente_relatorio", { dia });
  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (!r) return <Carregando />;
  const pico = horaDePico(r);
  const formas = FORMAS_PAGAMENTO.filter((f) => Number(r.por_forma[f.valor]) > 0);
  const maior = Math.max(1, ...r.por_hora.map((h) => Number(h.total)));
  return (
    <div className="grid gap-4 text-sm">
      <div className="grid grid-cols-3 gap-2 rounded-xl bg-offwhite p-3 text-center">
        <div>
          <p className="text-xs text-texto-suave">Início</p>
          <p className="text-lg font-bold tabular-nums text-verde">{horaDaEntrada(r.inicio)}</p>
          {r.quem_iniciou && <p className="truncate text-xs text-texto-suave">{r.quem_iniciou}</p>}
        </div>
        <div>
          <p className="text-xs text-texto-suave">Fim</p>
          <p className="text-lg font-bold tabular-nums text-verde">{r.finalizado ? horaDaEntrada(r.fim) : "—"}</p>
          <p className="truncate text-xs text-texto-suave">{r.finalizado ? r.quem_finalizou || "" : "sem finalizar"}</p>
        </div>
        <div>
          <p className="text-xs text-texto-suave">Horas</p>
          <p className="text-lg font-bold tabular-nums text-verde">{duracao(r.inicio, r.fim)}</p>
          {!r.finalizado && <p className="text-xs text-texto-suave">até agora</p>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Tile rotulo="Total vendido" valor={moeda(r.total)} destaque />
        <Tile rotulo="Vendas" valor={String(r.qtd_vendas)} />
        <Tile rotulo="Ticket médio" valor={moeda(r.ticket_medio)} />
        <Tile rotulo="Margem estimada" valor={moeda(r.margem)} />
      </div>
      <Secao titulo="Por forma de pagamento">
        <ul className="flex flex-col gap-1.5">
          {formas.map((f) => (
            <li key={f.valor} className="flex justify-between">
              <span>{f.rotulo}</span>
              <strong className="tabular-nums">{moeda(r.por_forma[f.valor])}</strong>
            </li>
          ))}
          {formas.length === 0 && <li className="text-texto-suave">Nenhuma venda nesse dia de trabalho.</li>}
          {Number(r.descontos) > 0 && <li className="text-texto-suave">Descontos concedidos: {moeda(r.descontos)}</li>}
          {r.canceladas > 0 && <li className="text-texto-suave">{r.canceladas} venda(s) cancelada(s), fora do total.</li>}
        </ul>
      </Secao>
      {r.por_hora.length > 0 && (
        <Secao titulo="Vendas por hora">
          <ul className="grid gap-1" aria-label="Vendas por hora">
            {r.por_hora.map((h) => (
              <li key={h.hora} className="grid grid-cols-[2.5rem_1fr_auto] items-center gap-2">
                <span className="tabular-nums text-texto-suave">{String(h.hora).padStart(2, "0")}h</span>
                <span className={cn("h-2 rounded", h === pico ? "bg-verde" : "bg-amarelo")} style={{ width: `${Math.max(4, (Number(h.total) / maior) * 100)}%` }} />
                <span className="tabular-nums">
                  {h.qtd} · {moeda(h.total)}
                </span>
              </li>
            ))}
          </ul>
          {pico && (
            <p className="mt-2 text-texto-suave">
              Horário de pico: <strong className="text-verde">{String(pico.hora).padStart(2, "0")}h</strong>, com {moeda(pico.total)}.
            </p>
          )}
          {r.madrugada.qtd > 0 && (
            <p className="mt-1 text-texto-suave">
              Depois da meia-noite: {r.madrugada.qtd} venda(s), {moeda(r.madrugada.total)}. Elas continuam no relatório do dia em que aconteceram.
            </p>
          )}
        </Secao>
      )}
      {r.mais_vendidos.length > 0 && (
        <Secao titulo="Mais vendidos">
          <ol className="flex flex-col gap-1.5">
            {r.mais_vendidos.map((p, i) => (
              <li key={p.produto_id} className="flex justify-between gap-2">
                <span className="min-w-0 truncate">
                  {i + 1}. {p.produto_nome}
                </span>
                <span className="shrink-0 text-texto-suave tabular-nums">
                  {numero(p.unidades)} un · {moeda(p.total)}
                </span>
              </li>
            ))}
          </ol>
        </Secao>
      )}
      {r.primeira_venda_em && r.ultima_venda_em && (
        <p className="text-texto-suave">
          Primeira venda às {horaDaEntrada(r.primeira_venda_em)} e última às {horaDaEntrada(r.ultima_venda_em)}.
        </p>
      )}
    </div>
  );
}

function Entregas({ dados }: { dados: RelatorioEntregas }) {
  const itens = Array.isArray(dados.itens) ? dados.itens : [];
  return (
    <Secao titulo="Entregas (fretes — fora do caixa)">
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-sm">
        <span>
          Fretes recebidos: <strong className="text-lg text-verde tabular-nums">{moeda(dados.total_fretes)}</strong>
        </span>
        <span className="text-texto-suave">{dados.qtd} {Number(dados.qtd) === 1 ? "entrega" : "entregas"}</span>
      </div>
      {itens.length === 0 ? (
        <p className="mt-2 text-sm text-texto-suave">Nenhuma entrega no período.</p>
      ) : (
        <ul className="mt-2 flex flex-col divide-y divide-linha text-sm">
          {itens.map((e) => (
            <li key={e.id} className={cn("flex flex-wrap justify-between gap-2 py-1.5", e.status === "cancelada" && "text-texto-suave line-through")}>
              <span className="min-w-0">
                {e.numero_formatado} · {dataHoraBR(e.created_at)}
                {e.cliente ? ` · ${e.cliente}` : ""}
              </span>
              <span className="shrink-0 tabular-nums">
                frete <strong>{moeda(e.taxa_entrega)}</strong> · produtos {moeda(e.total)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Secao>
  );
}

function Vendas() {
  const [periodo, setPeriodo] = useState<Periodo>(() => periodoDoAtalho("hoje"));
  const [busca, setBusca] = useState("");
  const [statusVenda, setStatusVenda] = useState<"todas" | "concluida" | "cancelada">("todas");
  const [formaVenda, setFormaVenda] = useState("");
  const filtro = { de: periodo.de, ate: periodo.ate };
  const resumo = useConsulta<ResumoVendas>("resumo_vendas", filtro);
  const lista = useConsulta<VendaResumo[]>("listar_vendas", filtro);
  const entregas = useConsulta<RelatorioEntregas>("relatorio_entregas", filtro);
  // dias de trabalho (0130): só leitura; sem a 0130 no banco, nada aparece
  const expediente = useConsulta<DadosExpediente>("expediente_dados", {});
  const diasTrabalho = diasNoPeriodo(expediente.dados?.dias, periodo.de, periodo.ate);
  const { pedirSenha, confirmarComSenha } = useSenha();
  const [cancelar, setCancelar] = useState<VendaResumo | null>(null);
  // excluir a venda de vez (0059): pede a senha de um administrador
  const [excluir, setExcluir] = useState<VendaResumo | null>(null);
  const [avisoVenda, setAvisoVenda] = useState<string | null>(null);
  const [ver, setVer] = useState<Venda | null>(null);
  const r = resumo.dados
    ? {
        ...resumo.dados,
        por_forma: resumo.dados.por_forma ?? {},
        mais_vendidos: Array.isArray(resumo.dados.mais_vendidos) ? resumo.dados.mais_vendidos : [],
      }
    : undefined;
  const vendas = Array.isArray(lista.dados) ? lista.dados : [];
  const vendasFiltradas = useMemo(
    () => vendas.filter((v) => contemBusca(busca, v.numero_formatado, v.cliente, ROTULO_FORMA[v.forma_pagamento], v.motivo_cancelamento) && (statusVenda === "todas" || v.status === statusVenda) && (!formaVenda || v.forma_pagamento === formaVenda)),
    [vendas, busca, statusVenda, formaVenda],
  );

  return (
    // minmax(0,1fr): a fileira de períodos rola por dentro e não alarga a
    // tela (no celular a lixeira e o "Cancelar" das vendas ficavam fora)
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <FiltroPeriodo valor={periodo} aoMudar={setPeriodo} comHoje />
      {(resumo.erro || lista.erro) && <Aviso tom="erro">{resumo.erro ?? lista.erro}</Aviso>}
      {r && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            <Tile rotulo="Total vendido" valor={moeda(r.total)} destaque />
            <Tile rotulo="Descontos concedidos" valor={moeda(r.descontos)} />
            <Tile rotulo="Vendas" valor={String(r.qtd_vendas)} />
            <Tile rotulo="Ticket médio" valor={moeda(r.ticket_medio)} />
            <Tile rotulo="Custo total" valor={moeda(r.custo_total)} />
            <Tile rotulo="Margem estimada" valor={moeda(r.margem)} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Secao titulo="Por forma de pagamento">
              <ul className="flex flex-col gap-1.5 text-sm">
                {FORMAS_PAGAMENTO.filter((f) => r.por_forma[f.valor]).map((f) => (
                  <li key={f.valor} className="flex justify-between">
                    <span>{f.rotulo}</span>
                    <strong className="tabular-nums">{moeda(r.por_forma[f.valor])}</strong>
                  </li>
                ))}
                {Object.keys(r.por_forma).length === 0 && <li className="text-texto-suave">Nenhuma venda no período.</li>}
                {r.canceladas > 0 && <li className="text-texto-suave">{r.canceladas} venda(s) cancelada(s), fora do total.</li>}
              </ul>
            </Secao>
            <Secao titulo="Mais vendidos">
              <ol className="flex flex-col gap-1.5 text-sm">
                {r.mais_vendidos.map((p, i) => (
                  <li key={p.produto_id} className="flex justify-between gap-2">
                    <span className="min-w-0 truncate">
                      {i + 1}. {p.produto_nome}
                    </span>
                    <span className="shrink-0 text-texto-suave tabular-nums">
                      {numero(p.unidades)} un · {moeda(p.total)}
                    </span>
                  </li>
                ))}
                {r.mais_vendidos.length === 0 && <li className="text-texto-suave">—</li>}
              </ol>
            </Secao>
          </div>
        </>
      )}
      {entregas.dados && <Entregas dados={entregas.dados} />}
      {diasTrabalho.length > 0 && <HorasTrabalhadas dias={diasTrabalho} />}
      {avisoVenda && <Aviso tom="sucesso">{avisoVenda}</Aviso>}
      <Secao titulo="Vendas do período" semPadding>
        {!lista.dados && !lista.erro && <Carregando />}
        {lista.dados && vendas.length === 0 && <p className="px-5 pb-4 text-sm text-texto-suave">Nenhuma venda no período.</p>}
        {vendas.length > 0 && (
          <div className="grid gap-2 border-b border-linha px-4 py-3 sm:grid-cols-[minmax(0,1fr)_12rem_12rem] sm:px-5">
            <CampoBusca valor={busca} aoMudar={setBusca} placeholder="Pesquisar número, cliente ou motivo" />
            <Select value={statusVenda} onChange={(e) => setStatusVenda(e.target.value as typeof statusVenda)} aria-label="Filtrar vendas por status">
              <option value="todas">Todos os status</option>
              <option value="concluida">Concluídas</option>
              <option value="cancelada">Canceladas</option>
            </Select>
            <Select value={formaVenda} onChange={(e) => setFormaVenda(e.target.value)} aria-label="Filtrar vendas por pagamento">
              <option value="">Todas as formas</option>
              {FORMAS_PAGAMENTO.map((f) => <option key={f.valor} value={f.valor}>{f.rotulo}</option>)}
            </Select>
          </div>
        )}
        {vendas.length > 0 && vendasFiltradas.length === 0 && <p className="px-5 pb-4 text-sm text-texto-suave">Nenhuma venda corresponde aos filtros.</p>}
        {vendasFiltradas.length > 0 && (
          <ul className="divide-y divide-linha">
            {vendasFiltradas.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <button type="button" className="min-w-0 flex-1 text-left" onClick={async () => setVer(await chamar<Venda>("obter_venda", { id: v.id }))}>
                  <span className="block font-medium text-verde">
                    {v.numero_formatado} · {ROTULO_FORMA[v.forma_pagamento]} {v.status === "cancelada" && <Badge tone="perigo">Cancelada</Badge>}
                  </span>
                  <span className="text-sm break-words text-texto-suave [overflow-wrap:anywhere]">
                    {dataHoraBR(v.created_at)} · {v.qtd_itens} {v.qtd_itens === 1 ? "item" : "itens"}
                    {v.cliente && ` · ${v.cliente}`}
                    {Number(v.desconto) > 0 && ` · Descontos: ${moeda(v.desconto)}`}
                    {v.troco !== null && ` · Troco: ${moeda(v.troco)}`}
                    {v.motivo_cancelamento && ` · Motivo: ${v.motivo_cancelamento}`}
                  </span>
                </button>
                <span className="flex items-center gap-2">
                  <strong className={cn("tabular-nums", v.status === "cancelada" ? "text-texto-suave line-through" : "text-verde")}>{moeda(v.total)}</strong>
                  {v.status === "concluida" && (
                    <Button size="sm" variant="fantasma" onClick={async () => (await pedirSenha("cancelar_venda")) && setCancelar(v)}>
                      Cancelar
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="fantasma"
                    aria-label={`Excluir a venda ${v.numero_formatado}`}
                    title="Excluir a venda de vez (pede a senha do administrador)"
                    className="text-perigo"
                    onClick={async () => (await confirmarComSenha(`Excluir a venda ${v.numero_formatado}`)) && setExcluir(v)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Secao>
      <Confirmar
        aberto={cancelar !== null}
        titulo={`Cancelar a venda ${cancelar?.numero_formatado ?? ""}?`}
        mensagem="Os produtos voltam para o estoque e a venda sai dos totais. A venda continua registrada como cancelada."
        pedirMotivo
        rotuloMotivo="Motivo do cancelamento"
        perigo
        textoConfirmar="Cancelar venda"
        aoFechar={() => setCancelar(null)}
        aoConfirmar={async (motivo) => {
          await executar("cancelar_venda", { id: cancelar!.id, motivo });
        }}
      />
      <Confirmar
        aberto={excluir !== null}
        titulo={`Excluir a venda ${excluir?.numero_formatado ?? ""}?`}
        mensagem={
          excluir && (
            <p>
              A venda ({moeda(excluir.total)}{excluir.status === "cancelada" ? ", cancelada" : ""}) é apagada de vez do banco de dados: os produtos voltam para o estoque e ela
              sai do caixa e dos relatórios, como se nunca tivesse existido. Não dá para desfazer. Para guardar o registro, use “Cancelar”.
            </p>
          )
        }
        perigo
        textoConfirmar="Excluir de vez"
        aoFechar={() => setExcluir(null)}
        aoConfirmar={async () => {
          const r = await executar<{ numero_formatado: string }>("excluir_venda", { id: excluir!.id });
          setAvisoVenda(`Venda ${r.numero_formatado} excluída.`);
        }}
      />
      {ver && <Comprovante venda={ver} aoAtualizar={setVer} aoFechar={() => setVer(null)} />}
    </div>
  );
}

function Tile({ rotulo, valor, destaque }: { rotulo: string; valor: string; destaque?: boolean }) {
  return (
    <div className={destaque ? "rounded-xl bg-verde px-4 py-3" : "rounded-xl border border-linha bg-superficie px-4 py-3"}>
      <p className={destaque ? "text-xs font-medium tracking-wide text-ouro" : "text-xs font-medium tracking-wide text-texto-suave"}>{rotulo}</p>
      <p className={destaque ? "mt-1 text-2xl font-bold text-creme tabular-nums" : "mt-1 text-xl font-bold text-verde tabular-nums"}>{valor}</p>
    </div>
  );
}

/** botão pequeno das opções raras do pagamento (Entrega, Desconto, Cliente) */
function BotaoOpcao({ ativo, onClick, children }: { ativo: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex h-9 min-w-0 items-center justify-center gap-1 rounded-lg border px-2 text-xs font-medium",
        ativo ? "border-verde bg-verde/10 font-semibold text-verde" : "border-linha bg-superficie text-verde",
      )}
    >
      {children}
    </button>
  );
}
