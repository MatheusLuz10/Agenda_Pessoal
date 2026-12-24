import { useCallback, useEffect, useState } from "react";
import { Download, FileSpreadsheet, RefreshCw, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { Aviso, Carregando, Vazio } from "@/modules/deu-sede/components/ui/aviso";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { Segmentado } from "@/modules/deu-sede/components/ui/filtros";
import { Secao, Tabela } from "@/modules/deu-sede/components/ui/secao";
import { fazerCopiaSeguranca, usuarioDaCopia } from "@/modules/deu-sede/data/cliente";
import { abrirCopia, aoMudarCopias, listarCopias } from "@/modules/deu-sede/data/copiaSeguranca";
import { DIAS_GUARDADOS, maisNovas, type DadosCopia, type Linha, type ResumoCopia } from "@/modules/deu-sede/domain/copiaSeguranca";
import { dataBR, dataHoraBR, moeda, numero } from "@/modules/deu-sede/domain/formatos";

// Cópia de segurança (0109): fica no aparelho e abre sem internet.

const quando = (c: ResumoCopia) => dataHoraBR(new Date(c.em).toISOString());

export function CopiaSegurancaPage() {
  const [copias, setCopias] = useState<ResumoCopia[] | null>(null);
  const [aberta, setAberta] = useState<{ dia: string; dados: DadosCopia } | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const usuario = usuarioDaCopia();

  const recarregar = useCallback(() => {
    listarCopias(usuario).then(setCopias, () => {
      setCopias([]);
      setErro("Este navegador não deixa guardar a cópia (janela anônima?).");
    });
  }, [usuario]);
  useEffect(() => {
    recarregar();
    return aoMudarCopias(recarregar);
  }, [recarregar]);

  async function fazer(nome: string, acao: () => Promise<string | void>) {
    setErro(null);
    setAviso(null);
    setOcupado(nome);
    try {
      const r = await acao();
      if (r) setAviso(r);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado(null);
    }
  }

  async function ler(dia: string): Promise<DadosCopia> {
    const d = await abrirCopia(usuario, dia);
    if (!d) throw new Error("Não achei esta cópia no aparelho.");
    return d;
  }

  const ultima = copias?.[0];
  return (
    <>
      <PageHeader title="Cópia de segurança" description="Fica guardada neste aparelho e abre sem internet." />
      <div className="grid gap-4">
        <Card className="grid gap-4 p-4 sm:p-6">
          <div className="flex items-start gap-3">
            <ShieldCheck className="size-9 shrink-0 text-verde" />
            <div className="min-w-0">
              {copias === null ? (
                <Carregando />
              ) : ultima ? (
                <>
                  <p className="text-lg font-semibold text-verde">Última cópia: {quando(ultima)}</p>
                  <p className="text-sm text-texto-suave tabular-nums">
                    {numero(ultima.vendas, 0)} vendas · {numero(ultima.produtos, 0)} produtos · {numero(ultima.linhas, 0)} registros no total
                  </p>
                </>
              ) : (
                <p className="text-lg font-semibold text-verde">Ainda não há cópia neste aparelho</p>
              )}
              <p className="mt-1 text-sm text-texto-suave">
                O app faz sozinho quando está aberto com internet, e guarda os últimos {DIAS_GUARDADOS} dias. Cada aparelho tem a sua. Se você tocar em Sair, a cópia deste aparelho é apagada.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              className="min-h-11"
              disabled={!!ocupado}
              onClick={() =>
                void fazer("copiar", async () => {
                  const r = await fazerCopiaSeguranca();
                  return `Cópia guardada: ${numero(r.vendas, 0)} vendas e ${numero(r.produtos, 0)} produtos.`;
                })
              }
            >
              <RefreshCw className="size-4" /> {ocupado === "copiar" ? "Copiando..." : "Fazer cópia agora"}
            </Button>
          </div>
          {erro && <Aviso tom="erro">{erro}</Aviso>}
          {aviso && <Aviso tom="sucesso">{aviso}</Aviso>}
        </Card>

        {!!copias?.length && (
          <Secao titulo="Cópias neste aparelho" descricao="Baixe o arquivo de vez em quando e guarde fora daqui também (Google Drive, computador).">
            <ul className="grid gap-2">
              {copias.map((c) => (
                <li key={c.dia} className="flex flex-wrap items-center gap-2 rounded-xl border border-linha px-3 py-2.5">
                  <span className="min-w-0 flex-1 basis-44">
                    <span className="block font-semibold text-verde">{quando(c)}</span>
                    <span className="block text-xs text-texto-suave tabular-nums">{numero(c.vendas, 0)} vendas</span>
                  </span>
                  <Button variant="contorno" className="min-h-11" disabled={!!ocupado} onClick={() => void fazer("abrir", async () => setAberta(aberta?.dia === c.dia ? null : { dia: c.dia, dados: await ler(c.dia) }))}>
                    {aberta?.dia === c.dia ? "Fechar" : "Abrir"}
                  </Button>
                  <Button variant="contorno" className="min-h-11" disabled={!!ocupado} onClick={() => void fazer("excel", async () => baixarExcel(await ler(c.dia), c.dia))}>
                    <FileSpreadsheet className="size-4" /> Excel
                  </Button>
                  <Button variant="contorno" className="min-h-11" disabled={!!ocupado} onClick={() => void fazer("arquivo", async () => baixar(new Blob([JSON.stringify(await ler(c.dia))], { type: "application/json" }), `Copia Deu Sede ${c.dia}.json`))}>
                    <Download className="size-4" /> Arquivo completo
                  </Button>
                </li>
              ))}
            </ul>
          </Secao>
        )}
        {copias?.length === 0 && (
          <Vazio icone={ShieldCheck} titulo="Nenhuma cópia guardada">
            Toque em "Fazer cópia agora" com internet.
          </Vazio>
        )}
        {aberta && <Conteudo key={aberta.dia} dados={aberta.dados} />}
      </div>
    </>
  );
}

type Parte = "estoque" | "vendas" | "caixa" | "notas";
const LIMITE = 300;

function Conteudo({ dados }: { dados: DadosCopia }) {
  const [parte, setParte] = useState<Parte>("estoque");
  const t = (v: unknown) => String(v ?? "");
  const n = (v: unknown) => Number(v) || 0;
  const vistas: Record<Parte, { colunas: [string, boolean][]; linhas: Linha[]; celulas: (l: Linha) => string[] }> = {
    estoque: {
      colunas: [["Produto", false], ["Saldo", true], ["Custo", true]],
      linhas: dados.estoque.filter((e) => e.ativo !== false),
      celulas: (l) => [t(l.produto_nome), numero(n(l.saldo_unidades)), l.ultimo_custo_unitario == null ? "—" : moeda(n(l.ultimo_custo_unitario))],
    },
    vendas: {
      colunas: [["Venda", false], ["Quando", false], ["Pagamento", false], ["Total", true]],
      linhas: maisNovas(dados.tabelas.vendas, "created_at", LIMITE),
      celulas: (l) => [`${t(l.numero)}${l.status === "concluida" ? "" : " (cancelada)"}`, dataHoraBR(t(l.created_at)), t(l.forma_pagamento), moeda(n(l.total))],
    },
    caixa: {
      colunas: [["Quando", false], ["O quê", false], ["Valor", true]],
      linhas: maisNovas(dados.tabelas.caixa_movimentos, "created_at", LIMITE),
      celulas: (l) => [dataHoraBR(t(l.created_at)), t(l.descricao), moeda(n(l.valor))],
    },
    notas: {
      colunas: [["Entrada", false], ["Data", false], ["Fornecedor", false], ["Total", true]],
      linhas: maisNovas(dados.tabelas.notas_entrada, "created_at", LIMITE),
      celulas: (l) => [
        `ENT-${t(l.numero)}`,
        dataBR(t(l.data_entrada)),
        t(l.fornecedor_nome) || "—",
        moeda((dados.tabelas.notas_entrada_itens ?? []).filter((i) => i.nota_id === l.id).reduce((s, i) => s + n(i.subtotal), 0)),
      ],
    },
  };
  const v = vistas[parte];
  return (
    <Secao titulo={`Cópia de ${dataHoraBR(dados.feita_em)}`} descricao={`Saldo do caixa na hora: ${moeda(n(dados.saldo_caixa))}`} acoes={<Badge>só leitura</Badge>}>
      <Segmentado<Parte>
        rotulo="O que ver na cópia"
        opcoes={[
          { valor: "estoque", rotulo: "Estoque" },
          { valor: "vendas", rotulo: "Vendas" },
          { valor: "caixa", rotulo: "Caixa" },
          { valor: "notas", rotulo: "Notas" },
        ]}
        valor={parte}
        aoMudar={setParte}
      />
      <div className="mt-3">
        <Tabela key={parte} recuo={false}>
          <thead>
            <tr>
              {v.colunas.map(([c, num]) => (
                <th key={c} className={num ? "num" : undefined}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {v.linhas.map((l, i) => (
              <tr key={i}>
                {v.celulas(l).map((c, j) => (
                  <td key={j} className={v.colunas[j][1] ? "num" : "max-w-sm whitespace-normal"}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </Tabela>
        {v.linhas.length === LIMITE && <p className="mt-2 text-xs text-texto-suave">Mostrando os {LIMITE} mais novos. O Excel tem todos.</p>}
      </div>
    </Secao>
  );
}

function baixar(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Uma aba por tabela, com todas as colunas. */
async function baixarExcel(d: DadosCopia, dia: string) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  for (const [nome, linhas] of [["estoque_atual", d.estoque] as [string, Linha[]], ...Object.entries(d.tabelas)]) {
    if (!linhas.length) continue;
    const colunas = [...new Set(linhas.flatMap((l) => Object.keys(l)))];
    const ws = wb.addWorksheet(nome.slice(0, 31), { views: [{ state: "frozen", ySplit: 1 }] });
    ws.addRow(colunas).font = { bold: true };
    for (const l of linhas) ws.addRow(colunas.map((c) => (l[c] !== null && typeof l[c] === "object" ? JSON.stringify(l[c]).slice(0, 32000) : (l[c] ?? null))));
    ws.columns.forEach((c) => (c.width = 20));
  }
  const dados = await wb.xlsx.writeBuffer();
  baixar(new Blob([dados], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `Copia Deu Sede ${dia}.xlsx`);
}
