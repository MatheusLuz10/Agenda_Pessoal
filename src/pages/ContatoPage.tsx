import { useEffect, useMemo, useState } from "react";
import { AtSign, Clock, MapPin, MessageCircle, Phone, Search } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { agruparProdutosSite, linkMapa, linkWhatsapp, mensagemValor, type InfoSite, type ProdutoSite, type RespostaSite } from "@/modules/deu-sede/domain/site";
import { descreverEmbalagem, moeda } from "@/modules/deu-sede/domain/formatos";
import { cn } from "@/lib/utils";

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

  if (erro) return <Tela><p className="text-center text-texto-suave">Não foi possível abrir a página agora. Tente de novo em instantes.</p></Tela>;
  if (!dados) return <Tela><p className="text-center text-texto-suave">Carregando…</p></Tela>;
  if (!dados.publicado) return <Tela><p className="text-center text-lg font-semibold text-verde">Página em construção. Volte em breve!</p></Tela>;
  return <Site info={dados.info} produtos={dados.produtos} />;
}

function Tela({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-fundo p-6">
      <img src="/logo-deu-sede.webp" alt="DEU SEDE!" className="h-24 w-auto" />
      {children}
    </div>
  );
}

function Site({ info, produtos }: { info: InfoSite; produtos: ProdutoSite[] }) {
  const [busca, setBusca] = useState("");
  const [categoria, setCategoria] = useState<string | null>(null);
  const grupos = useMemo(() => agruparProdutosSite(produtos, busca), [produtos, busca]);
  const categorias = useMemo(() => agruparProdutosSite(produtos).map((g) => g.categoria), [produtos]);
  const visiveis = categoria ? grupos.filter((g) => g.categoria === categoria) : grupos;
  const zap = linkWhatsapp(info.whatsapp, `Olá! Vim pelo site da ${info.nome}.`);
  const mapa = linkMapa(info);
  const insta = info.instagram ? `https://instagram.com/${info.instagram}` : "";

  return (
    <div className="min-h-dvh bg-fundo text-texto">
      {/* ---------- topo ---------- */}
      <header className="bg-verde text-creme">
        <div className="mx-auto flex max-w-5xl flex-col items-center gap-4 px-4 py-10 text-center sm:py-14">
          <img src="/logo-deu-sede.webp" alt={info.nome} className="h-24 w-auto sm:h-28" />
          <h1 className="text-3xl font-black tracking-tight sm:text-5xl">{info.nome}</h1>
          {info.slogan && <p className="max-w-xl text-base text-creme/85 sm:text-lg">{info.slogan}</p>}
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            {zap && (
              <a href={zap} target="_blank" rel="noopener noreferrer" className="inline-flex h-12 items-center gap-2 rounded-xl bg-amarelo px-5 font-bold text-verde shadow-sm hover:brightness-95">
                <MessageCircle className="size-5" /> Chamar no WhatsApp
              </a>
            )}
            {info.telefone && (
              <a href={`tel:${info.telefone.replace(/[^\d+]/g, "")}`} className="inline-flex h-12 items-center gap-2 rounded-xl border border-creme/40 px-5 font-semibold hover:bg-creme/10">
                <Phone className="size-5" /> Ligar
              </a>
            )}
            {mapa && (
              <a href={mapa} target="_blank" rel="noopener noreferrer" className="inline-flex h-12 items-center gap-2 rounded-xl border border-creme/40 px-5 font-semibold hover:bg-creme/10">
                <MapPin className="size-5" /> Como chegar
              </a>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-5xl gap-8 px-4 py-8 sm:py-10">
        {/* ---------- contato ---------- */}
        <section aria-label="Contato" className="grid gap-3 sm:grid-cols-3">
          {info.endereco && (
            <CartaoInfo icone={<MapPin className="size-5" />} titulo="Endereço" link={mapa}>
              {info.endereco}
            </CartaoInfo>
          )}
          {info.horario && (
            <CartaoInfo icone={<Clock className="size-5" />} titulo="Horário">
              {info.horario}
            </CartaoInfo>
          )}
          {(info.whatsapp || info.telefone || insta) && (
            <CartaoInfo icone={<MessageCircle className="size-5" />} titulo="Fale com a gente">
              <span className="grid gap-1">
                {info.whatsapp && zap && (
                  <a href={zap} target="_blank" rel="noopener noreferrer" className="font-semibold text-verde underline">
                    WhatsApp
                  </a>
                )}
                {info.telefone && <a href={`tel:${info.telefone.replace(/[^\d+]/g, "")}`} className="text-verde underline">{info.telefone}</a>}
                {insta && (
                  <a href={insta} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-verde underline">
                    <AtSign className="size-4" /> {info.instagram}
                  </a>
                )}
              </span>
            </CartaoInfo>
          )}
        </section>

        {info.sobre && (
          <section aria-labelledby="sobre" className="rounded-2xl border border-linha bg-superficie p-5 sm:p-6">
            <h2 id="sobre" className="mb-2 text-xl font-bold text-verde">Quem somos</h2>
            <p className="whitespace-pre-line text-texto-suave">{info.sobre}</p>
          </section>
        )}

        {/* ---------- produtos ---------- */}
        {info.mostrar_produtos && produtos.length > 0 && (
          <section aria-labelledby="produtos" className="grid gap-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 id="produtos" className="text-2xl font-bold text-verde">Nossos produtos</h2>
                {!info.mostrar_precos && <p className="text-sm text-texto-suave">Toque em “Solicitar valor” e a gente responde no WhatsApp.</p>}
              </div>
              <label className="relative sm:w-72">
                <span className="sr-only">Procurar produto</span>
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-texto-suave" />
                <input
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Procurar produto"
                  className="h-11 w-full rounded-xl border border-linha bg-superficie pr-3 pl-9 text-base outline-none focus:border-verde"
                />
              </label>
            </div>
            {categorias.length > 1 && (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Categorias">
                {[null, ...categorias].map((c) => (
                  <button
                    key={c ?? "todas"}
                    type="button"
                    aria-pressed={categoria === c}
                    onClick={() => setCategoria(c)}
                    className={cn("h-9 rounded-full border px-4 text-sm font-medium", categoria === c ? "border-verde bg-verde text-creme" : "border-linha bg-superficie text-verde hover:bg-offwhite")}
                  >
                    {c ?? "Todas"}
                  </button>
                ))}
              </div>
            )}
            {visiveis.length === 0 && <p className="text-texto-suave">Nenhum produto encontrado.</p>}
            {visiveis.map((g) => (
              <div key={g.categoria} className="grid gap-2">
                <h3 className="text-sm font-bold tracking-wider text-marrom uppercase">{g.categoria}</h3>
                <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {g.produtos.map((p) => (
                    <ItemProduto key={p.id} p={p} info={info} />
                  ))}
                </ul>
              </div>
            ))}
          </section>
        )}
      </main>

      <footer className="border-t border-linha bg-superficie">
        <div className="mx-auto grid max-w-5xl gap-1 px-4 py-6 text-center text-xs text-texto-suave">
          <p className="font-semibold">Venda de bebidas alcoólicas proibida para menores de 18 anos. Beba com moderação.</p>
          {info.mostrar_precos && <p>Preços sujeitos a alteração sem aviso.</p>}
          <p>© {new Date().getFullYear()} {info.nome}</p>
        </div>
      </footer>
    </div>
  );
}

function CartaoInfo({ icone, titulo, link, children }: { icone: React.ReactNode; titulo: string; link?: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 rounded-2xl border border-linha bg-superficie p-4">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amarelo/25 text-verde">{icone}</span>
      <div className="min-w-0 text-sm">
        <p className="font-bold text-verde">{titulo}</p>
        {link ? (
          <a href={link} target="_blank" rel="noopener noreferrer" className="whitespace-pre-line text-texto-suave underline">
            {children}
          </a>
        ) : (
          <div className="whitespace-pre-line text-texto-suave">{children}</div>
        )}
      </div>
    </div>
  );
}

function ItemProduto({ p, info }: { p: ProdutoSite; info: InfoSite }) {
  const temPreco = info.mostrar_precos && (p.preco !== null || p.preco_embalagem !== null);
  const pedir = linkWhatsapp(info.whatsapp, mensagemValor(p.nome));
  return (
    <li className="flex items-center justify-between gap-3 rounded-xl border border-linha bg-superficie p-3">
      <div className="min-w-0">
        <p className="font-semibold leading-tight text-verde">{p.nome}</p>
        {!p.disponivel && <p className="text-xs font-medium text-perigo">Em falta no momento</p>}
      </div>
      {temPreco ? (
        <div className="shrink-0 text-right">
          {p.preco !== null && <p className="text-lg font-black text-verde tabular-nums">{moeda(p.preco)}</p>}
          {p.preco_embalagem !== null && p.unidades_por_embalagem > 1 && (
            <p className="text-xs text-texto-suave tabular-nums">
              {descreverEmbalagem(p.tipo_embalagem as Parameters<typeof descreverEmbalagem>[0], p.unidades_por_embalagem)}: {moeda(p.preco_embalagem)}
            </p>
          )}
        </div>
      ) : pedir ? (
        <a href={pedir} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-verde px-3 text-sm font-semibold text-creme hover:opacity-90">
          <MessageCircle className="size-4" /> Solicitar valor
        </a>
      ) : (
        <span className="shrink-0 text-xs text-texto-suave">Consulte</span>
      )}
    </li>
  );
}
