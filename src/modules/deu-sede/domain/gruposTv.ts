import { normalizarBusca } from "@/modules/deu-sede/domain/formatos";
import { foraDoSite, type ProdutoSite } from "@/modules/deu-sede/domain/site";

// SLIDES DE SALGADINHO, BOLACHA E DOCE NA TV (pedido do dono em 24/12):
// vários produtos no mesmo slide, separados por marca ou tipo, com foto e o
// preço do app. Produto novo entra sozinho se o nome combinar com o grupo.

export interface ItemTv {
  id: string;
  nome: string;
  detalhe: string;
  foto: string | null;
  preco: number;
  /** promoção ligada: "3 por R$ 1,00" */
  promocao: { quantidade: number; preco: number } | null;
}
export interface GrupoTv {
  id: string;
  titulo: string;
  itens: ItemTv[];
}

/** O primeiro grupo que combinar fica com o produto. */
const GRUPOS: { id: string; titulo: string; combina: (nome: string, categoria: string) => boolean }[] = [
  { id: "batatas", titulo: "Batatas", combina: (n) => /\b(refinada|crony)\b/.test(n) },
  { id: "mikao", titulo: "Mikão", combina: (n) => /\bmikao\b/.test(n) },
  { id: "bolachas", titulo: "Bolachas", combina: (n) => /\b(biscoito|bisc|bolacha|cookie)\b/.test(n) },
  { id: "doces", titulo: "Doces", combina: (n) => /\b(prestigio|kitkat|serenata|bombom|chocolate|pacoca|goiabada|trento|wafer|pe de moleque)\b/.test(n) },
  { id: "chicletes", titulo: "Chicletes, pirulitos e balinhas", combina: (n, c) => /chiclete/.test(c) || /\b(chiclete|bala|balinha|pirulito|jujuba)\b/.test(n) },
  { id: "salgadinhos", titulo: "Salgadinhos", combina: (n, c) => /salgadinho/.test(c) || /\bsalgadinho\b/.test(n) },
];
// "Licor de chocolate" e "dose" são bebida, não doce
const BEBIDA = /\b(licor|dose|vodka|whisky|cerveja|bebida|agua|achocolatado|gin|combo|isotonico)\b/;

const MAX_POR_SLIDE = 6;
const ACENTOS: [RegExp, string][] = [
  [/\bMikao\b/gi, "Mikão"],
  [/\bRequeijao\b/gi, "Requeijão"],
  [/\bPrestigio\b/gi, "Prestígio"],
  [/\bChoc\b/gi, "Chocolate"],
  [/\bBisc\b/gi, "Biscoito"],
  [/\bAngr\b/gi, ""],
  [/\bCroc Tradicional\b/gi, "Crocante"],
  [/\bBiscoito (?=Recheado)/gi, ""],
  [/\bfreegell/g, "Freegell"],
];

/** "Bat Lisa Refinada Frango 24x40g" -> { nome: "Refinada Frango", detalhe: "40g" } */
export function nomeParaTv(nome: string): { nome: string; detalhe: string } {
  let n = ` ${nome} `;
  let detalhe = "";
  // tamanho: "24x40g", "1x30x33g", "40g" (a quantidade da caixa não interessa ao cliente)
  n = n.replace(/\s(?:\d+x)*(\d+(?:,\d+)?)\s?(g|ml)\b/i, (_, v: string, u: string) => {
    detalhe = Number(v.replace(",", ".")) >= 500 && /x/i.test(nome) ? "" : `${v}${u.toLowerCase()}`;
    return " ";
  });
  n = n.replace(/\s\d+cx\b/gi, " ").replace(/^\s*(salg milho|salgadinho|bat lisa|bat ond|doce)\s/i, " ");
  for (const [de, para] of ACENTOS) n = n.replace(de, para);
  return { nome: n.replace(/\s+/g, " ").trim(), detalhe };
}

export function gruposDaTv(produtos: ProdutoSite[], promocoes: { produto_id: string; quantidade: number; preco: number | null; disponivel?: boolean }[] = []): GrupoTv[] {
  const promo = new Map(promocoes.filter((p) => p.disponivel !== false && p.preco !== null).map((p) => [p.produto_id, { quantidade: Number(p.quantidade), preco: Number(p.preco) }]));
  const achados = new Map<string, ItemTv[]>();
  for (const p of produtos) {
    if (!p.disponivel || p.preco === null || foraDoSite(p)) continue;
    const nome = normalizarBusca(p.nome);
    if (BEBIDA.test(nome)) continue;
    const g = GRUPOS.find((x) => x.combina(nome, normalizarBusca(p.categoria)));
    if (!g) continue;
    const item = { id: p.id, ...nomeParaTv(p.nome), foto: p.foto ?? null, preco: Number(p.preco), promocao: promo.get(p.id) ?? null };
    achados.set(g.id, [...(achados.get(g.id) ?? []), item]);
  }
  return GRUPOS.flatMap((g) => {
    const itens = (achados.get(g.id) ?? []).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    const partes = Math.ceil(itens.length / MAX_POR_SLIDE);
    const porSlide = Math.ceil(itens.length / Math.max(1, partes));
    return Array.from({ length: partes }, (_, i) => ({ id: `${g.id}-${i}`, titulo: g.titulo, itens: itens.slice(i * porSlide, (i + 1) * porSlide) }));
  });
}

/** Espalha os grupos entre as cervejas, para não ficarem todos no final. */
export function intercalar<T>(principais: T[], extras: T[]): T[] {
  if (!extras.length || !principais.length) return [...principais, ...extras];
  const passo = principais.length / extras.length;
  const r: T[] = [];
  let e = 0;
  principais.forEach((p, i) => {
    r.push(p);
    while (e < extras.length && i + 1 >= Math.round((e + 1) * passo)) r.push(extras[e++]);
  });
  return [...r, ...extras.slice(e)];
}
