import { createElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Play, RefreshCw } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { Vitrine, type ArteVitrine } from "@/modules/promocoes/Vitrine";
import { CartaoGrupoTv } from "@/modules/deu-sede/components/CartaoGrupoTv";
import { gruposDaTv, intercalar, type GrupoTv } from "@/modules/deu-sede/domain/gruposTv";
import { cervejasDoSlide, type ProdutoSite, type RespostaSite } from "@/modules/deu-sede/domain/site";
import { slidesCervejas } from "@/pages/contato/slidesCervejas";
import { useTelaAcesa } from "@/modules/deu-sede/useTelaAcesa";

// ABA PLAY (pedido do dono em 24/12): "quando clicar a tela fica cheia, irei
// colocar pra rodar na TV os slides das cervejas e preços". Mostra as mesmas
// cervejas do slide do site (com estoque e com preço, do banco), em tela
// cheia e bem grandes. Os preços são lidos de novo a cada 5 minutos.
// Entre as cervejas passam os salgadinhos, bolachas, doces e balinhas, vários
// por slide (domain/gruposTv.ts).
// Para sair: tecla Esc (ou voltar do controle) ou um toque/clique na tela.

const ATUALIZAR_MS = 5 * 60_000;
const INTERVALO_SLIDE_MS = 6000;

type Estado = { tipo: "carregando" } | { tipo: "erro"; msg: string } | { tipo: "pronto"; dados: RespostaSite };

function useDadosSite() {
  const [estado, setEstado] = useState<Estado>({ tipo: "carregando" });
  const carregar = useCallback(async () => {
    try {
      if (!supabase) throw new Error("A aba Play só funciona com o banco on-line.");
      const { data, error } = await supabase.rpc("deusede_site_cliente");
      if (error) throw new Error(error.message);
      setEstado({ tipo: "pronto", dados: (data ?? { publicado: false }) as RespostaSite });
    } catch (e) {
      // se já tinha os preços, continua mostrando os últimos que vieram
      setEstado((atual) => (atual.tipo === "pronto" ? atual : { tipo: "erro", msg: (e as Error).message }));
    }
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  return { estado, carregar };
}

export function TvPlayPage() {
  const { estado, carregar } = useDadosSite();
  const [tocando, setTocando] = useState(false);

  const produtos = estado.tipo === "pronto" && estado.dados.publicado ? estado.dados.produtos : [];
  const mostrarPrecos = estado.tipo === "pronto" && estado.dados.publicado ? estado.dados.info.mostrar_precos : false;
  const grupos = estado.tipo === "pronto" && estado.dados.publicado && mostrarPrecos ? gruposDaTv(produtos, estado.dados.promocoes ?? []) : [];
  const cervejas = mostrarPrecos ? cervejasDoSlide(produtos).length : 0;
  const outros = grupos.reduce((t, g) => t + g.itens.length, 0);

  return (
    <div>
      <PageHeader title="Play na TV" description="Cervejas, salgadinhos e doces com o preço do app, em tela cheia, para passar na TV da loja." />
      <Card className="flex flex-col items-center gap-5 p-6 text-center sm:p-10">
        {estado.tipo === "carregando" && <Carregando texto="Buscando os produtos e os preços…" />}
        {estado.tipo === "erro" && <Aviso tom="erro">Não foi possível buscar os produtos: {estado.msg}</Aviso>}
        {estado.tipo === "pronto" && !estado.dados.publicado && (
          <Aviso tom="atencao">O site para clientes está desligado. Ligue em Site para clientes para os produtos aparecerem aqui.</Aviso>
        )}
        {estado.tipo === "pronto" && estado.dados.publicado && !mostrarPrecos && (
          <Aviso tom="atencao">O site está com "mostrar preços" desligado, então não há preços para passar na TV.</Aviso>
        )}
        {estado.tipo === "pronto" && (
          <p className="text-base text-texto-suave">
            {cervejas} {cervejas === 1 ? "cerveja" : "cervejas"} e {outros} salgadinhos, bolachas e doces (com estoque e preço, os mesmos do site).
          </p>
        )}
        <button
          type="button"
          disabled={cervejas + outros === 0}
          onClick={() => setTocando(true)}
          className="flex items-center gap-3 rounded-full bg-amarelo px-10 py-5 text-3xl font-black tracking-wider text-verde shadow-lg transition-transform hover:scale-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Play className="size-9 fill-current" aria-hidden /> Play
        </button>
        <p className="max-w-md text-sm text-texto-suave">
          A tela fica cheia e os slides passam sozinhos. Para sair, aperte Esc (ou voltar no controle) ou toque na tela.
        </p>
        <Button variant="contorno" size="sm" onClick={() => void carregar()}>
          <RefreshCw className="size-4" /> Atualizar preços
        </Button>
      </Card>
      {tocando && <TelaCheia produtos={produtos} grupos={grupos} mostrarPrecos={mostrarPrecos} aoAtualizar={carregar} aoSair={() => setTocando(false)} />}
    </div>
  );
}

function TelaCheia({
  produtos,
  grupos,
  mostrarPrecos,
  aoAtualizar,
  aoSair,
}: {
  produtos: ProdutoSite[];
  grupos: GrupoTv[];
  mostrarPrecos: boolean;
  aoAtualizar: () => Promise<void>;
  aoSair: () => void;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const slides = useMemo(
    () =>
      intercalar<ArteVitrine>(
        slidesCervejas(produtos, mostrarPrecos, true),
        grupos.map((g) => ({ id: g.id, rotulo: g.titulo, src: "", alt: g.titulo, conteudo: createElement(CartaoGrupoTv, { g }) })),
      ),
    [produtos, grupos, mostrarPrecos],
  );
  useTelaAcesa();

  // entra em tela cheia; se o navegador da TV não deixar, fica a tela por cima do app
  useEffect(() => {
    const el = caixa.current;
    let entrou = false;
    if (el?.requestFullscreen) {
      el.requestFullscreen()
        .then(() => (entrou = true))
        .catch(() => {});
    }
    const aoMudar = () => {
      if (!document.fullscreenElement && entrou) aoSair();
    };
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Backspace" || e.key === "GoBack" || e.key === "BrowserBack") aoSair();
    };
    document.addEventListener("fullscreenchange", aoMudar);
    window.addEventListener("keydown", aoTeclar);
    return () => {
      document.removeEventListener("fullscreenchange", aoMudar);
      window.removeEventListener("keydown", aoTeclar);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    };
  }, [aoSair]);

  // preços sempre atualizados enquanto passa na TV
  useEffect(() => {
    const t = setInterval(() => void aoAtualizar(), ATUALIZAR_MS);
    return () => clearInterval(t);
  }, [aoAtualizar]);

  return createPortal(
    <div
      ref={caixa}
      role="dialog"
      aria-modal="true"
      aria-label="Produtos e preços na TV: toque para sair"
      onClick={aoSair}
      className="fixed inset-0 z-[70] flex cursor-none flex-col items-center justify-center gap-[3dvh] overflow-hidden bg-[#001f07] bg-[radial-gradient(ellipse_at_50%_60%,rgba(240,180,60,0.25),transparent_65%)] p-[2dvh]"
    >
      <img src="/logo-deu-sede-horizontal.webp" alt="Distribuidora DEU SEDE!" className="h-[10dvh] w-auto" />
      <div className="pointer-events-none w-full">
        <Vitrine artes={slides} intervalo={INTERVALO_SLIDE_MS} tela semControles />
      </div>
    </div>,
    document.body,
  );
}
