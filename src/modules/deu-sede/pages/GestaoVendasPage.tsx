import { useMemo, useState, type ReactNode } from "react";
import { Banknote, CreditCard, FileDown, HandCoins, Lock, FileSpreadsheet, FileText, QrCode, Receipt, SlidersHorizontal, Trash2, Truck, X } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { FiltroPeriodo } from "@/modules/deu-sede/components/FiltroPeriodo";
import { Aviso, Carregando, Vazio } from "@/modules/deu-sede/components/ui/aviso";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { Confirmar, Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { CampoBusca, Segmentado } from "@/modules/deu-sede/components/ui/filtros";
import { Select } from "@/modules/deu-sede/components/ui/input";
import { Secao, Tabela } from "@/modules/deu-sede/components/ui/secao";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import type { Empresa, Venda } from "@/modules/deu-sede/data/tipos";
import { exportarExcel, exportarPdf, exportarWord, type Relatorio } from "@/modules/deu-sede/exportar";
import { dataHoraBR, moeda, numero } from "@/modules/deu-sede/domain/formatos";
import { FILTROS_INICIAIS, FORMAS, ROTULO_FORMA, filtrar, resumir, type DadosGestao, type FiltrosGestao, type Linha, type VendaGestao } from "@/modules/deu-sede/domain/gestaoVendas";
import { periodoDoAtalho, type Periodo } from "@/modules/deu-sede/domain/periodo";
import { lerFormaSaida, resumirSaidas, ROTULO_FORMA_SAIDA, type SaidaCaixaLinha } from "@/modules/deu-sede/domain/formaSaida";
import { AreaProtegida, useSenha } from "@/modules/deu-sede/senha";
import { cn } from "@/lib/utils";
import { SaidaCaixaDialogo } from "@/modules/deu-sede/pages/SaidaCaixa";
import { FecharCaixaDialogo } from "@/modules/deu-sede/pages/FecharCaixa";
import { CHAVE_COPAO, lerTiposCopao, relatorioCopao } from "@/modules/deu-sede/domain/copao";

// GESTÃO DE VENDAS DO PDV (0067): filtros, ganho, quanto entrou em cada
// forma de pagamento, resumos por dia/hora/produto/categoria/vendedor,
// lista das vendas (ver, cancelar, excluir) e relatório em PDF, Word ou Excel.

type Visao = "vendas" | "dia" | "hora" | "produto" | "categoria" | "vendedor";

const dataBR = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};
const pct = (n: number | null) => (n === null ? "—" : `${numero(n, 2)}%`);

export function GestaoVendasPage() {
  return (
    <AreaProtegida area="relatorios">
      <GestaoVendas />
    </AreaProtegida>
  );
}

function GestaoVendas() {
  const [periodo, setPeriodo] = useState<Periodo>(() => periodoDoAtalho("hoje"));
  const [f, setF] = useState<FiltrosGestao>(FILTROS_INICIAIS);
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const [visao, setVisao] = useState<Visao>("vendas");
  const { dados, erro, carregando } = useConsulta<DadosGestao>("gestao_vendas", { de: periodo.de, ate: periodo.ate });
  const empresa = useConsulta<Empresa | null>("empresa");
  // retiradas do caixa no PDV (saídas) no mesmo período
  const saidasQ = useConsulta<SaidaCaixaLinha[]>("listar_saidas_caixa", { de: periodo.de, ate: periodo.ate });
  const saidas = useMemo(() => (Array.isArray(saidasQ.dados) ? saidasQ.dados : []), [saidasQ.dados]);
  const rs = useMemo(() => resumirSaidas(saidas), [saidas]);
  // saldo total do caixa (0073): as saídas saem daqui, não das vendas do dia
  const saldoQ = useConsulta<{ saldo: number | null }>("saldo_caixa_pdv", {});
  // copão (teste): ml e garrafas, lidos das vendas (sem baixar estoque)
  const copaoCfg = useConsulta<{ dados?: unknown } | null>("obter_rascunho", { chave: CHAVE_COPAO });
  const tiposCopao = useMemo(() => lerTiposCopao(copaoCfg.dados?.dados ?? null), [copaoCfg.dados]);

  const saldoTotal = saldoQ.erro || saldoQ.dados?.saldo === null || saldoQ.dados?.saldo === undefined ? null : Number(saldoQ.dados.saldo);
  const [verSaidas, setVerSaidas] = useState(false);
  const [saidaAberta, setSaidaAberta] = useState(false);
  const [fechandoCaixa, setFechandoCaixa] = useState(false);
  const [exportando, setExportando] = useState<string | null>(null);
  const [erroExport, setErroExport] = useState<string | null>(null);
  const [ver, setVer] = useState<VendaGestao | null>(null);
  const [cancelar, setCancelar] = useState<VendaGestao | null>(null);
  const [excluir, setExcluir] = useState<VendaGestao | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const { pedirSenha, confirmarComSenha } = useSenha();

  const filtrado = useMemo(() => (dados ? filtrar(dados, f) : null), [dados, f]);
  const copoes = useMemo(() => {
    if (!filtrado) return [];
    const ok = new Set(filtrado.vendas.filter((v) => v.status === "concluida").map((v) => v.id));
    return relatorioCopao(filtrado.itens.filter((i) => ok.has(i.venda_id)), tiposCopao);
  }, [filtrado, tiposCopao]);
  const r = useMemo(() => (filtrado ? resumir(filtrado.vendas, filtrado.itens) : null), [filtrado]);
  const categorias = useMemo(() => [...new Set((dados?.itens ?? []).map((i) => i.categoria ?? "Sem categoria"))].sort((a, b) => a.localeCompare(b, "pt-BR")), [dados]);
  const vendedores = useMemo(() => [...new Set((dados?.vendas ?? []).map((v) => v.vendedor ?? "Sem nome"))].sort((a, b) => a.localeCompare(b, "pt-BR")), [dados]);
  const mudar = (c: Partial<FiltrosGestao>) => setF((x) => ({ ...x, ...c }));
  const qtdFiltros = [f.status !== "concluida", f.forma, f.entrega !== "todas", f.categoria, f.vendedor].filter(Boolean).length;

  const textoPeriodo = periodo.de === periodo.ate ? dataBR(periodo.de) : `${dataBR(periodo.de)} a ${dataBR(periodo.ate)}`;
  function descreverFiltros(): string[] {
    const l: string[] = [];
    l.push(f.status === "todas" ? "Concluídas e canceladas" : f.status === "cancelada" ? "Só canceladas" : "Só concluídas");
    if (f.forma) l.push(`Pagamento: ${ROTULO_FORMA[f.forma]}`);
    if (f.entrega !== "todas") l.push(f.entrega === "com" ? "Só com entrega" : "Sem entrega");
    if (f.categoria) l.push(`Categoria: ${f.categoria}`);
    if (f.vendedor) l.push(`Vendedor: ${f.vendedor}`);
    if (f.busca.trim()) l.push(`Busca: “${f.busca.trim()}”`);
    return l;
  }

  function montarRelatorio(): Relatorio | null {
    if (!r || !filtrado) return null;
    const tab = (titulo: string, rotulo: string, linhas: Linha[], qtd: string, fmtChave?: (k: string) => string) => ({
      titulo,
      colunas: [{ titulo: rotulo }, { titulo: qtd, formato: "numero" as const }, { titulo: "Vendido", formato: "moeda" as const }, { titulo: "Custo", formato: "moeda" as const }, { titulo: "Ganho", formato: "moeda" as const }, { titulo: "Margem" }],
      linhas: linhas.map((l) => [fmtChave ? fmtChave(l.chave) : l.chave, l.qtd, l.total, l.custo, l.lucro, pct(l.total > 0 ? (l.lucro / l.total) * 100 : null)]),
      totais: ["Total", linhas.reduce((s, l) => s + l.qtd, 0), linhas.reduce((s, l) => s + l.total, 0), linhas.reduce((s, l) => s + l.custo, 0), linhas.reduce((s, l) => s + l.lucro, 0), null] as (string | number | null)[],
    });
    return {
      titulo: "Gestão de vendas do PDV",
      subtitulo: "Gestão de vendas",
      empresa: empresa.dados?.nome || "DEU SEDE!",
      periodo: textoPeriodo,
      filtros: descreverFiltros(),
      resumo: [
        ["Total vendido", moeda(r.faturamento)],
        ["Custo dos produtos", moeda(r.custo)],
        ["Ganho (vendido - custo)", `${moeda(r.ganho)} (${pct(r.margem)})`],
        ["Vendas", String(r.qtdVendas)],
        ["Ticket médio", moeda(r.ticketMedio)],
        ["Itens vendidos (unidades)", numero(r.unidades)],
        ["Descontos dados", moeda(r.descontos)],
        ...FORMAS.filter((x) => r.porForma[x.valor] > 0 || x.valor !== "outro").map((x) => [`Entrou em ${x.rotulo}`, moeda(r.porForma[x.valor])] as [string, string]),
        ["Cartão (débito + crédito)", moeda(r.cartao)],
        ["Saídas de caixa em dinheiro (saem do saldo total)", moeda(rs.dinheiro)],
        ["Saídas de caixa em PIX (saem do saldo total)", moeda(rs.pix)],
        ...(rs.semForma > 0 ? [["Retiradas sem forma (antigas)", moeda(rs.semForma)] as [string, string]] : []),
        ["Saldo total em caixa (agora)", saldoTotal === null ? "—" : moeda(saldoTotal)],
        ["Fretes de entrega (fora do caixa)", `${moeda(r.fretes)} (${r.qtdEntregas} entregas)`],
        ["Vendas canceladas", `${r.canceladas} (${moeda(r.valorCancelado)})`],
      ],
      observacao: r.semCusto ? `${r.semCusto} item(ns) vendido(s) sem custo cadastrado: o ganho deles aparece maior do que é.` : undefined,
      tabelas: [
        {
          titulo: "Por dia",
          colunas: [{ titulo: "Dia" }, { titulo: "Vendas", formato: "numero" }, { titulo: "Vendido", formato: "moeda" }, { titulo: "Ganho", formato: "moeda" }, ...FORMAS.map((x) => ({ titulo: x.rotulo, formato: "moeda" as const }))],
          linhas: r.porDia.map((d) => [dataBR(d.chave), d.qtd, d.total, d.lucro, ...FORMAS.map((x) => d.formas[x.valor])]),
          totais: ["Total", r.qtdVendas, r.faturamento, r.ganho, ...FORMAS.map((x) => r.porForma[x.valor])],
        },
        {
          titulo: "Saídas de caixa (data, hora e quem lançou)",
          colunas: [{ titulo: "Data e hora" }, { titulo: "Forma" }, { titulo: "Descrição" }, { titulo: "Quem" }, { titulo: "Situação" }, { titulo: "Valor", formato: "moeda" }],
          linhas: saidas.map((x) => {
            const { forma, texto } = lerFormaSaida(x.descricao);
            return [dataHoraBR(x.created_at), forma ? ROTULO_FORMA_SAIDA[forma] : "—", texto, x.quem ?? "", x.estornada ? "Desfeita" : "Feita", Number(x.valor)];
          }),
          totais: ["Total (sem as desfeitas)", null, null, null, null, rs.total],
        },
        ...(copoes.length
          ? [
              {
                titulo: "Copões (ml e garrafas — sem baixar estoque)",
                colunas: [{ titulo: "Copão" }, { titulo: "Bebida" }, { titulo: "Copões", formato: "numero" as const }, { titulo: "ml", formato: "numero" as const }, { titulo: "Garrafas", formato: "numero" as const }, { titulo: "Vendido", formato: "moeda" as const }],
                linhas: copoes.map((c) => [c.tipo, c.bebida, c.copoes, c.ml, c.garrafas, c.valor]),
              },
            ]
          : []),
        tab("Por produto", "Produto", r.porProduto, "Unidades"),
        tab("Por categoria", "Categoria", r.porCategoria, "Unidades"),
        tab("Por vendedor", "Vendedor", r.porVendedor, "Vendas"),
        tab("Por hora", "Hora", r.porHora, "Vendas", (k) => `${k}h`),
        {
          titulo: "Vendas",
          colunas: [{ titulo: "Venda" }, { titulo: "Data e hora" }, { titulo: "Cliente" }, { titulo: "Pagamento" }, { titulo: "Situação" }, { titulo: "Total", formato: "moeda" }, { titulo: "Ganho", formato: "moeda" }, { titulo: "Frete", formato: "moeda" }],
          linhas: filtrado.vendas.map((v) => [
            v.numero_formatado,
            dataHoraBR(v.created_at),
            v.cliente ?? "",
            v.pagamentos.map((p) => `${ROTULO_FORMA[p.forma]} ${moeda(p.valor)}`).join(" + "),
            v.status === "cancelada" ? "Cancelada" : "Concluída",
            v.total,
            v.status === "cancelada" ? null : Number(v.total) - Number(v.custo_total),
            Number(v.taxa_entrega) || null,
          ]),
        },
      ],
    };
  }

  async function exportar(tipo: "pdf" | "word" | "excel") {
    const rel = montarRelatorio();
    if (!rel) return;
    setExportando(tipo);
    setErroExport(null);
    try {
      if (tipo === "pdf") await exportarPdf(rel);
      else if (tipo === "word") exportarWord(rel);
      else await exportarExcel(rel);
    } catch (e) {
      setErroExport((e as Error).message);
    } finally {
      setExportando(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Gestão de vendas"
        description="Vendas do PDV: quanto vendeu, quanto ganhou e quanto entrou em dinheiro, PIX e cartão. Filtre e gere o relatório."
        actions={
          // w-full: com vários botões o grupo quebra de linha em vez de passar da tela (o cabeçalho não deixa o grupo encolher)
          <div className="flex w-full flex-wrap gap-2">
            <Button onClick={() => setFechandoCaixa(true)} title="Conferir o dinheiro da gaveta e fechar o caixa do dia">
              <Lock className="size-4" /> Fechar caixa
            </Button>
            <Button variant="contorno" onClick={() => setSaidaAberta(true)} title="Lançar dinheiro que saiu do caixa (compra de mercadoria, serviço, outros)">
              <HandCoins className="size-4" /> Saída de caixa
            </Button>
            <Button variant="contorno" disabled={!r || !!exportando} onClick={() => void exportar("pdf")}>
              <FileDown className="size-4" /> {exportando === "pdf" ? "Gerando…" : "PDF"}
            </Button>
            <Button variant="contorno" disabled={!r || !!exportando} onClick={() => void exportar("word")}>
              <FileText className="size-4" /> Word
            </Button>
            <Button variant="contorno" disabled={!r || !!exportando} onClick={() => void exportar("excel")}>
              <FileSpreadsheet className="size-4" /> {exportando === "excel" ? "Gerando…" : "Excel"}
            </Button>
          </div>
        }
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <FiltroPeriodo valor={periodo} aoMudar={setPeriodo} comHoje />
        <div className="flex items-center gap-2">
          <CampoBusca valor={f.busca} aoMudar={(busca) => mudar({ busca })} placeholder="Número da venda, cliente ou produto" className="min-w-0 flex-1" />
          <Button variant={filtrosAbertos ? "secundario" : "contorno"} aria-expanded={filtrosAbertos} onClick={() => setFiltrosAbertos(!filtrosAbertos)}>
            <SlidersHorizontal className="size-4" /> <span className="hidden sm:inline">Filtros</span>
            {qtdFiltros > 0 && <span className="rounded-full bg-amarelo px-1.5 text-xs font-bold text-verde">{qtdFiltros}</span>}
          </Button>
          {(qtdFiltros > 0 || f.busca) && (
            <Button variant="fantasma" onClick={() => setF(FILTROS_INICIAIS)} aria-label="Limpar filtros">
              <X className="size-4" /> <span className="hidden sm:inline">Limpar</span>
            </Button>
          )}
        </div>
        {filtrosAbertos && (
          <div className="grid gap-2 rounded-2xl border border-linha bg-superficie p-3 sm:grid-cols-2 lg:grid-cols-5" role="group" aria-label="Filtros das vendas">
            <Select aria-label="Situação" value={f.status} onChange={(e) => mudar({ status: e.target.value as FiltrosGestao["status"] })}>
              <option value="concluida">Só concluídas</option>
              <option value="cancelada">Só canceladas</option>
              <option value="todas">Concluídas e canceladas</option>
            </Select>
            <Select aria-label="Forma de pagamento" value={f.forma} onChange={(e) => mudar({ forma: e.target.value as FiltrosGestao["forma"] })}>
              <option value="">Todas as formas</option>
              {FORMAS.map((x) => (
                <option key={x.valor} value={x.valor}>
                  {x.rotulo}
                </option>
              ))}
              <option value="misto">Pagamento dividido</option>
            </Select>
            <Select aria-label="Entrega" value={f.entrega} onChange={(e) => mudar({ entrega: e.target.value as FiltrosGestao["entrega"] })}>
              <option value="todas">Com e sem entrega</option>
              <option value="com">Só com entrega</option>
              <option value="sem">Sem entrega</option>
            </Select>
            <Select aria-label="Categoria" value={f.categoria} onChange={(e) => mudar({ categoria: e.target.value })}>
              <option value="">Todas as categorias</option>
              {categorias.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
            <Select aria-label="Vendedor" value={f.vendedor} onChange={(e) => mudar({ vendedor: e.target.value })}>
              <option value="">Todos os vendedores</option>
              {vendedores.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </div>
        )}
        {erro && <Aviso tom="erro">{erro}</Aviso>}
        {erroExport && <Aviso tom="erro">{erroExport}</Aviso>}
        {aviso && <Aviso tom="sucesso">{aviso}</Aviso>}
        {!dados && carregando && <Carregando />}
        {r && filtrado && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Bloco rotulo="Total vendido" valor={moeda(r.faturamento)} destaque detalhe={`${r.qtdVendas} ${r.qtdVendas === 1 ? "venda" : "vendas"} · ticket ${moeda(r.ticketMedio)}`} explica="Soma das vendas concluídas no período, já com os descontos e sem o frete. Ticket médio = total ÷ número de vendas." />
              <Bloco rotulo="Ganho (vendido − custo)" valor={moeda(r.ganho)} detalhe={`margem ${pct(r.margem)} · custo ${moeda(r.custo)}`} tom={r.ganho < 0 ? "perigo" : "sucesso"} explica="Total vendido menos o custo dos produtos vendidos (preço de compra cadastrado). Margem = ganho ÷ total vendido." />
              <Bloco rotulo="Itens vendidos" valor={`${numero(r.unidades)} un`} detalhe={r.descontos > 0 ? `descontos: ${moeda(r.descontos)}` : "sem descontos"} explica="Quantas unidades saíram (caixa e fardo contam pelas unidades de dentro). Descontos = o que foi abatido nas vendas." />
              <Bloco rotulo="Canceladas" valor={String(r.canceladas)} detalhe={r.canceladas ? `${moeda(r.valorCancelado)} (fora do total)` : "nenhuma"} explica="Vendas canceladas no período. O valor delas não entra no total, no ganho nem no caixa." />
            </div>
            <Card className="p-4">
              <p className="text-sm font-semibold text-verde">Quanto entrou em cada forma</p>
              <p className="mb-3 text-xs text-texto-suave">Quanto das vendas foi pago em cada forma. A barra e o % mostram a parte de cada forma no total vendido.</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <Forma icone={<Banknote className="size-4" />} rotulo="Dinheiro" valor={r.porForma.dinheiro} total={r.faturamento} explica="Pago em dinheiro (entra na gaveta)." />
                <Forma icone={<QrCode className="size-4" />} rotulo="PIX" valor={r.porForma.pix} total={r.faturamento} explica="Pago por PIX (cai na conta)." />
                <Forma icone={<CreditCard className="size-4" />} rotulo="Débito" valor={r.porForma.debito} total={r.faturamento} explica="Pago no cartão de débito (valor cobrado do cliente)." />
                <Forma icone={<CreditCard className="size-4" />} rotulo="Crédito" valor={r.porForma.credito} total={r.faturamento} explica="Pago no cartão de crédito (valor cobrado do cliente)." />
                <Forma icone={<CreditCard className="size-4" />} rotulo="Cartão (déb. + créd.)" valor={r.cartao} total={r.faturamento} explica="Débito e crédito somados." />
                <Forma icone={<Receipt className="size-4" />} rotulo="Outro" valor={r.porForma.outro} total={r.faturamento} explica="Outras formas de pagamento." />
              </div>
              <div className="mt-3 grid gap-2 rounded-xl border border-linha bg-offwhite/60 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-verde">
                    <HandCoins className="mr-1 inline size-4 align-[-3px]" /> Caixa
                  </p>
                  <Button size="sm" variant="contorno" onClick={() => setVerSaidas(true)}>
                    Ver retiradas ({rs.quantidade})
                  </Button>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="min-w-0 rounded-lg border border-linha bg-superficie p-2.5">
                    <p className="text-xs text-texto-suave">Saldo total em caixa (agora)</p>
                    <p className={cn("text-xl font-bold tabular-nums", (saldoTotal ?? 0) < 0 ? "text-perigo" : "text-verde")}>{saldoTotal === null ? "—" : moeda(saldoTotal)}</p>
                    <p className="mt-1 text-xs leading-snug text-texto-suave/90">Tudo o que as vendas do PDV colocaram no caixa desde o início, menos todas as saídas de caixa. Não depende do período escolhido.</p>
                  </div>
                  <div className="min-w-0 rounded-lg border border-linha bg-superficie p-2.5">
                    <p className="text-xs text-texto-suave">Saídas de caixa no período</p>
                    <p className="text-xl font-bold text-perigo tabular-nums">{moeda(rs.total)}</p>
                    <p className="text-xs text-texto-suave tabular-nums">
                      dinheiro {moeda(rs.dinheiro)} · PIX {moeda(rs.pix)}
                    </p>
                    <p className="mt-1 text-xs leading-snug text-texto-suave/90">Saem do saldo total em caixa, não das vendas do dia: os valores de venda acima não mudam. Cada saída fica com data, hora e quem lançou.</p>
                  </div>
                </div>
                {rs.semForma > 0 && <p className="text-xs text-texto-suave">{moeda(rs.semForma)} em retiradas antigas, sem dinheiro/PIX informado: entram só no total.</p>}
                {saidasQ.erro && <p className="text-xs text-perigo">Não deu para ler as retiradas: {saidasQ.erro}</p>}
              </div>
              <p className="mt-3 text-xs text-texto-suave">
                <Truck className="mr-1 inline size-3.5 align-[-2px]" /> Fretes de entrega: <strong className="text-verde">{moeda(r.fretes)}</strong> em {r.qtdEntregas}{" "}
                {r.qtdEntregas === 1 ? "entrega" : "entregas"} (fora do caixa e do total). Pagamento dividido entra em cada forma pelo valor de cada parte.
              </p>
              {r.semCusto > 0 && <p className="mt-1 text-xs text-marrom">{r.semCusto} item(ns) vendido(s) sem custo cadastrado: o ganho deles aparece maior do que é.</p>}
            </Card>

            {copoes.length > 0 && (
              <Card className="p-4">
                <p className="text-sm font-semibold text-verde">Copões: quanto de bebida saiu</p>
                <p className="mb-3 text-xs text-texto-suave">Conta os ml de cada copão vendido no período e quantas garrafas isso dá. É só a conta: o estoque das garrafas não muda. Tipos e ml em Produtos → Copão.</p>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {copoes.map((c) => (
                    <div key={c.tipo} className="rounded-xl border border-linha p-3">
                      <p className="flex justify-between gap-2 text-sm font-semibold text-verde">
                        <span>Copão {c.tipo}</span>
                        <span className="tabular-nums">{numero(c.copoes)} vendidos</span>
                      </p>
                      <p className="text-xs text-texto-suave">{c.bebida}</p>
                      <p className="mt-1 text-xl font-black text-verde tabular-nums">
                        {numero(c.ml)} ml{c.garrafas !== null && <span className="text-base font-bold"> = {numero(c.garrafas, 2)} garrafas</span>}
                      </p>
                      <p className="text-xs text-texto-suave">
                        vendido {moeda(c.valor)}
                        {c.semMl > 0 && ` · ${numero(c.semMl)} lançados do jeito antigo (sem ml, fora da conta)`}
                      </p>
                    </div>
                  ))}
                </div>
              </Card>
            )}

            <Segmentado<Visao>
              rotulo="Ver"
              valor={visao}
              aoMudar={setVisao}
              opcoes={[
                { valor: "vendas", rotulo: `Vendas (${filtrado.vendas.length})` },
                { valor: "dia", rotulo: "Por dia" },
                { valor: "hora", rotulo: "Por hora" },
                { valor: "produto", rotulo: "Produtos" },
                { valor: "categoria", rotulo: "Categorias" },
                { valor: "vendedor", rotulo: "Vendedores" },
              ]}
            />

            <p className="-mt-2 text-xs text-texto-suave">
              {
                {
                  vendas: "Cada venda do período: toque para ver os itens, cancelar ou excluir.",
                  dia: "Vendido, ganho e quanto entrou em cada forma, dia a dia.",
                  hora: "Em que horário mais se vende (soma de todos os dias do período).",
                  produto: "Quanto cada produto vendeu: unidades, total, custo, ganho e margem.",
                  categoria: "O mesmo, somado por categoria de produto.",
                  vendedor: "Quanto cada pessoa vendeu no PDV.",
                }[visao]
              }
            </p>
            {visao === "vendas" &&
              (filtrado.vendas.length === 0 ? (
                <Vazio icone={Receipt} titulo="Nenhuma venda">
                  Nenhuma venda no período com esses filtros.
                </Vazio>
              ) : (
                <Secao titulo="Vendas" semPadding>
                  <Tabela semBusca>
                    <thead>
                      <tr>
                        <th>Venda</th>
                        <th>Data e hora</th>
                        <th>Cliente</th>
                        <th>Pagamento</th>
                        <th className="num">Total</th>
                        <th className="num">Ganho</th>
                        <th>Vendedor</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {filtrado.vendas.map((v) => (
                        <tr key={v.id} className={cn(v.status === "cancelada" && "text-texto-suave")}>
                          <td>
                            <button type="button" className="font-semibold text-verde underline" onClick={() => setVer(v)}>
                              {v.numero_formatado}
                            </button>{" "}
                            {v.status === "cancelada" && <Badge tone="perigo">cancelada</Badge>}
                            {Number(v.taxa_entrega) > 0 && <Badge tone="amarelo">entrega {moeda(v.taxa_entrega)}</Badge>}
                          </td>
                          <td>{dataHoraBR(v.created_at)}</td>
                          <td>{v.cliente ?? "—"}</td>
                          <td className="whitespace-normal">{v.pagamentos.map((p) => `${ROTULO_FORMA[p.forma]} ${moeda(p.valor)}`).join(" + ")}</td>
                          <td className={cn("num font-semibold", v.status === "cancelada" && "line-through")}>{moeda(v.total)}</td>
                          <td className="num">{v.status === "cancelada" ? "—" : moeda(Number(v.total) - Number(v.custo_total))}</td>
                          <td>{v.vendedor ?? "—"}</td>
                          <td>
                            <div className="flex justify-end gap-1">
                              {v.status === "concluida" && (
                                <Button size="sm" variant="fantasma" onClick={async () => (await pedirSenha("cancelar_venda")) && setCancelar(v)}>
                                  Cancelar
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="fantasma"
                                aria-label={`Excluir a venda ${v.numero_formatado}`}
                                onClick={async () => (await confirmarComSenha(`Excluir a venda ${v.numero_formatado}`)) && setExcluir(v)}
                              >
                                <Trash2 className="size-4" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </Tabela>
                </Secao>
              ))}
            {visao === "dia" && (
              <Secao titulo="Por dia" semPadding>
                <Tabela semBusca>
                  <thead>
                    <tr>
                      <th>Dia</th>
                      <th className="num">Vendas</th>
                      <th className="num">Vendido</th>
                      <th className="num">Ganho</th>
                      {FORMAS.map((x) => (
                        <th key={x.valor} className="num">
                          {x.rotulo}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {r.porDia.map((d) => (
                      <tr key={d.chave}>
                        <td>{dataBR(d.chave)}</td>
                        <td className="num">{d.qtd}</td>
                        <td className="num font-semibold">{moeda(d.total)}</td>
                        <td className="num">{moeda(d.lucro)}</td>
                        {FORMAS.map((x) => (
                          <td key={x.valor} className="num">
                            {d.formas[x.valor] ? moeda(d.formas[x.valor]) : "—"}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </Tabela>
              </Secao>
            )}
            {visao === "hora" && <TabelaLinhas titulo="Por hora (qual horário vende mais)" rotulo="Hora" qtd="Vendas" linhas={r.porHora} chave={(k) => `${k}h às ${k}h59`} barra />}
            {visao === "produto" && <TabelaLinhas titulo="Produtos vendidos" rotulo="Produto" qtd="Unidades" linhas={r.porProduto} busca />}
            {visao === "categoria" && <TabelaLinhas titulo="Por categoria" rotulo="Categoria" qtd="Unidades" linhas={r.porCategoria} barra />}
            {visao === "vendedor" && <TabelaLinhas titulo="Por vendedor" rotulo="Vendedor" qtd="Vendas" linhas={r.porVendedor} barra />}
          </>
        )}
      </div>

      {saidaAberta && <SaidaCaixaDialogo aoFechar={() => setSaidaAberta(false)} />}
      {fechandoCaixa && <FecharCaixaDialogo aoFechar={() => setFechandoCaixa(false)} />}
      {verSaidas && <RetiradasDialogo saidas={saidas} periodo={textoPeriodo} aoFechar={() => setVerSaidas(false)} />}
      {ver && <DetalheVenda venda={ver} aoFechar={() => setVer(null)} />}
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
          setAviso(`Venda ${cancelar!.numero_formatado} cancelada.`);
        }}
      />
      <Confirmar
        aberto={excluir !== null}
        titulo={`Excluir a venda ${excluir?.numero_formatado ?? ""}?`}
        mensagem={
          excluir && (
            <p>
              A venda ({moeda(excluir.total)}) é apagada de vez: os produtos voltam para o estoque e ela sai do caixa e dos relatórios. Não dá para desfazer. Para guardar o registro, use
              “Cancelar”.
            </p>
          )
        }
        perigo
        textoConfirmar="Excluir de vez"
        aoFechar={() => setExcluir(null)}
        aoConfirmar={async () => {
          const x = await executar<{ numero_formatado: string }>("excluir_venda", { id: excluir!.id });
          setAviso(`Venda ${x.numero_formatado} excluída.`);
        }}
      />
    </>
  );
}

function Bloco({ rotulo, valor, detalhe, destaque, tom, explica }: { rotulo: string; valor: string; detalhe?: string; destaque?: boolean; tom?: "sucesso" | "perigo"; explica?: string }) {
  return (
    <Card className={cn("p-4", destaque && "border-amarelo bg-amarelo/10")}>
      <p className="text-xs font-medium tracking-wide text-texto-suave uppercase">{rotulo}</p>
      <p className={cn("mt-1 text-xl font-bold text-verde tabular-nums sm:text-2xl", tom === "sucesso" && "text-sucesso", tom === "perigo" && "text-perigo")}>{valor}</p>
      {detalhe && <p className="mt-0.5 text-xs text-texto-suave">{detalhe}</p>}
      {explica && <p className="mt-2 border-t border-linha pt-2 text-xs leading-snug text-texto-suave/90">{explica}</p>}
    </Card>
  );
}

function Forma({ icone, rotulo, valor, total, explica }: { icone: ReactNode; rotulo: string; valor: number; total: number; explica?: string }) {
  const parte = total > 0 ? (valor / total) * 100 : 0;
  return (
    <div className="min-w-0 rounded-xl border border-linha p-3">
      <p className="flex items-center gap-1.5 text-xs text-texto-suave">
        {icone} {rotulo}
      </p>
      <p className="mt-1 text-lg font-bold text-verde tabular-nums">{moeda(valor)}</p>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-offwhite" aria-hidden>
        <div className="h-full rounded-full bg-amarelo" style={{ width: `${Math.min(100, parte)}%` }} />
      </div>
      <p className="mt-0.5 text-xs text-texto-suave">{numero(parte, 1)}% do total</p>
      {explica && <p className="mt-1 text-xs leading-snug text-texto-suave/90">{explica}</p>}
    </div>
  );
}

function TabelaLinhas({ titulo, rotulo, qtd, linhas, chave, barra, busca }: { titulo: string; rotulo: string; qtd: string; linhas: Linha[]; chave?: (k: string) => string; barra?: boolean; busca?: boolean }) {
  const maior = Math.max(0, ...linhas.map((l) => l.total));
  if (linhas.length === 0) return <Vazio icone={Receipt} titulo="Nada no período" />;
  return (
    <Secao titulo={titulo} semPadding>
      <Tabela semBusca={!busca} pesquisa={`Pesquisar ${rotulo.toLowerCase()}`}>
        <thead>
          <tr>
            <th>{rotulo}</th>
            <th className="num">{qtd}</th>
            <th className="num">Vendido</th>
            <th className="num">Custo</th>
            <th className="num">Ganho</th>
            <th className="num">Margem</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => (
            <tr key={l.chave}>
              <td className="min-w-[10rem] whitespace-normal">
                {chave ? chave(l.chave) : l.chave}
                {barra && maior > 0 && (
                  <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-offwhite" aria-hidden>
                    <span className="block h-full rounded-full bg-amarelo" style={{ width: `${(l.total / maior) * 100}%` }} />
                  </span>
                )}
              </td>
              <td className="num">{numero(l.qtd)}</td>
              <td className="num font-semibold">{moeda(l.total)}</td>
              <td className="num">{moeda(l.custo)}</td>
              <td className={cn("num", l.lucro < 0 && "text-perigo")}>{moeda(l.lucro)}</td>
              <td className="num">{pct(l.total > 0 ? (l.lucro / l.total) * 100 : null)}</td>
            </tr>
          ))}
        </tbody>
      </Tabela>
    </Secao>
  );
}

function DetalheVenda({ venda, aoFechar }: { venda: VendaGestao; aoFechar: () => void }) {
  const { dados, erro } = useConsulta<Venda>("obter_venda", { id: venda.id });
  return (
    <Dialogo aberto titulo={`Venda ${venda.numero_formatado}`} aoFechar={aoFechar} rodape={<Button data-principal onClick={aoFechar}>Fechar</Button>}>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {!dados && !erro && <Carregando />}
      {dados && (
        <div className="grid gap-3 text-sm">
          <p className="text-texto-suave">
            {dataHoraBR(dados.created_at)}
            {venda.vendedor ? ` · ${venda.vendedor}` : ""}
            {dados.cliente ? ` · cliente: ${dados.cliente}` : ""}
          </p>
          {dados.status === "cancelada" && <Aviso tom="atencao">Cancelada: {dados.motivo_cancelamento}</Aviso>}
          <ul className="divide-y divide-linha rounded-xl border border-linha">
            {dados.itens.map((i) => (
              <li key={i.id} className="flex justify-between gap-3 px-3 py-2">
                <span className="min-w-0">
                  {i.produto_nome}
                  <span className="block text-xs text-texto-suave">
                    {numero(i.quantidade)} × {moeda(i.preco_unitario)}
                  </span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums">{moeda(i.subtotal)}</span>
              </li>
            ))}
          </ul>
          <dl className="grid gap-1">
            <div className="flex justify-between">
              <dt>Subtotal</dt>
              <dd className="tabular-nums">{moeda(dados.subtotal)}</dd>
            </div>
            {Number(venda.desconto) > 0 && (
              <div className="flex justify-between">
                <dt>Descontos</dt>
                <dd className="tabular-nums">− {moeda(venda.desconto)}</dd>
              </div>
            )}
            <div className="flex justify-between text-base font-bold text-verde">
              <dt>Total</dt>
              <dd className="tabular-nums">{moeda(dados.total)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Custo · ganho</dt>
              <dd className="tabular-nums">
                {moeda(venda.custo_total)} · {moeda(Number(venda.total) - Number(venda.custo_total))}
              </dd>
            </div>
            {Number(venda.taxa_entrega) > 0 && (
              <div className="flex justify-between text-marrom">
                <dt>Frete (fora do caixa)</dt>
                <dd className="tabular-nums">{moeda(venda.taxa_entrega)}</dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt>Pagamento</dt>
              <dd>{venda.pagamentos.map((p) => `${ROTULO_FORMA[p.forma]} ${moeda(p.valor)}`).join(" + ")}</dd>
            </div>
            {dados.valor_recebido !== null && (
              <div className="flex justify-between">
                <dt>Recebido · troco</dt>
                <dd className="tabular-nums">
                  {moeda(dados.valor_recebido)} · {moeda(dados.troco)}
                </dd>
              </div>
            )}
          </dl>
        </div>
      )}
    </Dialogo>
  );
}

type AbaRetirada = "pix" | "dinheiro" | "ambos";

function RetiradasDialogo({ saidas, periodo, aoFechar }: { saidas: SaidaCaixaLinha[]; periodo: string; aoFechar: () => void }) {
  const [aba, setAba] = useState<AbaRetirada>("ambos");
  const lista = saidas.filter((x) => aba === "ambos" || lerFormaSaida(x.descricao).forma === aba);
  const total = lista.filter((x) => !x.estornada).reduce((t, x) => t + Number(x.valor), 0);
  return (
    <Dialogo aberto titulo="Retiradas do caixa (PDV)" aoFechar={aoFechar} rodape={<Button data-principal onClick={aoFechar}>Fechar</Button>}>
      <div className="grid gap-3">
        <p className="text-sm text-texto-suave">Período: {periodo}</p>
        <Segmentado<AbaRetirada>
          rotulo="Mostrar"
          valor={aba}
          aoMudar={setAba}
          opcoes={[
            { valor: "pix", rotulo: "Retirada PIX" },
            { valor: "dinheiro", rotulo: "Retirada dinheiro" },
            { valor: "ambos", rotulo: "Ambos" },
          ]}
        />
        <p className="flex justify-between text-sm font-semibold text-verde">
          <span>Total {aba === "ambos" ? "das retiradas" : aba === "pix" ? "em PIX" : "em dinheiro"}</span>
          <span className="tabular-nums">{moeda(total)}</span>
        </p>
        {lista.length === 0 ? (
          <p className="text-sm text-texto-suave">Nenhuma retirada {aba === "ambos" ? "" : aba === "pix" ? "em PIX " : "em dinheiro "}no período.</p>
        ) : (
          <ul className="grid gap-1.5">
            {lista.map((x) => {
              const { forma, texto } = lerFormaSaida(x.descricao);
              return (
                <li key={x.id} className={cn("flex items-center gap-2 rounded-xl border border-linha px-3 py-2 text-sm", x.estornada && "opacity-60")}>
                  <span className="min-w-0 flex-1">
                    <span className={cn("font-medium text-verde", x.estornada && "line-through")}>{texto}</span>
                    <Badge className="ml-1.5 align-middle">{forma ? ROTULO_FORMA_SAIDA[forma] : "sem forma"}</Badge>
                    <span className="block text-xs text-texto-suave">
                      {dataHoraBR(x.created_at)}
                      {x.quem ? ` · ${x.quem}` : ""}
                      {x.saldo_antes !== null && x.saldo_antes !== undefined && x.saldo_depois !== null && x.saldo_depois !== undefined && ` · saldo ${moeda(Number(x.saldo_antes))} → ${moeda(Number(x.saldo_depois))}`}
                    </span>
                  </span>
                  {x.estornada ? <Badge>desfeita</Badge> : <span className="font-semibold text-perigo tabular-nums">− {moeda(Number(x.valor))}</span>}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialogo>
  );
}
