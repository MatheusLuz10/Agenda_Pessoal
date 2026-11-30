// =====================================================================
// MODO OFFLINE do DEU SEDE! (só com o banco real, o Supabase).
//
//  * Leituras: toda resposta do banco fica guardada no aparelho. Sem
//    internet, a tela mostra a última resposta guardada.
//  * Gravações: sem internet, a ação vai para uma FILA no aparelho, com
//    uma chave única e a data/hora em que aconteceu. Quando a internet
//    volta, a fila é enviada na ordem, pela função executar_offline do
//    banco (migração 0026), que grava cada chave uma vez só e usa a data
//    real da ação. O que o banco recusar (ex.: estoque insuficiente) fica
//    em "pendências" para a pessoa tentar de novo ou descartar.
//  * Vendas na fila já descontam o estoque mostrado no aparelho.
//
// Nada daqui roda no modo de teste local (sem .env.local): lá o banco já
// fica dentro do navegador e funciona sem internet.
// =====================================================================

export const PREFIXO_OFFLINE = "Sem internet: guardado neste aparelho";

/** Ações de gravação que podem esperar a internet (igual à lista do banco, 0026). */
export const FUNCOES_OFFLINE = new Set([
  "registrar_venda", "cancelar_venda",
  "salvar_produto", "definir_ativo", "excluir_produtos", "salvar_categoria",
  "salvar_fornecedor", "salvar_fornecedor_produto", "salvar_empresa",
  "registrar_movimento_estoque", "registrar_entrada_nota",
  "gerar_pedidos", "atualizar_pedido", "mudar_status_pedido", "concluir_pedido",
  "registrar_recebimento", "definir_compra_avulsa",
  "lancar_conta_pagar", "pagar_parcela", "estornar_parcela", "cancelar_conta_pagar", "movimentar_caixa",
  "braseiro_registrar_venda_pdv",
  // saída de dinheiro do caixa no PDV (0071)
  "registrar_saida_caixa",
  // comanda (0072): fecha junto com a venda, mesmo sem internet
  "comanda_fechar",
]);

/** Leituras guardadas logo depois do login, para o app já abrir offline. */
export const LEITURAS_INICIAIS: [string, object][] = [
  ["meu_acesso", {}],
  ["config_senha", {}],
  ["avisos", {}],
  ["cadastros", {}],
  ["estoque", {}],
  ["pdv_produtos", {}],
  ["churrasquinho_catalogo", {}],
  ["empresa", {}],
  ["painel_financeiro", {}],
  ["listar_pedidos", { aguardando_recebimento: true }],
  ["listar_recebimentos", {}],
  ["listar_entradas_nota", {}],
  ["movimentos_estoque", { limite: 200 }],
  ["braseiro_cardapio", {}],
  // PDV: regras do desconto automático (0064) e combos (o que vai dentro) valem também sem internet
  ["listar_descontos_automaticos", { so_ativos: true }],
  ["listar_combos", {}],
  ["comandas_listar", {}],
];

export interface ItemFila {
  chave: string;
  fn: string;
  payload: unknown;
  /** quando a ação aconteceu no aparelho (ISO) */
  feito_em: string;
  usuario: string;
  estado: "pendente" | "recusado";
  erro?: string;
  tentativas: number;
  /** descrição para a pessoa */
  rotulo: string;
}

/** Erro "não é erro": a ação foi guardada e vai ser enviada depois. */
export class PendenteOffline extends Error {
  item: ItemFila;
  constructor(item: ItemFila) {
    super(`${PREFIXO_OFFLINE}. ${item.rotulo} será enviado sozinho quando a internet voltar.`);
    this.name = "PendenteOffline";
    this.item = item;
  }
}

/** Falha de rede (não chegou ao servidor ou a resposta não voltou). */
export class ErroRede extends Error {}

export function ehErroDeRede(e: unknown, status?: number): boolean {
  if (e instanceof ErroRede) return true;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  if (status !== undefined && (status === 0 || status >= 500)) return true;
  const msg = String((e as { message?: string })?.message ?? e ?? "");
  return /Failed to fetch|NetworkError|Load failed|fetch failed|Network request failed|ERR_INTERNET|ERR_NETWORK|timed? ?out/i.test(msg);
}

// ---------------------------------------------------------------------
// Armazenamento: IndexedDB no navegador; memória nos testes.
// ---------------------------------------------------------------------
export interface Armazenamento {
  lerLeitura(chave: string): Promise<{ dados: unknown; em: number } | undefined>;
  gravarLeitura(chave: string, valor: { dados: unknown; em: number }): Promise<void>;
  listarFila(): Promise<ItemFila[]>;
  gravarItem(item: ItemFila): Promise<void>;
  apagarItem(chave: string): Promise<void>;
  /** apaga as cópias guardadas para o modo sem internet (a fila de envios fica) */
  limparLeituras(): Promise<void>;
}

export function armazenamentoMemoria(): Armazenamento {
  const leituras = new Map<string, { dados: unknown; em: number }>();
  const fila = new Map<string, ItemFila>();
  return {
    lerLeitura: async (k) => leituras.get(k),
    gravarLeitura: async (k, v) => void leituras.set(k, v),
    listarFila: async () => [...fila.values()].map((i) => ({ ...i })),
    gravarItem: async (i) => void fila.set(i.chave, { ...i }),
    apagarItem: async (k) => void fila.delete(k),
    limparLeituras: async () => void leituras.clear(),
  };
}

function armazenamentoIndexedDB(): Armazenamento {
  let banco: Promise<IDBDatabase> | null = null;
  const abrir = () =>
    (banco ??= new Promise((resolve, reject) => {
      const req = indexedDB.open("deu-sede-offline", 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("leituras")) db.createObjectStore("leituras");
        if (!db.objectStoreNames.contains("fila")) db.createObjectStore("fila", { keyPath: "chave" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        banco = null;
        reject(req.error);
      };
    }));
  const pedido = <R,>(loja: string, modo: IDBTransactionMode, fazer: (s: IDBObjectStore) => IDBRequest<R>) =>
    abrir().then(
      (db) =>
        new Promise<R>((resolve, reject) => {
          const tx = db.transaction(loja, modo);
          const req = fazer(tx.objectStore(loja));
          tx.oncomplete = () => resolve(req.result);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        }),
    );
  return {
    lerLeitura: (k) => pedido("leituras", "readonly", (s) => s.get(k)),
    gravarLeitura: (k, v) => pedido("leituras", "readwrite", (s) => s.put(v, k)).then(() => undefined),
    listarFila: () => pedido<ItemFila[]>("fila", "readonly", (s) => s.getAll()),
    gravarItem: (i) => pedido("fila", "readwrite", (s) => s.put(i)).then(() => undefined),
    apagarItem: (k) => pedido("fila", "readwrite", (s) => s.delete(k)).then(() => undefined),
    limparLeituras: () => pedido("leituras", "readwrite", (s) => s.clear()).then(() => undefined),
  };
}

// ---------------------------------------------------------------------
// Descrições para a pessoa
// ---------------------------------------------------------------------
const NOMES: Record<string, string> = {
  registrar_venda: "Venda",
  registrar_saida_caixa: "Saída de dinheiro do caixa",
  comanda_fechar: "Comanda fechada",
  braseiro_registrar_venda_pdv: "Venda do churrasquinho",
  cancelar_venda: "Cancelamento de venda",
  alterar_pagamento_venda: "Pagamento de venda alterado",
  salvar_produto: "Cadastro de produto",
  definir_ativo: "Ativar/desativar",
  excluir_produtos: "Exclusão de produtos",
  salvar_categoria: "Categoria",
  salvar_fornecedor: "Cadastro de fornecedor",
  salvar_fornecedor_produto: "Preço do fornecedor",
  salvar_empresa: "Dados da empresa",
  registrar_movimento_estoque: "Movimento de estoque",
  registrar_entrada_nota: "Entrada por nota",
  gerar_pedidos: "Pedido de compra",
  atualizar_pedido: "Alteração de pedido",
  mudar_status_pedido: "Status do pedido",
  concluir_pedido: "Conclusão de pedido",
  registrar_recebimento: "Recebimento",
  definir_compra_avulsa: "Compra avulsa",
  lancar_conta_pagar: "Conta a pagar",
  pagar_parcela: "Pagamento de parcela",
  estornar_parcela: "Estorno de parcela",
  cancelar_conta_pagar: "Cancelamento de conta",
  movimentar_caixa: "Movimento de caixa",
  salvar_recado: "Aviso para administrador",
  responder_recado: "Resposta a aviso",
  marcar_recado: "Aviso lido/resolvido",
  salvar_informacao_adm: "Quadro de informações",
  excluir_informacao_adm: "Retirada do quadro de informações",
  braseiro_salvar_item: "Cardápio do Braseiro",
  braseiro_excluir_item: "Exclusão no cardápio do Braseiro",
  braseiro_definir_preco: "Preço no Braseiro",
  braseiro_salvar_receita: "Receita do Braseiro",
  braseiro_excluir_receita: "Receita do Braseiro (retirada)",
  braseiro_salvar_formato_receita: "Formato do Braseiro",
  braseiro_excluir_formato_receita: "Formato do Braseiro (retirada)",
  braseiro_salvar_insumo: "Ingrediente do Braseiro",
  braseiro_registrar_compra: "Compra do Braseiro",
  braseiro_movimentar_insumo: "Saída/ajuste no Braseiro",
  braseiro_salvar_config_custos: "Custos e margem do Braseiro",
  braseiro_salvar_preparo: "Preparo do dia (Braseiro)",
  braseiro_excluir_preparo: "Preparo apagado (Braseiro)",
  braseiro_registrar_gasto: "Gasto do Braseiro",
  braseiro_cancelar_venda: "Cancelamento no Braseiro",
};

const moeda = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);

export function descreverEnvio(fn: string, payload: unknown): string {
  const p = (payload ?? {}) as Record<string, unknown>;
  const base = NOMES[fn] ?? "Alteração";
  if (fn === "braseiro_registrar_venda_pdv") {
    const n = (Array.isArray(p.itens) ? p.itens.length : 0) + (Array.isArray(p.bebidas) ? p.bebidas.length : 0);
    const total = typeof p.total_previsto === "number" ? ` de ${moeda(p.total_previsto)}` : "";
    return `${base}${total} (${n} ${n === 1 ? "item" : "itens"})`;
  }
  if (fn === "registrar_venda" && Array.isArray(p.itens)) {
    const n = p.itens.length;
    const total = typeof p.total_previsto === "number" ? ` de ${moeda(p.total_previsto)}` : "";
    return `${base}${total} (${n} ${n === 1 ? "item" : "itens"})`;
  }
  const titulo = [p.nome, p.assunto].find((x) => typeof x === "string" && x.trim()) as string | undefined;
  const nome = titulo ? ` "${titulo.trim()}"` : "";
  return `${base}${nome}`;
}

// ---------------------------------------------------------------------
// Estado (para a faixa "sem internet / enviando / pendências")
// ---------------------------------------------------------------------
export interface EstadoOffline {
  online: boolean;
  sincronizando: boolean;
  pendentes: ItemFila[];
  recusados: ItemFila[];
  /** a tela está mostrando dados guardados desde este momento */
  dadosDe: number | null;
  ultimoEnvio: number | null;
}

type Transporte = (item: ItemFila) => Promise<unknown>;

export class FilaOffline {
  private estado: EstadoOffline;
  private ouvintes = new Set<() => void>();
  private rodando: Promise<void> | null = null;
  private armazenamento: Armazenamento;
  private transporte: Transporte;
  private usuario: () => string | null;
  private aoEnviar: () => void;

  constructor(opcoes: { armazenamento: Armazenamento; transporte: Transporte; usuario: () => string | null; aoEnviar?: () => void; online?: boolean }) {
    this.armazenamento = opcoes.armazenamento;
    this.transporte = opcoes.transporte;
    this.usuario = opcoes.usuario;
    this.aoEnviar = opcoes.aoEnviar ?? (() => undefined);
    this.estado = { online: opcoes.online ?? true, sincronizando: false, pendentes: [], recusados: [], dadosDe: null, ultimoEnvio: null };
  }

  ler = () => this.estado;
  assinar = (f: () => void) => {
    this.ouvintes.add(f);
    return () => void this.ouvintes.delete(f);
  };
  private mudar(parcial: Partial<EstadoOffline>) {
    this.estado = { ...this.estado, ...parcial };
    this.ouvintes.forEach((f) => f());
  }

  async carregar() {
    const u = this.usuario();
    const todos = (await this.armazenamento.listarFila()).filter((i) => i.usuario === u);
    todos.sort((a, b) => a.feito_em.localeCompare(b.feito_em) || a.chave.localeCompare(b.chave));
    this.mudar({ pendentes: todos.filter((i) => i.estado === "pendente"), recusados: todos.filter((i) => i.estado === "recusado") });
  }

  marcarOnline(online: boolean) {
    if (online !== this.estado.online) this.mudar({ online });
    if (online) void this.sincronizar();
  }
  marcarDadosGuardados(em: number | null) {
    if (em === null) {
      if (this.estado.dadosDe !== null) this.mudar({ dadosDe: null });
    } else if (this.estado.dadosDe === null || em < this.estado.dadosDe) this.mudar({ dadosDe: em });
  }

  /** Guarda a ação na fila (sem repetir a mesma ação ainda pendente). */
  async enfileirar(fn: string, payload: unknown, chave: string, agora = new Date()): Promise<ItemFila> {
    const u = this.usuario() ?? "";
    await this.carregar();
    const igual = this.estado.pendentes.find((i) => i.fn === fn && JSON.stringify(i.payload) === JSON.stringify(payload));
    if (igual) return igual;
    const item: ItemFila = { chave, fn, payload, feito_em: agora.toISOString(), usuario: u, estado: "pendente", tentativas: 0, rotulo: descreverEnvio(fn, payload) };
    await this.armazenamento.gravarItem(item);
    await this.carregar();
    return item;
  }

  /** Envia a fila, na ordem. Para no primeiro erro de rede. */
  sincronizar(): Promise<void> {
    if (this.rodando) return this.rodando;
    this.rodando = (async () => {
      await this.carregar();
      if (!this.estado.pendentes.length) return;
      this.mudar({ sincronizando: true });
      let enviou = false;
      try {
        for (const item of [...this.estado.pendentes]) {
          try {
            await this.transporte(item);
            await this.armazenamento.apagarItem(item.chave);
            enviou = true;
            this.mudar({ online: true, ultimoEnvio: Date.now() });
          } catch (e) {
            const msg = (e as Error)?.message ?? String(e);
            if (ehErroDeRede(e)) {
              // sem internet de novo (ou servidor fora do ar): tenta mais tarde
              await this.armazenamento.gravarItem({ ...item, tentativas: item.tentativas + 1 });
              this.mudar({ online: false });
              break;
            }
            if (/JWT|login|token|não autenticado|not authenticated/i.test(msg)) break; // espera o login
            await this.armazenamento.gravarItem({ ...item, estado: "recusado", erro: msg, tentativas: item.tentativas + 1 });
          }
        }
      } finally {
        await this.carregar();
        this.mudar({ sincronizando: false });
        if (enviou) this.aoEnviar();
      }
    })().finally(() => {
      this.rodando = null;
    });
    return this.rodando;
  }

  async tentarDeNovo(chave: string) {
    const item = (await this.armazenamento.listarFila()).find((i) => i.chave === chave);
    if (!item) return;
    await this.armazenamento.gravarItem({ ...item, estado: "pendente", erro: undefined });
    await this.sincronizar();
  }

  async descartar(chave: string) {
    await this.armazenamento.apagarItem(chave);
    await this.carregar();
  }
}

// ---------------------------------------------------------------------
// Vendas ainda na fila descontam o estoque mostrado no aparelho
// ---------------------------------------------------------------------
interface ItemVendaFila {
  produto_id: string;
  unidade_venda?: "unidade" | "embalagem";
  quantidade: number;
  /** combo (0067): os produtos de dentro (só para descontar o estoque no aparelho; o banco ignora) */
  componentes?: { produto_id: string; quantidade: number }[];
}

/** Unidades vendidas por produto nas vendas ainda pendentes. */
export function unidadesPendentes(fila: ItemFila[], porEmbalagem: (produtoId: string) => number): Map<string, number> {
  const m = new Map<string, number>();
  for (const item of fila) {
    // vendas da DEU SEDE! e bebidas vendidas no churrasquinho (Braseiro)
    if (item.fn !== "registrar_venda" && item.fn !== "braseiro_registrar_venda_pdv") continue;
    const p = item.payload as { itens?: (ItemVendaFila & { bebidas?: ItemVendaFila[] })[]; bebidas?: ItemVendaFila[] };
    // no churrasquinho, as bebidas escolhidas nos combos também saem da DEU SEDE!
    const doCombo = item.fn === "braseiro_registrar_venda_pdv" ? (p?.itens ?? []).flatMap((x) => x?.bebidas ?? []) : [];
    const itens = [...((item.fn === "registrar_venda" ? p?.itens : p?.bebidas) ?? []), ...doCombo] as ItemVendaFila[];
    for (const it of itens) {
      // combo: sai o estoque de cada produto de dentro
      if (Array.isArray(it.componentes) && it.componentes.length) {
        for (const c of it.componentes) m.set(c.produto_id, (m.get(c.produto_id) ?? 0) + Number(it.quantidade) * Number(c.quantidade));
        continue;
      }
      if (!it.produto_id) continue;
      const un = Number(it.quantidade) * (it.unidade_venda === "embalagem" ? porEmbalagem(it.produto_id) : 1);
      m.set(it.produto_id, (m.get(it.produto_id) ?? 0) + un);
    }
  }
  return m;
}

/** Desconta as vendas pendentes do saldo em pdv_produtos e estoque. */
export function aplicarPendencias<T>(fn: string, dados: T, fila: ItemFila[]): T {
  if ((fn !== "pdv_produtos" && fn !== "estoque") || !Array.isArray(dados) || !fila.length) return dados;
  const linhas = dados as { produto_id: string; unidades_por_embalagem: number; saldo_unidades: number; saldo_embalagens?: number }[];
  const porEmb = new Map(linhas.map((l) => [l.produto_id, Number(l.unidades_por_embalagem) || 1]));
  const vendidas = unidadesPendentes(fila, (id) => porEmb.get(id) ?? 1);
  if (!vendidas.size) return dados;
  return linhas.map((l) => {
    const menos = vendidas.get(l.produto_id);
    if (!menos) return l;
    const saldo = Number(l.saldo_unidades) - menos;
    const novo = { ...l, saldo_unidades: saldo };
    if ("saldo_embalagens" in l) novo.saldo_embalagens = Math.round((saldo / (Number(l.unidades_por_embalagem) || 1)) * 1000) / 1000;
    return novo;
  }) as T;
}

// ---------------------------------------------------------------------
// Sessão guardada (login feito antes, no aparelho)
// ---------------------------------------------------------------------
export function sessaoGuardada(): { user: { id: string; email?: string } } | null {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) ?? "";
      if (/^sb-.+-auth-token$/.test(k)) {
        const s = JSON.parse(localStorage.getItem(k) ?? "null");
        if (s?.user?.id) return s;
      }
    }
  } catch {
    /* sem localStorage */
  }
  return null;
}

export function novoArmazenamento(): Armazenamento {
  return typeof indexedDB !== "undefined" ? armazenamentoIndexedDB() : armazenamentoMemoria();
}
