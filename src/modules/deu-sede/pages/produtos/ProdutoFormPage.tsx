import { useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { Button, LinkBotao } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Campo, Input, Interruptor, Select, Textarea } from "@/modules/deu-sede/components/ui/input";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { rota } from "@/modules/deu-sede/config/modules";
import { executar } from "@/modules/deu-sede/data/cliente";
import { useCadastros, useEnvio } from "@/modules/deu-sede/data/hooks";
import type { Categoria, Embalagem, Fornecedor, FornecedorProduto, Produto, UnidadeMedida } from "@/modules/deu-sede/data/tipos";
import { arredondar, descreverEmbalagem, EMBALAGENS, lerDecimal, moeda, moedaUnitaria, paraCampo, UNIDADES_MEDIDA } from "@/modules/deu-sede/domain/formatos";

export function ProdutoFormPage() {
  const { id } = useParams();
  const { dados, erro, produtos, vinculosPorProduto } = useCadastros();
  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (!dados) return <Carregando />;
  const produto = id ? produtos.get(id) : undefined;
  if (id && !produto) return <Aviso tom="erro">Produto não encontrado.</Aviso>;
  // menor preço atual entre os fornecedores, por unidade (referência para o preço de venda)
  const custos = (id ? (vinculosPorProduto.get(id) ?? []) : [])
    .filter((v) => v.ativo && v.preco_unitario !== null)
    .map((v) => Number(v.preco_unitario));
  const custoUnitario = custos.length ? Math.min(...custos) : null;
  return (
    <Formulario
      key={id ?? "novo"}
      produto={produto ?? null}
      categorias={dados.categorias}
      fornecedores={dados.fornecedores.filter((f) => f.ativo)}
      vinculos={id ? (vinculosPorProduto.get(id) ?? []) : []}
      custoUnitario={custoUnitario}
    />
  );
}

const CRIAR_FORNECEDOR = "__criar_fornecedor__";

function Formulario({
  produto,
  categorias,
  fornecedores,
  vinculos,
  custoUnitario,
}: {
  produto: Produto | null;
  categorias: Categoria[];
  fornecedores: Fornecedor[];
  /** preços deste produto em cada fornecedor (produto já cadastrado) */
  vinculos: FornecedorProduto[];
  custoUnitario: number | null;
}) {
  const navigate = useNavigate();
  const [nome, setNome] = useState(produto?.nome ?? "");
  const [categoriaId, setCategoriaId] = useState(produto?.categoria_id ?? "");
  const [marca, setMarca] = useState(produto?.marca ?? "");
  const [codigo, setCodigo] = useState(produto?.codigo ?? "");
  const [tipo, setTipo] = useState<Embalagem>(produto?.tipo_embalagem ?? "caixa");
  const [unidades, setUnidades] = useState(String(produto?.unidades_por_embalagem ?? 12));
  const [volume, setVolume] = useState(paraCampo(produto?.volume_por_unidade));
  const [unidadeMedida, setUnidadeMedida] = useState<UnidadeMedida | "">(produto?.unidade_medida ?? "ml");
  const [observacoes, setObservacoes] = useState(produto?.observacoes ?? "");
  const [ativo, setAtivo] = useState(produto?.ativo ?? true);
  // consumo interno (0046): fica no estoque, mas não é vendido (sem preço de venda)
  const [consumoInterno, setConsumoInterno] = useState(produto?.consumo_interno ?? false);
  const [vendaUnidade, setVendaUnidade] = useState(paraCampo(produto?.preco_venda, 2));
  const [vendaEmbalagem, setVendaEmbalagem] = useState(paraCampo(produto?.preco_venda_embalagem, 2));
  // fornecedor do preço de custo: o preço de custo vira o preço dele (é o que
  // aparece como preço de compra e no Montar pedido). Produto já cadastrado:
  // vem o fornecedor com o preço mais recente.
  const [fornecedorId, setFornecedorId] = useState(() => {
    const ativos = vinculos.filter((v) => v.ativo && fornecedores.some((f) => f.id === v.fornecedor_id));
    ativos.sort((a, b) => (b.preco_atualizado_em ?? "").localeCompare(a.preco_atualizado_em ?? ""));
    return ativos[0]?.fornecedor_id ?? "";
  });
  const [fornecedorInicial] = useState(fornecedorId);
  // trocou o fornecedor: tirar o(s) anterior(es) deste produto (o histórico de preços fica)
  const [tirarAnteriores, setTirarAnteriores] = useState(false);
  const [fornecedorCriado, setFornecedorCriado] = useState<Fornecedor | null>(null);
  const [novoFornecedorNome, setNovoFornecedorNome] = useState("");
  const [criarFornecedorAberto, setCriarFornecedorAberto] = useState(false);
  // preço de custo (por embalagem); no banco fica por unidade (custo_referencia)
  const [custo, setCusto] = useState(() =>
    produto?.custo_referencia != null ? paraCampo(arredondar(Number(produto.custo_referencia) * produto.unidades_por_embalagem, 2), 2) : "",
  );
  // custo por unidade usado na margem: o digitado; sem ele, o do fornecedor
  const custoUnDe = (texto: string, unidadesTexto: string) => {
    const c = lerDecimal(texto);
    const u = Number(unidadesTexto);
    return c !== null && !Number.isNaN(c) && c >= 0 && Number.isInteger(u) && u > 0 ? c / u : null;
  };
  const custoBase = custoUnDe(custo, unidades) ?? custoUnitario;
  // margem sobre o custo: digitar a margem calcula o preço e vice-versa
  const margemDe = (venda: number | null, base: number | null) =>
    // inteiro: o preço vai a centavos, então 25% pode voltar como 25,07%
    venda === null || Number.isNaN(venda) || base === null || base <= 0 ? "" : paraCampo(Math.round((venda / base - 1) * 100));
  const [margem, setMargem] = useState(() =>
    margemDe(
      produto?.preco_venda ?? null,
      produto?.custo_referencia != null ? Number(produto.custo_referencia) : custoUnitario,
    ),
  );

  function mudarMargem(texto: string) {
    setMargem(texto);
    const m = lerDecimal(texto);
    if (m !== null && !Number.isNaN(m) && custoBase !== null) setVendaUnidade(paraCampo(arredondar(custoBase * (1 + m / 100)), 2));
  }

  function mudarVendaUnidade(texto: string) {
    setVendaUnidade(texto);
    setMargem(margemDe(lerDecimal(texto), custoBase));
  }

  // mudar o custo mantém o preço de venda e recalcula a margem
  function mudarCusto(texto: string) {
    setCusto(texto);
    setMargem(margemDe(lerDecimal(vendaUnidade), custoUnDe(texto, unidades) ?? custoUnitario));
  }
  const [novaCategoria, setNovaCategoria] = useState<string | null>(null);
  // produto novo: quanto já tem (entra no estoque junto com o cadastro)
  const [estoqueInicial, setEstoqueInicial] = useState("");
  const [estoqueEm, setEstoqueEm] = useState<"embalagem" | "unidade">("unidade");
  const { enviando, erro, setErro, enviar } = useEnvio();
  const envioCategoria = useEnvio();
  const envioFornecedor = useEnvio();

  // preço deste fornecedor para o produto: o da mesma embalagem; se ele só
  // tem um, esse (a embalagem acompanha o cadastro)
  function vinculoDoFornecedor(fornId: string, tipoEmb: Embalagem, unid: number): FornecedorProduto | null {
    if (!fornId) return null;
    const doFornecedor = vinculos.filter((v) => v.fornecedor_id === fornId);
    return doFornecedor.find((v) => v.tipo_embalagem === tipoEmb && v.unidades_por_embalagem === unid) ?? (doFornecedor.length === 1 ? doFornecedor[0] : null);
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    const unidadesNum = Number(unidades);
    const volumeNum = lerDecimal(volume);
    if (!nome.trim()) return setErro("Informe o nome do produto.");
    if (!categoriaId) return setErro("Escolha a categoria.");
    if (!Number.isInteger(unidadesNum) || unidadesNum <= 0) return setErro("Unidades por embalagem deve ser um número inteiro maior que zero.");
    if (volumeNum !== null && (Number.isNaN(volumeNum) || volumeNum <= 0)) return setErro("Volume ou peso inválido.");
    const vendaUnNum = lerDecimal(vendaUnidade);
    const vendaEmbNum = lerDecimal(vendaEmbalagem);
    if (vendaUnNum !== null && (Number.isNaN(vendaUnNum) || vendaUnNum < 0)) return setErro("Preço de venda por unidade inválido.");
    if (vendaEmbNum !== null && (Number.isNaN(vendaEmbNum) || vendaEmbNum < 0)) return setErro("Preço de venda da embalagem inválido.");
    const custoNum = lerDecimal(custo);
    if (custoNum !== null && (Number.isNaN(custoNum) || custoNum < 0)) return setErro("Preço de custo inválido.");
    const inicialNum = produto ? null : lerDecimal(estoqueInicial);
    if (inicialNum !== null && (Number.isNaN(inicialNum) || inicialNum < 0)) return setErro("Quantidade em estoque inválida.");
    const salvo = await enviar(async () => {
      const p = await executar<Produto>("salvar_produto", {
        id: produto?.id,
        nome,
        categoria_id: categoriaId,
        marca,
        codigo,
        tipo_embalagem: tipo,
        unidades_por_embalagem: unidadesNum,
        volume_por_unidade: volumeNum,
        unidade_medida: volumeNum === null ? null : unidadeMedida || null,
        observacoes,
        ativo,
        // o banco grava o que vier: mandar sempre para não apagar
        estoque_minimo: produto?.estoque_minimo ?? null,
        consumo_interno: consumoInterno,
        preco_venda: consumoInterno || vendaUnNum === null ? null : arredondar(vendaUnNum),
        preco_venda_embalagem: consumoInterno || vendaEmbNum === null || unidadesNum <= 1 ? null : arredondar(vendaEmbNum),
        custo_referencia: custoNum === null ? null : arredondar(custoNum / unidadesNum, 4),
      });
      // o preço de custo vira o preço do fornecedor escolhido (novo ou já ligado)
      const alvo = vinculoDoFornecedor(fornecedorId, tipo, unidadesNum);
      const precoEmb = custoNum === null ? null : arredondar(custoNum);
      if (alvo) {
        if (precoEmb !== null && (Number(alvo.preco_atual) !== precoEmb || alvo.preco_atual === null || !alvo.ativo || alvo.tipo_embalagem !== tipo || alvo.unidades_por_embalagem !== unidadesNum)) {
          await executar("salvar_fornecedor_produto", {
            id: alvo.id,
            // a função grava o código que vier: mandar o atual para não apagar
            codigo_no_fornecedor: alvo.codigo_no_fornecedor,
            tipo_embalagem: tipo,
            unidades_por_embalagem: unidadesNum,
            preco_atual: precoEmb,
            ativo: true,
          });
        }
      } else if (fornecedorId) {
        await executar("salvar_fornecedor_produto", {
          fornecedor_id: fornecedorId,
          produto_id: p.id,
          tipo_embalagem: tipo,
          unidades_por_embalagem: unidadesNum,
          preco_atual: precoEmb,
          ativo: true,
        });
      }
      if (tirarAnteriores && fornecedorId) {
        for (const v of anteriores) {
          await executar("salvar_fornecedor_produto", {
            id: v.id,
            // a função grava o que vier: mandar código e preço atuais para não apagar
            codigo_no_fornecedor: v.codigo_no_fornecedor,
            preco_atual: v.preco_atual,
            ativo: false,
          });
        }
      }
      // integra ao estoque: o que já tem entra como "estoque inicial"
      if (inicialNum && inicialNum > 0) {
        const emEmbalagem = estoqueEm === "embalagem" && unidadesNum > 1;
        await executar("registrar_movimento_estoque", {
          produto_id: p.id,
          tipo: "entrada",
          quantidade: inicialNum,
          unidade: emEmbalagem ? "embalagem" : "unidade",
          custo: custoNum === null ? undefined : emEmbalagem ? arredondar(custoNum) : arredondar(custoNum / unidadesNum, 4),
          motivo: "Estoque inicial (cadastro do produto)",
        });
      }
      return p;
    });
    if (salvo) navigate(rota("produtos", salvo.id), { replace: true });
  }

  async function criarCategoria() {
    const nomeCat = (novaCategoria ?? "").trim();
    if (!nomeCat) return envioCategoria.setErro("Informe o nome da categoria.");
    const criada = await envioCategoria.enviar(() => executar<Categoria>("salvar_categoria", { nome: nomeCat }));
    if (criada) {
      setCategoriaId(criada.id);
      setNovaCategoria(null);
    }
  }

  async function criarFornecedor() {
    const nomeFornecedor = novoFornecedorNome.trim();
    if (!nomeFornecedor) return envioFornecedor.setErro("Informe o nome do fornecedor.");
    const criado = await envioFornecedor.enviar(() => executar<Fornecedor>("salvar_fornecedor", { nome: nomeFornecedor }));
    if (criado) {
      setFornecedorCriado(criado);
      setFornecedorId(criado.id);
      setTirarAnteriores(!!produto);
      setCriarFornecedorAberto(false);
      setNovoFornecedorNome("");
    }
  }

  const unidadesNum = Number(unidades);
  const variasUnidades = Number.isInteger(unidadesNum) && unidadesNum > 1;
  const vendaUnLida = lerDecimal(vendaUnidade);
  const vendaUnValida = vendaUnLida !== null && !Number.isNaN(vendaUnLida) && vendaUnLida > 0 ? vendaUnLida : null;
  const sugestaoEmbalagem = vendaUnValida !== null && variasUnidades ? arredondar(vendaUnValida * unidadesNum) : null;
  const rotuloEmb = descreverEmbalagem(tipo, Number.isInteger(unidadesNum) && unidadesNum > 0 ? unidadesNum : 1).toLowerCase();
  const custoDigitadoUn = custoUnDe(custo, unidades);
  const ajudaCusto =
    custoDigitadoUn !== null && variasUnidades
      ? `Por unidade: ${moedaUnitaria(custoDigitadoUn)}.`
      : custoUnitario !== null
        ? `Custo do fornecedor: ${moedaUnitaria(custoUnitario)} por unidade.`
        : "Quanto você paga. Opcional.";
  const ajudaVendaUnidade = "Preço que aparece no PDV.";
  // fornecedor: mostra o preço dele e o que muda ao salvar
  const nomeFornecedor = (fid: string) => fornecedores.find((f) => f.id === fid)?.nome ?? (fornecedorCriado?.id === fid ? fornecedorCriado.nome : "fornecedor inativo");
  const custoLido = lerDecimal(custo);
  const custoEmb = custoLido !== null && !Number.isNaN(custoLido) && custoLido >= 0 ? arredondar(custoLido) : null;
  const alvoAtual = vinculoDoFornecedor(fornecedorId, tipo, unidadesNum);
  const ajudaFornecedor = !fornecedorId
    ? produto
      ? "Escolha quem vende este produto: o preço de custo vira o preço dele (preço de compra e Montar pedido)."
      : "Quem vende este produto. O preço de custo abaixo vira o preço dele."
    : alvoAtual?.preco_atual != null
      ? custoEmb !== null && custoEmb !== Number(alvoAtual.preco_atual)
        ? `Preço dele hoje: ${moeda(alvoAtual.preco_atual)} (${descreverEmbalagem(alvoAtual.tipo_embalagem, alvoAtual.unidades_por_embalagem).toLowerCase()}). Ao salvar, passa a ser ${moeda(custoEmb)}.`
        : `Preço dele: ${moeda(alvoAtual.preco_atual)} (${descreverEmbalagem(alvoAtual.tipo_embalagem, alvoAtual.unidades_por_embalagem).toLowerCase()}).`
      : custoEmb !== null
        ? `Ao salvar, o preço dele fica ${moeda(custoEmb)}.`
        : "Informe o preço de custo abaixo para guardar o preço dele.";
  // outros fornecedores ligados a este produto (para a troca de fornecedor)
  const anteriores = vinculos.filter((v) => v.ativo && v.fornecedor_id !== fornecedorId);

  const voltar = produto ? rota("produtos", produto.id) : rota("produtos");
  const categoriasVisiveis = categorias.filter((c) => c.ativo || c.id === categoriaId);

  return (
    <>
      <PageHeader title={produto ? "Editar produto" : "Novo produto"} description={produto?.nome} />
      <Card className="max-w-3xl">
        <form onSubmit={salvar} className="flex flex-col gap-4 p-4 sm:p-5" noValidate>
          <Campo rotulo="Nome do produto" obrigatorio ajuda="Ex.: Cerveja Brahma Chopp Lata 269 ml">
            {(id) => <Input id={id} value={nome} onChange={(e) => setNome(e.target.value)} autoFocus={!produto} />}
          </Campo>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Categoria" obrigatorio>
              {(id) => (
                <div className="flex gap-2">
                  <Select id={id} value={categoriaId} onChange={(e) => setCategoriaId(e.target.value)}>
                    <option value="">Escolha…</option>
                    {categoriasVisiveis.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome}
                      </option>
                    ))}
                  </Select>
                  <Button variant="contorno" size="icone" aria-label="Nova categoria" title="Nova categoria" onClick={() => setNovaCategoria("")}>
                    <Plus className="size-4" />
                  </Button>
                </div>
              )}
            </Campo>
            <Campo rotulo="Marca">{(id) => <Input id={id} value={marca} onChange={(e) => setMarca(e.target.value)} />}</Campo>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Código do produto" ajuda="Deixe em branco e o sistema dá o próximo número (0001, 0002…). Pode usar o código de barras.">
              {(id) => <Input id={id} data-sem-correcao value={codigo} placeholder="Automático" onChange={(e) => setCodigo(e.target.value)} />}
            </Campo>
            <div className="grid grid-cols-[1fr_6rem] gap-2">
              <Campo rotulo="Volume ou peso por unidade">
                {(id) => <Input id={id} inputMode="decimal" placeholder="Ex.: 269" value={volume} onChange={(e) => setVolume(e.target.value)} />}
              </Campo>
              <Campo rotulo="Medida">
                {(id) => (
                  <Select id={id} value={unidadeMedida} onChange={(e) => setUnidadeMedida(e.target.value as UnidadeMedida)}>
                    {UNIDADES_MEDIDA.map((u) => (
                      <option key={u.valor} value={u.valor}>
                        {u.rotulo}
                      </option>
                    ))}
                  </Select>
                )}
              </Campo>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Tipo de embalagem (padrão)" obrigatorio>
              {(id) => (
                <Select id={id} value={tipo} onChange={(e) => setTipo(e.target.value as Embalagem)}>
                  {EMBALAGENS.map((e) => (
                    <option key={e.valor} value={e.valor}>
                      {e.rotulo}
                    </option>
                  ))}
                </Select>
              )}
            </Campo>
            <Campo rotulo="Unidades por embalagem" obrigatorio ajuda="Cada fornecedor pode ter outra embalagem (ex.: fardo c/ 15).">
              {(id) => <Input id={id} inputMode="numeric" value={unidades} onChange={(e) => setUnidades(e.target.value)} />}
            </Campo>
          </div>
          <fieldset className="flex flex-col gap-3 rounded-lg border border-linha p-3 sm:p-4">
              <legend className="px-1 text-sm font-semibold">{produto ? "Fornecedor do preço de custo" : "Fornecedor (opcional)"}</legend>
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo rotulo="Fornecedor" ajuda={ajudaFornecedor}>
                  {(id) => (
                    <Select id={id} value={fornecedorId} onChange={(e) => {
                      if (e.target.value === CRIAR_FORNECEDOR) {
                        setNovoFornecedorNome("");
                        envioFornecedor.setErro(null);
                        setCriarFornecedorAberto(true);
                      } else {
                        setFornecedorId(e.target.value);
                        setTirarAnteriores(!!produto && e.target.value !== "" && e.target.value !== fornecedorInicial);
                      }
                    }}>
                      <option value="">{produto ? "Nenhum (o custo fica só no cadastro)" : "Nenhum"}</option>
                      {[...fornecedores, ...(fornecedorCriado && !fornecedores.some((f) => f.id === fornecedorCriado.id) ? [fornecedorCriado] : [])].map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.nome}
                        </option>
                      ))}
                      <option value={CRIAR_FORNECEDOR}>+ Criar fornecedor</option>
                    </Select>
                  )}
                </Campo>
              </div>
              {produto && fornecedorId && fornecedorId !== fornecedorInicial && anteriores.length > 0 && (
                <label className="flex items-start gap-2 text-sm text-texto">
                  <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-verde" checked={tirarAnteriores} onChange={(e) => setTirarAnteriores(e.target.checked)} />
                  <span>
                    Trocar de fornecedor: tirar {anteriores.map((v) => nomeFornecedor(v.fornecedor_id)).join(", ")} deste produto.
                    <span className="block text-xs text-texto-suave">O histórico de preços continua guardado.</span>
                  </span>
                </label>
              )}
            </fieldset>
          <fieldset className="flex flex-col gap-3 rounded-lg border border-linha p-3 sm:p-4">
            <legend className="px-1 text-sm font-semibold">Preço de custo e de venda</legend>
            <Interruptor ligado={consumoInterno} aoMudar={setConsumoInterno} rotulo="Consumo interno (não é vendido)" />
            {consumoInterno && (
              <p className="text-xs text-texto-suave">
                Fica no estoque normalmente (entradas, saídas e custo), mas sem preço de venda: não aparece no PDV, no Braseiro nem no cardápio.
              </p>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo rotulo={`Preço de custo (${rotuloEmb})`} ajuda={ajudaCusto}>
                {(id) => <Input id={id} inputMode="decimal" placeholder="R$" value={custo} onChange={(e) => mudarCusto(e.target.value)} />}
              </Campo>
              {!consumoInterno && (
                <>
              <Campo rotulo="Margem sobre o custo (%)" ajuda={custoBase === null ? "Informe o custo para usar a margem." : "Calcula o preço da unidade."}>
                {(id) => (
                  <Input id={id} inputMode="decimal" placeholder="Ex.: 30" value={margem} disabled={custoBase === null} onChange={(e) => mudarMargem(e.target.value)} />
                )}
              </Campo>
              <Campo rotulo="Venda por unidade" ajuda={ajudaVendaUnidade}>
                {(id) => <Input id={id} inputMode="decimal" placeholder="Ex.: 4,50" value={vendaUnidade} onChange={(e) => mudarVendaUnidade(e.target.value)} />}
              </Campo>
              {variasUnidades && (
                <Campo
                  rotulo={`Venda da embalagem fechada (${descreverEmbalagem(tipo, unidadesNum).toLowerCase()})`}
                  ajuda={sugestaoEmbalagem === null ? "Opcional." : `Em branco: ${moeda(sugestaoEmbalagem)} (unidade × ${unidadesNum}).`}
                >
                  {(id) => (
                    <Input
                      id={id}
                      inputMode="decimal"
                      placeholder={sugestaoEmbalagem === null ? "Opcional" : paraCampo(sugestaoEmbalagem, 2)}
                      value={vendaEmbalagem}
                      onChange={(e) => setVendaEmbalagem(e.target.value)}
                    />
                  )}
                </Campo>
              )}
                </>
              )}
            </div>
          </fieldset>
          {!produto && (
            <fieldset className="flex flex-col gap-3 rounded-lg border border-linha p-3 sm:p-4">
              <legend className="px-1 text-sm font-semibold">Estoque</legend>
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo rotulo="Quanto você tem agora" ajuda="Entra no estoque junto com o cadastro. Em branco: o produto fica no estoque com saldo zero.">
                  {(id) => <Input id={id} inputMode="decimal" placeholder="Ex.: 10" value={estoqueInicial} onChange={(e) => setEstoqueInicial(e.target.value)} />}
                </Campo>
                <Campo rotulo="Em">
                  {(id) => (
                    <Select id={id} value={unidadesNum > 1 ? estoqueEm : "unidade"} onChange={(e) => setEstoqueEm(e.target.value as "embalagem" | "unidade")}>
                      <option value="unidade">Unidades</option>
                      {unidadesNum > 1 && <option value="embalagem">{descreverEmbalagem(tipo, unidadesNum)}</option>}
                    </Select>
                  )}
                </Campo>
              </div>
            </fieldset>
          )}
          <Campo rotulo="Observações">
            {(id) => <Textarea id={id} value={observacoes} onChange={(e) => setObservacoes(e.target.value)} />}
          </Campo>
          {produto && <Interruptor ligado={ativo} aoMudar={setAtivo} rotulo="Produto ativo" />}
          {erro && <Aviso tom="erro">{erro}</Aviso>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <LinkBotao to={voltar} variant="contorno">
              Cancelar
            </LinkBotao>
            <Button type="submit" disabled={enviando}>
              {enviando ? "Salvando…" : "Salvar produto"}
            </Button>
          </div>
        </form>
      </Card>

      <Dialogo
        aberto={novaCategoria !== null}
        titulo="Nova categoria"
        aoFechar={() => setNovaCategoria(null)}
        rodape={
          <>
            <Button variant="contorno" onClick={() => setNovaCategoria(null)}>
              Cancelar
            </Button>
            <Button data-principal onClick={criarCategoria} disabled={envioCategoria.enviando}>
              Criar categoria
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Campo rotulo="Nome da categoria" obrigatorio>
            {(id) => <Input id={id} value={novaCategoria ?? ""} onChange={(e) => setNovaCategoria(e.target.value)} />}
          </Campo>
          {envioCategoria.erro && <Aviso tom="erro">{envioCategoria.erro}</Aviso>}
        </div>
      </Dialogo>
      <Dialogo
        aberto={criarFornecedorAberto}
        titulo="Criar fornecedor"
        aoFechar={() => setCriarFornecedorAberto(false)}
        rodape={
          <>
            <Button variant="contorno" onClick={() => setCriarFornecedorAberto(false)}>Cancelar</Button>
            <Button data-principal onClick={criarFornecedor} disabled={envioFornecedor.enviando}>
              {envioFornecedor.enviando ? "Salvando…" : "Criar fornecedor"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Campo rotulo="Nome do fornecedor" obrigatorio>
            {(id) => <Input id={id} value={novoFornecedorNome} onChange={(e) => setNovoFornecedorNome(e.target.value)} autoFocus />}
          </Campo>
          {envioFornecedor.erro && <Aviso tom="erro">{envioFornecedor.erro}</Aviso>}
        </div>
      </Dialogo>
    </>
  );
}
