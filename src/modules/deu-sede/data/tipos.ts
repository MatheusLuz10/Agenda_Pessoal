import type { PedidoStatus } from "@/modules/deu-sede/domain/status";

// Formato dos dados devolvidos pelas funções do esquema "deusede"
// (mesmos nomes das colunas do banco).

export type Embalagem = "caixa" | "fardo" | "pack" | "engradado" | "garrafao" | "carteira" | "maco" | "unidade" | "outro";
export type UnidadeMedida = "ml" | "l" | "g" | "kg" | "un";
export type Papel = "admin" | "comprador" | "conferente" | "vendedor" | "consulta" | "pedidos";

export interface Acesso {
  id: string;
  nome: string;
  papel: Papel;
}

export interface Categoria {
  id: string;
  nome: string;
  ordem: number;
  ativo: boolean;
}

export interface Produto {
  id: string;
  nome: string;
  categoria_id: string;
  marca: string | null;
  codigo: string | null;
  tipo_embalagem: Embalagem;
  unidades_por_embalagem: number;
  volume_por_unidade: number | null;
  unidade_medida: UnidadeMedida | null;
  observacoes: string | null;
  ativo: boolean;
  estoque_minimo: number | null;
  preco_venda: number | null;
  preco_venda_embalagem: number | null;
  /** custo por unidade informado no cadastro (migração 0018) */
  custo_referencia?: number | null;
  /** consumo interno (migração 0046): fica no estoque, sem preço de venda */
  consumo_interno?: boolean;
  created_at: string;
  updated_at: string;
}

export interface Fornecedor {
  id: string;
  nome: string;
  vendedor: string | null;
  telefone: string | null;
  whatsapp: string | null;
  cnpj: string | null;
  endereco: string | null;
  email: string | null;
  condicoes_comerciais: string | null;
  observacoes: string | null;
  ativo: boolean;
  created_at: string;
  updated_at: string;
}

export interface FornecedorProduto {
  id: string;
  fornecedor_id: string;
  produto_id: string;
  codigo_no_fornecedor: string | null;
  tipo_embalagem: Embalagem;
  unidades_por_embalagem: number;
  preco_atual: number | null;
  preco_unitario: number | null;
  preco_atualizado_em: string | null;
  /** "cotacao": preço que veio de uma cotação (as cotações saíram do app; o preço fica) */
  preco_origem: "manual" | "cotacao" | "nota";
  ativo: boolean;
}

export interface Cadastros {
  categorias: Categoria[];
  produtos: Produto[];
  fornecedores: Fornecedor[];
  fornecedor_produtos: FornecedorProduto[];
}

export interface HistoricoPreco {
  id: string;
  produto_id: string;
  fornecedor_id: string;
  fornecedor_nome: string;
  origem: "cotacao" | "manual" | "pedido" | "nota";
  data_referencia: string;
  tipo_embalagem: Embalagem;
  unidades_por_embalagem: number;
  preco_embalagem: number;
  preco_unitario: number;
  created_at: string;
}

export interface Evento {
  id: number;
  acao: string;
  status_anterior: string | null;
  status_novo: string | null;
  detalhe: string | null;
  created_at: string;
}

export interface PedidoResumo {
  id: string;
  numero: number;
  numero_formatado: string;
  lote_id: string;
  fornecedor_id: string | null;
  fornecedor_nome: string;
  fornecedor_whatsapp: string | null;
  status: PedidoStatus;
  data_pedido: string;
  previsao_entrega: string | null;
  condicao_pagamento: string | null;
  frete: number;
  desconto_geral: number;
  observacoes: string | null;
  enviado_em: string | null;
  concluido_em: string | null;
  cancelado_em: string | null;
  motivo_cancelamento: string | null;
  compra_realizada: boolean;
  qtd_itens: number;
  valor_bruto: number;
  total_descontos: number;
  valor_total: number;
  valor_recebido_itens: number;
  quantidade_pendente: number;
  created_at: string;
  nota_entrada_id?: string | null;
  /** nome dado ao pedido (0041); o código continua o mesmo */
  nome?: string | null;
}

export interface PedidoItem {
  id: string;
  produto_id: string;
  produto_nome: string;
  tipo_embalagem: Embalagem;
  unidades_por_embalagem: number;
  quantidade_embalagens: number;
  preco_embalagem: number;
  desconto_valor: number;
  subtotal: number;
  preco_unitario: number;
  quantidade_recebida: number;
  quantidade_danificada: number;
  quantidade_aceita: number;
  quantidade_pendente: number;
  valor_recebido: number;
  maior_preco_cobrado: number | null;
}

export interface RecebimentoItem {
  id: string;
  pedido_item_id: string;
  produto_nome: string;
  quantidade_recebida: number;
  quantidade_danificada: number;
  preco_cobrado: number | null;
  preco_pedido: number;
  observacoes: string | null;
}

export interface Recebimento {
  id: string;
  numero: number;
  numero_formatado: string;
  data_recebimento: string;
  nota_fiscal: string | null;
  observacoes: string | null;
  cancelado_em: string | null;
  itens: RecebimentoItem[];
}

export interface Empresa {
  nome: string;
  cnpj: string | null;
  /** 0039 (opcional) */
  inscricao_estadual?: string | null;
  telefone: string | null;
  email: string | null;
  endereco: string | null;
}

export interface PedidoDetalhe extends PedidoResumo {
  itens: PedidoItem[];
  recebimentos: Recebimento[];
  eventos: Evento[];
  fornecedor: Fornecedor | null;
  empresa: Empresa | null;
}

/** Resposta de editar_itens_pedido (0040). */
export interface EdicaoPedido {
  pedido: PedidoDetalhe;
  mudou: boolean;
  total_antes: number;
  total_depois: number;
  /** o que aconteceu com a conta do pedido em Contas a pagar (null: sem conta ou total igual) */
  conta: {
    ajustada: boolean;
    forma: "a_vista" | "parcelado";
    como?: "parcelas_refeitas" | "repago_a_vista";
    parcelas?: number;
    diferenca?: number;
    saldo_caixa?: number;
    aviso?: string;
  } | null;
  entrou?: string[];
  saiu?: string[];
  mudou_itens?: string[];
}

export interface RecebimentoResumo {
  id: string;
  numero_formatado: string;
  data_recebimento: string;
  nota_fiscal: string | null;
  pedido_id: string;
  pedido_numero: string;
  fornecedor_nome: string;
  pedido_status: PedidoStatus;
  total_recebido: number;
  total_danificado: number;
  divergencias_preco: number;
}

export interface Painel {
  periodo: { de: string; ate: string };
  total_comprado: number;
  total_recebido: number;
  pedidos_realizados: number;
  valor_medio_pedido: number;
  total_frete: number;
  total_descontos: number;
  pedidos_aguardando_aprovacao: number;
  pedidos_aprovados_nao_enviados: number;
  pedidos_aguardando_confirmacao: number;
  pedidos_aguardando_recebimento: number;
  pedidos_parcialmente_recebidos: number;
  fornecedores_ativos: number;
  fornecedor_maior_volume: { fornecedor_id: string; nome: string; total: number; pedidos: number } | null;
  produtos_mais_comprados: { produto_id: string; produto_nome: string; unidades: number; embalagens: number; total: number }[];
  maiores_altas: VariacaoPreco[];
  maiores_quedas: VariacaoPreco[];
  mensal: { mes: string; total: number; recebido: number; pedidos: number }[];
}

export interface VariacaoPreco {
  produto_id: string;
  produto_nome: string;
  fornecedor_id: string;
  fornecedor_nome: string;
  anterior: number;
  atual: number;
  variacao_pct: number;
  data_referencia: string;
}

export interface FiltrosRelatorio {
  de: string;
  ate: string;
  fornecedor_id?: string;
  produto_id?: string;
  categoria_id?: string;
  status?: string;
  numero?: string;
}

// ------------------------------------------------------------ Estoque

export interface ItemEstoque {
  produto_id: string;
  produto_nome: string;
  codigo: string | null;
  categoria_id: string;
  categoria_nome: string;
  tipo_embalagem: Embalagem;
  unidades_por_embalagem: number;
  estoque_minimo: number | null;
  ativo: boolean;
  saldo_unidades: number;
  saldo_embalagens: number;
  ultima_entrada: string | null;
  ultima_movimentacao: string | null;
  ultimo_custo_unitario: number | null;
  valor_estimado: number;
  abaixo_minimo: boolean;
}

export interface MovimentoEstoque {
  id: number;
  produto_id: string;
  produto_nome: string;
  unidades_por_embalagem: number;
  tipo_embalagem: Embalagem;
  tipo: "entrada" | "saida" | "ajuste";
  origem: "recebimento" | "nota" | "saida_manual" | "ajuste_contagem" | "estorno_recebimento" | "venda" | "estorno_venda" | "entrada_manual";
  quantidade_unidades: number;
  custo_unitario: number | null;
  saldo_apos: number;
  motivo: string | null;
  data_movimento: string;
  created_at: string;
  recebimento_numero: string | null;
  pedido_id: string | null;
  pedido_numero: string | null;
  nota_entrada_id: string | null;
  nota_entrada_numero: string | null;
  venda_id: string | null;
  venda_numero: string | null;
  fornecedor_nome: string | null;
  nota_fiscal: string | null;
}

export interface ResumoEstoque {
  valor_estimado: number;
  produtos_com_saldo: number;
  abaixo_minimo: number;
  lista_abaixo_minimo: {
    produto_id: string;
    produto_nome: string;
    saldo_embalagens: number;
    estoque_minimo: number;
    tipo_embalagem: Embalagem;
    unidades_por_embalagem: number;
  }[];
}

export interface EntradaNotaResumo {
  id: string;
  numero_formatado: string;
  data_entrada: string;
  numero_nota: string | null;
  fornecedor_id: string | null;
  fornecedor_nome: string | null;
  qtd_itens: number;
  total: number;
  /** marcada como "Compra avulsa": conta no Total comprado (0025) */
  compra_avulsa?: boolean;
}

export interface ItemEntradaNota {
  id: string;
  produto_id: string;
  produto_nome: string;
  tipo_embalagem: Embalagem;
  unidades_por_embalagem: number;
  quantidade_embalagens: number;
  preco_embalagem: number | null;
  subtotal: number;
  /** 0055: o que esta linha lançou de fato no estoque (unidades) e o saldo de hoje */
  no_estoque?: number;
  saldo_atual?: number | null;
  codigo?: string | null;
  produto_ativo?: boolean;
}

export interface EntradaNota {
  id: string;
  numero_formatado: string;
  data_entrada: string;
  numero_nota: string | null;
  fornecedor_nome: string | null;
  observacoes: string | null;
  /** texto da lista colada, como veio (notas registradas a partir da 0019) */
  lista_colada: string | null;
  created_at: string;
  criado_por_nome: string | null;
  itens: ItemEntradaNota[];
  total: number;
  /** "Compra avulsa" ligada: o pedido avulso que leva a nota ao Total comprado (0025) */
  compra_avulsa?: { pedido_id: string; numero_formatado: string; valor_total: number } | null;
}

// ----------------------------------------------------------------- PDV

export type FormaPagamento = "dinheiro" | "pix" | "debito" | "credito" | "outro" | "misto";
/** uma parte do pagamento dividido (0053) */
export interface PartePagamento {
  forma: Exclude<FormaPagamento, "misto">;
  valor: number;
}

export interface AlteracaoPagamento {
  em: string;
  de: FormaPagamento;
  para: FormaPagamento;
  por: string;
}

export interface ProdutoPdv {
  produto_id: string;
  nome: string;
  codigo: string | null;
  marca: string | null;
  categoria_id: string;
  categoria_nome: string;
  tipo_embalagem: Embalagem;
  unidades_por_embalagem: number;
  preco_venda: number | null;
  preco_venda_embalagem: number | null;
  saldo_unidades: number;
  /** combo (0064): saldo_unidades = quantos dá para montar */
  combo?: boolean;
}

export interface VendaItem {
  id: string;
  /** vazio no item "Outro" (sem cadastro, 0053) */
  produto_id: string | null;
  produto_nome: string;
  unidade_venda: "unidade" | "embalagem";
  unidades_por_item: number;
  quantidade: number;
  quantidade_unidades: number;
  preco_tabela: number | null;
  preco_unitario: number;
  desconto_item: number;
  subtotal: number;
}

export interface Venda {
  id: string;
  numero_formatado: string;
  status: "concluida" | "cancelada";
  forma_pagamento: FormaPagamento;
  alteracoes_pagamento?: AlteracaoPagamento[];
  /** partes do pagamento dividido (0053) */
  pagamentos?: PartePagamento[] | null;
  cliente: string | null;
  subtotal: number;
  desconto: number;
  total: number;
  /** taxa de entrega (frete) — fora do total e do caixa (0063) */
  taxa_entrega?: number;
  valor_recebido: number | null;
  troco: number | null;
  observacoes: string | null;
  motivo_cancelamento: string | null;
  created_at: string;
  /** hora em que a venda (ou a comanda) foi aberta (0112); vazia nas vendas antigas de balcão */
  aberta_em?: string | null;
  data: string;
  itens: VendaItem[];
  empresa: Empresa | null;
}

export interface VendaResumo {
  id: string;
  numero_formatado: string;
  status: "concluida" | "cancelada";
  forma_pagamento: FormaPagamento;
  cliente: string | null;
  total: number;
  desconto: number;
  troco: number | null;
  taxa_entrega?: number;
  created_at: string;
  data: string;
  motivo_cancelamento: string | null;
  qtd_itens: number;
}

export interface ResumoVendas {
  total: number;
  qtd_vendas: number;
  ticket_medio: number;
  descontos: number;
  custo_total: number;
  margem: number;
  canceladas: number;
  por_forma: Partial<Record<FormaPagamento, number>>;
  mais_vendidos: { produto_id: string; produto_nome: string; unidades: number; total: number }[];
}

// ------------------------------------------------------------ Financeiro (0016)

export type FormaConta = "a_vista" | "parcelado";
export type StatusConta = "aberta" | "paga" | "cancelada";

export interface ParcelaConta {
  id: string;
  conta_id: string;
  numero: number;
  vencimento: string;
  valor: number;
  status: StatusConta;
  paga_em: string | null;
}

export interface ContaPagar {
  id: string;
  numero: number;
  numero_formatado: string;
  descricao: string;
  fornecedor_id: string | null;
  fornecedor_nome: string | null;
  pedido_id: string | null;
  pedido_numero: string | null;
  forma: FormaConta;
  valor_total: number;
  valor_pago: number;
  valor_aberto: number;
  observacoes: string | null;
  status: StatusConta;
  motivo_cancelamento: string | null;
  created_at: string;
  parcelas: ParcelaConta[];
  /** devolvido pelas funções que gravam */
  saldo_caixa?: number;
}

export interface ContasPagarResumo {
  saldo_caixa: number;
  em_aberto: number;
  qtd_em_aberto: number;
  vencidas: number;
  qtd_vencidas: number;
  vence_7_dias: number;
  pagas_mes: number;
  contas: ContaPagar[];
}

export interface MovimentoCaixa {
  data: string;
  origem: "vendas" | "pagamento_conta" | "estorno_pagamento" | "entrada_manual" | "saida_manual" | "saida_pdv";
  descricao: string;
  valor: number;
  quantidade: number;
  saldo_apos: number;
}

export interface ExtratoCaixa {
  de: string;
  ate: string;
  saldo: number;
  saldo_anterior: number;
  entradas: number;
  saidas: number;
  movimentos: MovimentoCaixa[];
}

export interface PainelFinanceiro {
  de: string;
  ate: string;
  vendas_total: number;
  lucro_total: number;
  vendas_periodo: number;
  lucro_periodo: number;
  itens_sem_custo: number;
  /** null para quem não vê o financeiro */
  saldo_caixa: number | null;
  contas_vencidas: number | null;
  qtd_contas_vencidas: number | null;
  contas_em_aberto: number | null;
}

// ------------------------------------------------------------ Registros (0017)

export interface Registro {
  /** "app" = ação anotada pelo app; "historico" = histórico de pedido/recebimento */
  origem: "app" | "historico";
  ordem: number;
  quando: string;
  usuario_id: string | null;
  usuario_nome: string | null;
  papel: string | null;
  area: string;
  acao: string;
  descricao: string;
  detalhes: Record<string, unknown>;
  /** quem estava usando o app (senhas por pessoa, 0035) */
  operador?: string | null;
  /** administrador que autorizou */
  autorizado_por?: string | null;
}

export interface ListaRegistros {
  de: string;
  ate: string;
  usuarios: { id: string; nome: string; papel: string }[];
  /** pessoas (senhas por pessoa, 0035) */
  operadores?: string[];
  registros: Registro[];
}
