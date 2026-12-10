// SITE PARA OS CLIENTES (0081): página de contato pública em /contato.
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
}

export type RespostaSite = { publicado: false } | { publicado: true; info: InfoSite; produtos: ProdutoSite[] };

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

/** Agrupa os produtos por categoria (na ordem que vieram do banco) e filtra pela busca. */
export function agruparProdutosSite(produtos: ProdutoSite[], busca = ""): { categoria: string; produtos: ProdutoSite[] }[] {
  const b = busca
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
  const grupos = new Map<string, ProdutoSite[]>();
  for (const p of produtos) {
    const nome = `${p.nome} ${p.categoria}`.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
    if (b && !b.split(/\s+/).every((t) => nome.includes(t))) continue;
    grupos.set(p.categoria, [...(grupos.get(p.categoria) ?? []), p]);
  }
  return [...grupos].map(([categoria, ps]) => ({ categoria, produtos: ps }));
}
