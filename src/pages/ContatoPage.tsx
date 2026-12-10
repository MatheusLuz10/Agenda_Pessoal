import { useEffect, useMemo, useState } from "react";
import { AtSign, Clock, GlassWater, MapPin, MessageCircle, Phone, Search } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { agruparProdutosSite, infoProduto, linkMapa, linkWhatsapp, mensagemValor, type InfoSite, type ProdutoSite, type RespostaSite } from "@/modules/deu-sede/domain/site";
import { descreverEmbalagem, moeda } from "@/modules/deu-sede/domain/formatos";
import { cn } from "@/lib/utils";
import { urlFotoSite } from "@/modules/deu-sede/data/siteFotos";
import { Vitrine } from "@/modules/promocoes/Vitrine";
import { ARTES_DEU_SEDE } from "@/modules/promocoes/artesDeuSede";

// SITE PARA OS CLIENTES (0081): página pública (sem login) em /contato.
// Os dados vêm de public.deusede_site_cliente(); o ADM edita em
// DEU SEDE! → Site para clientes. Sem preço, cada produto tem o botão
// "Solicitar valor" (abre o WhatsApp com a mensagem pronta).

export function ContatoPage() {
  const [dados, setDados] = useState<RespostaSite | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        if (!supabase) throw new Error("O site só funciona com o banco on-line.");
        const { data, error } = await supabase.rpc("deusede_site_cliente");
        if (error) throw new Error(error.message);
        if (vivo) setDados((data ?? { publicado: false }) as RespostaSite);
      } catch (e) {
        if (vivo) setErro((e as Error).message);
      }
    })();
    return () => {
      vivo = false;
    };
  }, []);

  useEffect(() => {
    if (dados?.publicado) document.title = `${dados.info.nome} · Contato`;
  }, [dados]);

  if (erro) return <Tela><p className="text-center text-creme/85">Não foi possível abrir a página agora. Tente de novo em instantes.</p></Tela>;
  if (!dados) return <Tela><p className="text-center text-creme/85">Carregando…</p></Tela>;
  if (!dados.publicado) return <Tela><p className="text-center text-lg font-semibold">Página em construção. Volte em breve!</p></Tela>;
  return <Site info={dados.info} produtos={dados.produtos} />;
}

function Tela({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-verde p-6 text-creme">
      <img src="/logo-deu-sede.webp" alt="DEU SEDE!" className="h-24 w-auto" />
      {children}
    </div>
  );
}

// Feita para o CELULAR: uma coluna só (no computador fica no meio, do
// tamanho de um celular), botões grandes para o dedo, busca e categorias
// grudadas no topo da lista e o WhatsApp sempre à mão embaixo.
function Site({ info, produtos }: { info: InfoSite; produtos: ProdutoSite[] }) {
  const [busca, setBusca] = useState("");
  const [categoria, setCategoria] = useState<string | null>(null);
  const grupos = useMemo(() => agruparProdutosSite(produtos, busca), [produtos, busca]);
  const categorias = useMemo(() => agruparProdutosSite(produtos).map((g) => g.categoria), [produtos]);
  const visiveis = categoria ? grupos.filter((g) => g.categoria === categoria) : grupos;
  const zap = linkWhatsapp(info.whatsapp, `Olá! Vim pelo site da ${info.nome}.`);
  const tel = info.telefone ? `tel:${info.telefone.replace(/[^\d+]/g, "")}` : "";
  const mapa = linkMapa(info);
  const insta = info.instagram ? `https://instagram.com/${info.instagram}` : "";
  const atalhos = [
    zap && { href: zap, rotulo: "WhatsApp", icone: <MessageCircle className="size-6" />, fora: true },
    tel && { href: tel, rotulo: "Ligar", icone: <Phone className="size-6" />, fora: false },
    mapa && { href: mapa, rotulo: "Mapa", icone: <MapPin className="size-6" />, fora: true },
    insta && { href: insta, rotulo: "Instagram", icone: <AtSign className="size-6" />, fora: true },
  ].filter(Boolean) as { href: string; rotulo: string; icone: React.ReactNode; fora: boolean }[];

  return (
    <div className="min-h-dvh bg-[#0f1712]">
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-fundo text-texto shadow-2xl">
        {/* ---------- topo ---------- */}
        <header className="bg-verde px-5 pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-6 text-center text-creme">
          <img src="/logo-deu-sede.webp" alt={info.nome} className="mx-auto h-20 w-auto" />
          <h1 className="sr-only">{info.nome}</h1>
          {info.slogan && <p className="mt-3 text-base text-creme/90">{info.slogan}</p>}
          {info.horario && (
            <p className="mx-auto mt-3 inline-flex items-center gap-1.5 rounded-full bg-creme/10 px-3 py-1 text-sm">
              <Clock className="size-4" /> {info.horario}
            </p>
          )}
        </header>

        {/* ---------- atalhos: botões grandes para o dedo ---------- */}
        {atalhos.length > 0 && (
          <nav aria-label="Contato" className={cn("-mt-px grid gap-2 bg-verde px-4 pb-5", atalhos.length >= 4 ? "grid-cols-4" : atalhos.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
            {atalhos.map((a) => (
              <a
                key={a.rotulo}
                href={a.href}
                {...(a.fora ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                className="flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-2xl bg-creme/10 px-1 text-xs font-semibold text-creme active:bg-creme/20"
              >
                <span className="flex size-10 items-center justify-center rounded-full bg-amarelo text-verde">{a.icone}</span>
                {a.rotulo}
              </a>
            ))}
          </nav>
        )}

        <main className="flex flex-1 flex-col gap-5 px-4 py-5 pb-28">
          {info.endereco && (
            <a href={mapa || undefined} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-2xl border border-linha bg-superficie p-4 active:bg-offwhite">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amarelo/25 text-verde">
                <MapPin className="size-5" />
              </span>
              <span className="min-w-0 text-sm">
                <span className="block font-bold text-verde">Endereço</span>
                <span className="block text-texto-suave">{info.endereco}</span>
              </span>
            </a>
          )}

          {/* promoções: a mesma vitrine do Início do app */}
          <section aria-labelledby="promocoes" className="-mx-4 flex flex-col gap-2">
            <h2 id="promocoes" className="px-4 text-2xl font-bold text-verde">Promoções</h2>
            <Vitrine artes={ARTES_DEU_SEDE} celular />
          </section>

          {/* ---------- produtos ---------- */}
          {info.mostrar_produtos && produtos.length > 0 && (
            <section aria-labelledby="produtos" className="flex flex-col gap-3">
              <div>
                <h2 id="produtos" className="text-2xl font-bold text-verde">Nossos produtos</h2>
                {!info.mostrar_precos && <p className="text-sm text-texto-suave">Toque em “Solicitar valor” e a gente responde no WhatsApp.</p>}
              </div>
              {/* busca e categorias grudam no topo enquanto desce a lista */}
              <div className="sticky top-0 z-10 -mx-4 flex flex-col gap-2 bg-fundo/95 px-4 pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-2 backdrop-blur">
                <label className="relative">
                  <span className="sr-only">Procurar produto</span>
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-texto-suave" />
                  <input
                    type="search"
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                    placeholder="Procurar produto"
                    enterKeyHint="search"
                    className="h-12 w-full rounded-xl border border-linha bg-superficie pr-3 pl-10 text-base outline-none focus:border-verde"
                  />
                </label>
                {categorias.length > 1 && (
                  <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Categorias">
                    {[null, ...categorias].map((c) => (
                      <button
                        key={c ?? "todas"}
                        type="button"
                        aria-pressed={categoria === c}
                        onClick={() => setCategoria(c)}
                        className={cn("h-10 shrink-0 rounded-full border px-4 text-sm font-medium whitespace-nowrap", categoria === c ? "border-verde bg-verde text-creme" : "border-linha bg-superficie text-verde")}
                      >
                        {c ?? "Todas"}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {visiveis.length === 0 && <p className="py-6 text-center text-texto-suave">Nenhum produto encontrado.</p>}
              {visiveis.map((g) => (
                <div key={g.categoria} className="flex flex-col gap-2">
                  <h3 className="text-xs font-bold tracking-wider text-marrom uppercase">{g.categoria}</h3>
                  <ul className="divide-y divide-linha overflow-hidden rounded-2xl border border-linha bg-superficie">
                    {g.produtos.map((p) => (
                      <ItemProduto key={p.id} p={p} info={info} />
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          )}

          <footer className="mt-auto pt-4 text-center text-xs text-texto-suave">
            <p className="font-semibold">Venda de bebidas alcoólicas proibida para menores de 18 anos. Beba com moderação.</p>
            {info.mostrar_precos && <p className="mt-1">Preços sujeitos a alteração sem aviso.</p>}
            <p className="mt-1">© {new Date().getFullYear()} {info.nome}</p>
          </footer>
        </main>

        {/* ---------- WhatsApp sempre à mão ---------- */}
        {zap && (
          <div className="fixed inset-x-0 bottom-0 z-20 mx-auto w-full max-w-md bg-gradient-to-t from-fundo via-fundo/95 to-transparent px-4 pt-4 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">
            <a href={zap} target="_blank" rel="noopener noreferrer" className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-amarelo text-lg font-bold text-verde shadow-lg active:brightness-95">
              <MessageCircle className="size-6" /> Chamar no WhatsApp
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

function ItemProduto({ p, info }: { p: ProdutoSite; info: InfoSite }) {
  const temPreco = info.mostrar_precos && (p.preco !== null || p.preco_embalagem !== null);
  const pedir = linkWhatsapp(info.whatsapp, mensagemValor(p.nome));
  const foto = urlFotoSite(p.foto);
  const embalagem = p.unidades_por_embalagem > 1 ? descreverEmbalagem(p.tipo_embalagem as Parameters<typeof descreverEmbalagem>[0], p.unidades_por_embalagem) : "";
  const detalhes = infoProduto(p, embalagem);
  return (
    <li className="flex gap-3 p-3">
      {/* foto do produto (ou um desenho, se ainda não tem) */}
      <span className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-linha bg-white">
        {foto ? (
          <img src={foto} alt={p.nome} loading="lazy" decoding="async" className="size-full object-contain" />
        ) : (
          <GlassWater className="size-8 text-linha" aria-hidden />
        )}
      </span>
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[15px] leading-tight font-semibold text-verde">{p.nome}</p>
          {detalhes && <p className="mt-0.5 text-xs text-texto-suave">{detalhes}</p>}
          {p.info && <p className="mt-0.5 text-xs text-texto-suave">{p.info}</p>}
          {!p.disponivel && <p className="mt-0.5 text-xs font-medium text-perigo">Em falta no momento</p>}
        </div>
        {temPreco ? (
          <div className="flex flex-wrap items-baseline gap-x-2">
            {p.preco !== null && <span className="text-lg font-black text-verde tabular-nums">{moeda(p.preco)}</span>}
            {p.preco_embalagem !== null && p.unidades_por_embalagem > 1 && (
              <span className="text-xs text-texto-suave tabular-nums">
                {embalagem}: {moeda(p.preco_embalagem)}
              </span>
            )}
          </div>
        ) : pedir ? (
          <a
            href={pedir}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Solicitar valor de ${p.nome}`}
            className="inline-flex h-10 items-center gap-1.5 self-start rounded-xl bg-verde px-3 text-sm font-semibold text-creme active:opacity-90"
          >
            <MessageCircle className="size-4" /> Solicitar valor
          </a>
        ) : (
          <span className="text-xs text-texto-suave">Consulte</span>
        )}
      </div>
    </li>
  );
}
