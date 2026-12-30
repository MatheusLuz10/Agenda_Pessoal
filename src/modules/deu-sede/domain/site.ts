// SITE PARA OS CLIENTES (0086): página de contato pública em /contato.
// O banco só manda o preço quando "mostrar preços" está ligado; sem preço,
// o produto mostra "Solicitar valor" (abre o WhatsApp com a mensagem pronta).

export interface InfoSite {
  nome: string;
  slogan: string;
  sobre: string;
  whatsapp: string;
  telefone: string;
  endereco: string;
  mapa_link: string;
  horario: string;
  instagram: string;
  mostrar_precos: boolean;
  mostrar_produtos: boolean;
}

export interface ProdutoSite {
  id: string;
  nome: string;
  categoria: string;
  preco: number | null;
  preco_embalagem: number | null;
  tipo_embalagem: string;
  unidades_por_embalagem: number;
  disponivel: boolean;
  /** 0117: unidades no estoque (limite do carrinho) */
  saldo?: number | null;
  /** 0087: foto (caminho na pasta pública), texto curto, marca e volume */
  foto?: string | null;
  info?: string | null;
  marca?: string | null;
  volume?: number | null;
  unidade_medida?: string | null;
}

/** Linha de informações do produto: "Skol · 350 ml · Caixa c/ 12". */
export function infoProduto(p: Pick<ProdutoSite, "nome" | "marca" | "volume" | "unidade_medida">, embalagem?: string): string {
  const partes: string[] = [];
  if (p.marca && !p.nome.toLowerCase().includes(p.marca.toLowerCase())) partes.push(p.marca);
  if (p.volume && p.unidade_medida && p.unidade_medida !== "un") {
    const v = `${String(Number(p.volume)).replace(".", ",")} ${p.unidade_medida === "l" ? "L" : p.unidade_medida}`;
    if (!p.nome.toLowerCase().replace(/\s+/g, "").includes(v.toLowerCase().replace(/\s+/g, ""))) partes.push(v);
  }
  if (embalagem) partes.push(embalagem);
  return partes.join(" · ");
}

/** Busca de imagens do produto (para o ADM achar uma foto de referência). */
export const linkProcurarFoto = (p: { nome: string; marca?: string | null }) =>
  `https://www.google.com/search?tbm=isch&q=${encodeURIComponent([p.nome, p.marca && !p.nome.toLowerCase().includes(p.marca.toLowerCase()) ? p.marca : ""].filter(Boolean).join(" "))}`;

/** 0089: promoção do PDV no site ("leve 6 por R$ 48"). Sem preço se "mostrar preços" estiver desligado. */
export interface PromocaoSite {
  id: string;
  produto_id: string;
  nome: string;
  quantidade: number;
  preco: number | null;
  /** quanto sairia sem a promoção (quantidade × preço normal) */
  preco_normal: number | null;
  disponivel: boolean;
  /** 0117: unidades do produto no estoque */
  saldo?: number | null;
  foto?: string | null;
}

/** 0089: combo ativo do app no site, com o que vem nele. */
export interface ComboSite {
  id: string;
  nome: string;
  grupo: string | null;
  linha: string | null;
  preco: number | null;
  itens: { nome: string; quantidade: number; produto_id?: string; saldo?: number | null }[];
  disponivel: boolean;
}

export type RespostaSite =
  | { publicado: false }
  | { publicado: true; info: InfoSite; produtos: ProdutoSite[]; promocoes?: PromocaoSite[]; combos?: ComboSite[] };

/** O banco manda número como texto às vezes ("48.00"): vira número (ou null). */
const numero = (v: unknown): number | null => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? null : Number(v));

/** Quanto o cliente economiza na promoção (null se não economiza ou sem preço). */
export function economiaPromocao(p: Pick<PromocaoSite, "preco" | "preco_normal">): number | null {
  const preco = numero(p.preco);
  const normal = numero(p.preco_normal);
  if (preco === null || normal === null) return null;
  const e = Math.round((normal - preco) * 100) / 100;
  return e > 0 ? e : null;
}

/** Nome da categoria como o cliente vê: primeira letra maiúscula ("gelo" → "Gelo"). */
export function rotuloCategoria(nome: string): string {
  const n = nome.trim();
  // cigarro não vai para o site: nessa categoria sobram seda, piteira, isqueiro...
  if (/^cigarros?$/i.test(n)) return "Tabacaria";
  return n.charAt(0).toLocaleUpperCase("pt-BR") + n.slice(1);
}

/** "1 Eternity 900ml + 3 Gelo saborizado 200ml" */
export function textoItensCombo(itens: ComboSite["itens"]): string {
  return itensComQuantidade(itens)
    .map((i) => `${i.qtd} ${i.nome}`)
    .join(" + ");
}

/** Itens do combo com a quantidade pronta para mostrar: [{ qtd: "2", nome: "Monster 473ml" }]. */
export function itensComQuantidade(itens: ComboSite["itens"]): { qtd: string; nome: string }[] {
  return (itens ?? []).map((i) => ({ qtd: String(numero(i.quantidade) ?? 1).replace(".", ","), nome: i.nome }));
}

/** Combos por grupo (Whisky, Vodka...), na ordem em que vieram do banco; sem grupo vai para "Outros". */
export function agruparCombosSite(combos: ComboSite[]): { grupo: string; combos: ComboSite[] }[] {
  const grupos = new Map<string, ComboSite[]>();
  for (const c of combos ?? []) {
    const g = c.grupo?.trim() || "Outros";
    grupos.set(g, [...(grupos.get(g) ?? []), c]);
  }
  return [...grupos].map(([grupo, cs]) => ({ grupo, combos: cs }));
}

export const mensagemPromocao = (texto: string) => `Olá! Vi no site e quero a promoção: ${texto}.`;

/** Número para o link do WhatsApp: só dígitos e com o 55 do Brasil. */
export function numeroWhatsapp(n: string): string {
  const d = (n ?? "").replace(/\D/g, "");
  if (!d) return "";
  return d.length <= 11 ? `55${d}` : d;
}

/** Link do WhatsApp com a mensagem pronta (vazio se não tem número). */
export function linkWhatsapp(numero: string, mensagem: string): string {
  const n = numeroWhatsapp(numero);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(mensagem)}` : "";
}

export const mensagemValor = (produto: string) => `Olá! Vi no site e gostaria de saber o valor de: ${produto}.`;

/** Link do mapa: o que foi cadastrado, ou a busca do endereço no Google Maps. */
export function linkMapa(info: Pick<InfoSite, "mapa_link" | "endereco">): string {
  if (/^https:\/\//i.test(info.mapa_link ?? "")) return info.mapa_link;
  return info.endereco ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(info.endereco)}` : "";
}

/**
 * Categorias que o site do cliente não mostra (pedido do dono em 18/12: tirar
 * "dose" do site). Os produtos continuam no app, no PDV e no estoque.
 */
const CATEGORIAS_FORA_DO_SITE = ["dose", "doses"];

/** Cigarro não se vende pela internet (Anvisa, RDC 840/2023): fica só no PDV. O banco também barra (0117). */
const eCigarro = (nome: string | null | undefined) => /\bcigarros?\b/i.test(nome ?? "");

/** true quando o produto não aparece no site do cliente (categoria escondida ou cigarro). */
export function foraDoSite(p: Pick<ProdutoSite, "categoria"> & { nome?: string }): boolean {
  if (eCigarro(p.nome)) return true;
  const c = (p.categoria ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
  return CATEGORIAS_FORA_DO_SITE.includes(c);
}

/**
 * Promoções que o site do cliente não mostra (pedido do dono em 20/12: as de
 * chiclete ficam fora da seção de promoções). Continuam valendo no PDV.
 */
const PROMOCOES_FORA_DO_SITE = ["chiclete"];

/** true quando a promoção é de chiclete e não aparece no site do cliente. */
export function promocaoForaDoSite(p: Pick<PromocaoSite, "nome">): boolean {
  const n = (p.nome ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  return PROMOCOES_FORA_DO_SITE.some((t) => n.includes(t));
}

/**
 * Agrupa os produtos por categoria (na ordem que vieram do banco) e filtra pela busca.
 * Produto sem estoque NÃO aparece, e a categoria que fica sem nenhum some também
 * (pedido do dono: nada de "em falta" ou "em reposição" no site).
 */
export function agruparProdutosSite(produtos: ProdutoSite[], busca = ""): { categoria: string; produtos: ProdutoSite[] }[] {
  const grupos = new Map<string, ProdutoSite[]>();
  for (const p of produtos) {
    if (!p.disponivel || foraDoSite(p)) continue;
    if (!bateBusca(`${p.nome} ${rotuloCategoria(p.categoria)}`, busca)) continue;
    grupos.set(p.categoria, [...(grupos.get(p.categoria) ?? []), p]);
  }
  return [...grupos].map(([categoria, ps]) => ({ categoria, produtos: ps }));
}

/** Texto para comparar na busca: sem acento, minúsculo, espaços simples. */
const paraBusca = (t: string) =>
  (t ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** true quando todas as palavras da busca aparecem no texto (busca vazia = tudo). */
export function bateBusca(texto: string, busca: string): boolean {
  const b = paraBusca(busca);
  if (!b) return true;
  const t = paraBusca(texto);
  return b.split(" ").every((palavra) => t.includes(palavra));
}

/**
 * Combos que aparecem na busca do site (pedido do dono em 20/12): o cliente
 * digita o nome de uma bebida ("eternity", "monster") e vê todos os combos que
 * levam ela. Procura no nome do combo, no grupo, na linha e nos itens.
 * Só os disponíveis (com estoque de todos os itens).
 */
export function combosDaBusca(combos: ComboSite[], busca: string): ComboSite[] {
  if (!paraBusca(busca)) return [];
  return (combos ?? []).filter(
    (c) =>
      c.disponivel &&
      bateBusca([c.nome, c.grupo ?? "", c.linha ?? "", ...(c.itens ?? []).map((i) => i.nome)].join(" "), busca),
  );
}

/** Promoções ("leve 6 por R$ 48") que aparecem na busca do site, pelo nome do produto. */
export function promocoesDaBusca(promocoes: PromocaoSite[], busca: string): PromocaoSite[] {
  if (!paraBusca(busca)) return [];
  return (promocoes ?? []).filter((p) => p.disponivel && bateBusca(p.nome, busca));
}

/** Item que está no app mas não aparece no site por falta de estoque (lista do ADM). */
export interface EscondidoSemEstoque {
  tipo: "produto" | "promocao" | "combo";
  id: string;
  nome: string;
  /** o que falta, em palavras: "sem estoque", "precisa de 6, tem 2", "falta: Red Bull 250ml" */
  motivo: string;
}

/**
 * O que o site esconde por falta de estoque: produtos, promoções e combos.
 * `combosApp` e `saldo` (unidades por produto) vêm do ADM e servem para dizer
 * qual item do combo falta; sem eles, o combo sai só com "falta produto".
 */
export function escondidosSemEstoque(
  r: RespostaSite,
  combosApp: { id: string; itens: { produto_id: string; nome: string; quantidade: number }[] }[] = [],
  saldo: Map<string, number> = new Map(),
): EscondidoSemEstoque[] {
  if (!r.publicado) return [];
  const lista: EscondidoSemEstoque[] = [];
  for (const p of r.produtos) if (!p.disponivel && !foraDoSite(p)) lista.push({ tipo: "produto", id: p.id, nome: p.nome, motivo: `sem estoque · ${p.categoria}` });
  for (const p of r.promocoes ?? []) {
    if (p.disponivel) continue;
    const tem = saldo.get(p.produto_id);
    lista.push({ tipo: "promocao", id: p.id, nome: `${p.nome} (${p.quantidade} por ${p.preco !== null ? moedaBR(p.preco) : "promoção"})`, motivo: tem === undefined ? `precisa de ${p.quantidade}` : `precisa de ${p.quantidade}, tem ${Math.max(tem, 0)}` });
  }
  for (const c of r.combos ?? []) {
    if (c.disponivel) continue;
    const app = combosApp.find((x) => x.id === c.id);
    const faltam = (app?.itens ?? []).filter((i) => (saldo.get(i.produto_id) ?? 0) < i.quantidade).map((i) => i.nome);
    lista.push({ tipo: "combo", id: c.id, nome: c.nome, motivo: faltam.length ? `falta: ${faltam.join(", ")}` : "falta produto do combo" });
  }
  return lista;
}

const moedaBR = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** true quando o produto é cerveja (pela categoria ou pelo nome). */
export function eCerveja(p: Pick<ProdutoSite, "nome" | "categoria">): boolean {
  const t = `${p.categoria ?? ""} ${p.nome ?? ""}`.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  return /\bcervej/.test(t);
}

/**
 * Cervejas que passam no slide do site (pedido do dono em 24/12: "o slide
 * fica passando as cervejas do site, com valor"). Só as que aparecem na
 * lista do site (com estoque, fora das categorias escondidas) e que têm
 * preço; na ordem em que vêm do banco.
 */
export function cervejasDoSlide(produtos: ProdutoSite[]): ProdutoSite[] {
  return produtos.filter((p) => p.disponivel && !foraDoSite(p) && eCerveja(p) && (p.preco !== null || p.preco_embalagem !== null));
}
