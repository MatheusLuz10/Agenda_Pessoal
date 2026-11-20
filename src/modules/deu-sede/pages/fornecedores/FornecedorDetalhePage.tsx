import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Copy, FileText, MessageCircle, MessageSquareText, Pencil, Phone, Plus, Power } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { Button, LinkBotao } from "@/modules/deu-sede/components/ui/button";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Confirmar, Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { CampoBusca, Segmentado } from "@/modules/deu-sede/components/ui/filtros";
import { Select } from "@/modules/deu-sede/components/ui/input";
import { linhaBate } from "@/modules/deu-sede/components/ui/buscaTabela";
import { Dados, Secao, Tabela } from "@/modules/deu-sede/components/ui/secao";
import { StatusPedido } from "@/modules/deu-sede/components/ui/status-badge";
import { VinculoDialog } from "@/modules/deu-sede/components/VinculoDialog";
import { rota } from "@/modules/deu-sede/config/modules";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { useCadastros } from "@/modules/deu-sede/data/hooks";
import type { FornecedorProduto, ItemEstoque, PedidoResumo } from "@/modules/deu-sede/data/tipos";
import { dataBR, descreverEmbalagem, formatarCnpj, formatarTelefone, moeda, moedaUnitaria } from "@/modules/deu-sede/domain/formatos";
import { numeroWhatsapp } from "@/modules/deu-sede/domain/whatsapp";
import { exportarPdf, type Relatorio } from "@/modules/deu-sede/exportar";

type Situacao = "todos" | "vende" | "parados" | "sem_preco";

interface Resumo {
  pedidos: PedidoResumo[];
  total_comprado: number;
  qtd_pedidos: number;
  ultima_compra: string | null;
}

export function FornecedorDetalhePage() {
  const { id = "" } = useParams();
  const { dados, erro, fornecedores, produtos, categorias, vinculosPorFornecedor } = useCadastros();
  const resumo = useConsulta<Resumo>("resumo_fornecedor", { id });
  // sem preço do fornecedor: mostra o custo do produto (última entrada ou o do cadastro)
  const estoque = useConsulta<ItemEstoque[]>("estoque");
  const [vinculoAberto, setVinculoAberto] = useState<FornecedorProduto | "novo" | null>(null);
  const [confirmarAtivo, setConfirmarAtivo] = useState(false);
  const [texto, setTexto] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [erroLista, setErroLista] = useState<string | null>(null);
  // "Produtos que vende": pesquisa e filtros
  const [busca, setBusca] = useState("");
  const [situacao, setSituacao] = useState<Situacao>("todos");
  const [categoria, setCategoria] = useState("");

  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (!dados) return <Carregando />;
  const f = fornecedores.get(id);
  if (!f) return <Aviso tom="erro">Fornecedor não encontrado.</Aviso>;

  const vinculos = (vinculosPorFornecedor.get(id) ?? [])
    .slice()
    .sort((a, b) => Number(b.ativo) - Number(a.ativo) || (produtos.get(a.produto_id)?.nome ?? "").localeCompare(produtos.get(b.produto_id)?.nome ?? ""));
  const wa = numeroWhatsapp(f.whatsapp);
  // categorias dos produtos deste fornecedor (para o filtro)
  const categoriasDele = [...new Set(vinculos.map((v) => produtos.get(v.produto_id)?.categoria_id ?? ""))]
    .filter(Boolean)
    .map((cid) => ({ id: cid, nome: categorias.get(cid)?.nome ?? "Sem categoria" }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const semPreco = (v: FornecedorProduto) => v.preco_atual === null || v.preco_atual === undefined;
  const custoProduto = (v: FornecedorProduto): number | null => {
    const e = (estoque.dados ?? []).find((x) => x.produto_id === v.produto_id);
    const p = produtos.get(v.produto_id);
    const un = e?.ultimo_custo_unitario ?? p?.custo_referencia ?? null;
    return un === null || un === undefined ? null : Number(un);
  };
  const filtrados = vinculos.filter((v) => {
    const p = produtos.get(v.produto_id);
    if (situacao === "vende" && !v.ativo) return false;
    if (situacao === "parados" && v.ativo) return false;
    if (situacao === "sem_preco" && !semPreco(v)) return false;
    if (categoria && p?.categoria_id !== categoria) return false;
    const cat = p?.categoria_id ? categorias.get(p.categoria_id)?.nome : "";
    return linhaBate([p?.nome, p?.codigo, p?.marca, cat, v.codigo_no_fornecedor, descreverEmbalagem(v.tipo_embalagem, v.unidades_por_embalagem)].join(" "), busca);
  });
  const filtrando = busca.trim() !== "" || situacao !== "todos" || categoria !== "";
  const qtdSituacao = {
    todos: vinculos.length,
    vende: vinculos.filter((v) => v.ativo).length,
    parados: vinculos.filter((v) => !v.ativo).length,
    sem_preco: vinculos.filter(semPreco).length,
  };
  // lista para texto/PDF: o que está na tela (pesquisa e filtros), só o que o fornecedor ainda vende
  const lista = filtrados
    .filter((v) => v.ativo)
    .map((v) => ({
      nome: produtos.get(v.produto_id)?.nome ?? "",
      embalagem: descreverEmbalagem(v.tipo_embalagem, v.unidades_por_embalagem),
      preco: v.preco_atual,
      unitario: v.preco_unitario,
      atualizado: v.preco_atualizado_em,
    }));

  function gerarTexto() {
    const out = [`*${f!.nome}* — produtos que vende`, `Lista de ${new Date().toLocaleDateString("pt-BR")}`, ""];
    for (const l of lista)
      out.push(
        l.preco === null || l.preco === undefined
          ? `• ${l.nome} (${l.embalagem}) — sem preço`
          : `• ${l.nome} (${l.embalagem}) — ${moeda(l.preco)} · ${moedaUnitaria(l.unitario)} por unidade`,
      );
    out.push("", `${lista.length} produto(s)`);
    setCopiado(false);
    setTexto(out.join("\n"));
  }

  async function gerarPdf() {
    setErroLista(null);
    const r: Relatorio = {
      titulo: `Produtos ${f!.nome}`,
      empresa: "Distribuidora DEU SEDE!",
      subtitulo: "Produtos que o fornecedor vende",
      periodo: `Preços de ${new Date().toLocaleDateString("pt-BR")}`,
      filtros: [`Fornecedor: ${f!.nome}`, ...(f!.vendedor ? [`Vendedor: ${f!.vendedor}`] : [])],
      resumo: [["Produtos", String(lista.length)]],
      tabelas: [
        {
          titulo: "Produtos que vende",
          colunas: [{ titulo: "Produto" }, { titulo: "Embalagem" }, { titulo: "Preço embalagem", formato: "moeda" }, { titulo: "Por unidade", formato: "moeda4" }, { titulo: "Atualizado", formato: "data" }],
          linhas: lista.map((l) => [l.nome, l.embalagem, l.preco, l.unitario, l.atualizado]),
        },
      ],
    };
    try {
      await exportarPdf(r);
    } catch (e) {
      setErroLista((e as Error).message);
    }
  }

  return (
    <>
      <PageHeader
        title={f.nome}
        description={f.vendedor ? `Vendedor: ${f.vendedor}` : undefined}
        actions={
          <LinkBotao to={rota("fornecedores", f.id, "editar")} variant="secundario">
            <Pencil className="size-4" /> Editar
          </LinkBotao>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Indicador rotulo="Total comprado" valor={resumo.dados ? moeda(resumo.dados.total_comprado) : "…"} />
        <Indicador rotulo="Pedidos realizados" valor={resumo.dados ? String(resumo.dados.qtd_pedidos) : "…"} />
        <Indicador rotulo="Última compra" valor={resumo.dados ? dataBR(resumo.dados.ultima_compra) : "…"} />
      </div>

      <div className="grid gap-5">
        <Secao
          titulo="Contato e condições"
          acoes={
            <>
              {wa && (
                <a
                  href={`https://wa.me/${wa}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-linha px-3 text-sm font-medium text-verde hover:bg-offwhite"
                >
                  <MessageCircle className="size-4" /> WhatsApp
                </a>
              )}
              {f.telefone && (
                <a
                  href={`tel:${f.telefone}`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-linha px-3 text-sm font-medium text-verde hover:bg-offwhite"
                >
                  <Phone className="size-4" /> Ligar
                </a>
              )}
              <Button variant="contorno" size="sm" onClick={() => setConfirmarAtivo(true)}>
                <Power className="size-4" /> {f.ativo ? "Desativar" : "Reativar"}
              </Button>
            </>
          }
        >
          <Dados
            itens={[
              ["Situação", f.ativo ? <Badge tone="verde">Ativo</Badge> : <Badge tone="perigo">Inativo</Badge>],
              ["WhatsApp", formatarTelefone(f.whatsapp)],
              ["Telefone", formatarTelefone(f.telefone)],
              ["CNPJ", formatarCnpj(f.cnpj)],
              ["E-mail", f.email],
              ["Endereço", f.endereco],
              ["Condições comerciais", f.condicoes_comerciais],
              ["Observações", f.observacoes],
            ]}
          />
        </Secao>

        <Secao
          titulo="Produtos que vende"
          descricao="Preço atual por embalagem e por unidade. Notas de entrada deste fornecedor atualizam esta lista."
          acoes={
            <>
              <Button variant="contorno" size="sm" onClick={gerarTexto} disabled={!lista.length}>
                <MessageSquareText className="size-4" /> Texto
              </Button>
              <Button variant="contorno" size="sm" onClick={() => void gerarPdf()} disabled={!lista.length}>
                <FileText className="size-4" /> PDF
              </Button>
              <Button size="sm" onClick={() => setVinculoAberto("novo")}>
                <Plus className="size-4" /> Adicionar produto
              </Button>
            </>
          }
          semPadding
        >
          {erroLista && <Aviso tom="erro" className="mx-5 mb-4">{erroLista}</Aviso>}
          {vinculos.length > 0 && (
            <div className="flex flex-col gap-2 px-4 pb-3 sm:px-5">
              <CampoBusca valor={busca} aoMudar={setBusca} placeholder="Pesquisar produto, código ou marca" />
              <div className="flex flex-wrap items-center gap-2">
                <Segmentado<Situacao>
                  rotulo="Mostrar"
                  opcoes={[
                    { valor: "todos", rotulo: `Todos (${qtdSituacao.todos})` },
                    { valor: "vende", rotulo: `Vende (${qtdSituacao.vende})` },
                    { valor: "parados", rotulo: `Não vende mais (${qtdSituacao.parados})` },
                    { valor: "sem_preco", rotulo: `Sem preço (${qtdSituacao.sem_preco})` },
                  ]}
                  valor={situacao}
                  aoMudar={setSituacao}
                />
                {categoriasDele.length > 1 && (
                  <Select aria-label="Categoria" value={categoria} onChange={(e) => setCategoria(e.target.value)} className="w-full sm:w-56">
                    <option value="">Todas as categorias</option>
                    {categoriasDele.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome}
                      </option>
                    ))}
                  </Select>
                )}
              </div>
              {filtrando && (
                <p className="flex flex-wrap items-center gap-x-3 text-xs text-texto-suave" role="status">
                  <span className="tabular-nums">
                    {filtrados.length} de {vinculos.length} {vinculos.length === 1 ? "produto" : "produtos"} · Texto e PDF saem com o que está na lista
                  </span>
                  <button
                    type="button"
                    className="font-medium text-marrom underline"
                    onClick={() => {
                      setBusca("");
                      setSituacao("todos");
                      setCategoria("");
                    }}
                  >
                    Limpar filtros
                  </button>
                </p>
              )}
            </div>
          )}
          {vinculos.length === 0 ? (
            <p className="px-5 pb-4 text-sm text-texto-suave">Nenhum produto ligado a este fornecedor ainda.</p>
          ) : filtrados.length === 0 ? (
            <p className="px-5 pb-4 text-sm text-texto-suave">Nenhum produto com essa pesquisa ou filtro.</p>
          ) : (
            <Tabela semBusca>
              <thead>
                <tr>
                  <th>Produto</th>
                  <th>Embalagem</th>
                  <th className="num">Preço embalagem</th>
                  <th className="num">Por unidade</th>
                  <th>Atualizado</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtrados.map((v) => (
                  <tr key={v.id} className={!v.ativo ? "text-texto-suave" : undefined}>
                    <td>
                      <Link to={rota("produtos", v.produto_id)} className="font-medium text-verde hover:underline">
                        {produtos.get(v.produto_id)?.nome}
                      </Link>
                      {!v.ativo && <span className="ml-2 text-xs">(não vende mais)</span>}
                    </td>
                    <td>{descreverEmbalagem(v.tipo_embalagem, v.unidades_por_embalagem)}</td>
                    {semPreco(v) && custoProduto(v) !== null ? (
                      <>
                        <td className="num" title="Sem preço deste fornecedor: custo do produto (última entrada ou o do cadastro). Toque em Atualizar para gravar o preço do fornecedor.">
                          <span className="text-texto-suave italic">{moeda(custoProduto(v)! * v.unidades_por_embalagem)}</span>
                          <span className="block text-[11px] text-marrom">custo do produto</span>
                        </td>
                        <td className="num text-texto-suave italic">{moedaUnitaria(custoProduto(v))}</td>
                      </>
                    ) : (
                      <>
                        <td className="num">{moeda(v.preco_atual)}</td>
                        <td className="num">{moedaUnitaria(v.preco_unitario)}</td>
                      </>
                    )}
                    <td className="text-xs text-texto-suave">{v.preco_atualizado_em ? dataBR(v.preco_atualizado_em) : "—"}</td>
                    <td>
                      <Button size="sm" variant="fantasma" onClick={() => setVinculoAberto(v)}>
                        Atualizar
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Tabela>
          )}
        </Secao>

        <div className="grid gap-5">
          <Secao titulo="Pedidos realizados" semPadding>
            {resumo.erro && <Aviso tom="erro" className="mx-5 mb-4">{resumo.erro}</Aviso>}
            {(resumo.dados?.pedidos ?? []).length === 0 ? (
              <p className="px-5 pb-4 text-sm text-texto-suave">Nenhum pedido para este fornecedor.</p>
            ) : (
              <ul className="divide-y divide-linha">
                {resumo.dados!.pedidos.map((p) => (
                  <li key={p.id}>
                    <Link to={rota("pedidos", p.id)} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-offwhite/60">
                      <span>
                        <span className="font-medium text-verde">{p.numero_formatado}</span>{" "}
                        <span className="text-sm text-texto-suave">· {dataBR(p.data_pedido)} · {moeda(p.valor_total)}</span>
                      </span>
                      <StatusPedido status={p.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Secao>
        </div>
      </div>

      {texto !== null && (
        <Dialogo aberto titulo={`Produtos de ${f.nome}`} aoFechar={() => setTexto(null)}>
          <pre className="max-h-[55vh] overflow-auto rounded-xl bg-offwhite p-3 text-xs whitespace-pre-wrap text-texto">{texto}</pre>
          <div className="mt-3 flex justify-end">
            <Button
              variant="contorno"
              onClick={() =>
                void navigator.clipboard
                  ?.writeText(texto)
                  .then(() => setCopiado(true))
                  .catch(() => undefined)
              }
            >
              <Copy className="size-4" /> {copiado ? "Copiado!" : "Copiar"}
            </Button>
          </div>
        </Dialogo>
      )}
      <VinculoDialog
        aberto={vinculoAberto !== null}
        aoFechar={() => setVinculoAberto(null)}
        fornecedorId={f.id}
        vinculo={vinculoAberto === "novo" ? null : vinculoAberto}
      />
      <Confirmar
        aberto={confirmarAtivo}
        titulo={f.ativo ? "Desativar fornecedor?" : "Reativar fornecedor?"}
        mensagem={
          f.ativo
            ? "O fornecedor não aparece mais para novos pedidos. Todo o histórico continua guardado."
            : "O fornecedor volta a aparecer para novos pedidos."
        }
        textoConfirmar={f.ativo ? "Desativar" : "Reativar"}
        aoFechar={() => setConfirmarAtivo(false)}
        aoConfirmar={async () => {
          await executar("definir_ativo", { tabela: "fornecedores", id: f.id, ativo: !f.ativo });
        }}
      />
    </>
  );
}

function Indicador({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="rounded-xl border border-linha bg-superficie px-4 py-3">
      <p className="text-xs font-medium tracking-wide text-texto-suave uppercase">{rotulo}</p>
      <p className="mt-1 text-lg font-bold text-verde tabular-nums">{valor}</p>
    </div>
  );
}
