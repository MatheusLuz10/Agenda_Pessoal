import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ScanBarcode, ShoppingCart } from "lucide-react";
import { Carrossel, type Slide } from "@/modules/promocoes/Carrossel";
import { ArteBaldeGelado, ArteKitChurrasco } from "@/modules/promocoes/artes";
import { CenaBrasa, DesenhoProduto, IconeChama } from "@/modules/braseiro/ilustracoes";
import "@/modules/braseiro/braseiro.css";

// Página inicial do app: banners de promoção do BRASEIRO e da DEU SEDE!
// passando sozinhos, e atalhos. (O Calendário saiu do app; os arquivos dele
// continuam em src/pages e src/contexts, sem uso.)
//
// PROMOÇÕES DE EXEMPLO: textos e preços para trocar pelas promoções reais.
// Para usar uma FOTO no lugar do desenho, ponha o arquivo em public/ e use
// `arte: <FotoPromocao src="/minha-foto.jpg" alt="…" />`.

type Marca = "braseiro" | "deusede";

interface Promocao {
  id: string;
  marca: Marca;
  titulo: ReactNode;
  rotulo: string;
  texto: string;
  preco: string;
  observacao?: string;
  link?: { to: string; rotulo: string };
  arte: ReactNode;
}

/** Foto real no banner (arquivo em public/). */
export function FotoPromocao({ src, alt }: { src: string; alt: string }) {
  return <img src={src} alt={alt} className="h-full max-h-80 w-full rounded-2xl object-cover" loading="lazy" />;
}

function Espetinhos() {
  return (
    <div className="relative mx-auto aspect-[4/3] w-full max-w-md">
      <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_50%_60%,rgba(255,106,19,0.45),transparent_65%)]" />
      <DesenhoProduto desenho="carne" className="absolute top-[12%] left-[4%] w-[92%] -rotate-12" />
      <DesenhoProduto desenho="frango" className="absolute top-[36%] left-[4%] w-[92%] rotate-3" />
      <DesenhoProduto desenho="linguica" className="absolute top-[58%] left-[4%] w-[92%] rotate-12" />
    </div>
  );
}

function EspetinhoComCerveja() {
  return (
    <div className="relative mx-auto flex aspect-[4/3] w-full max-w-md items-center">
      <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_50%_60%,rgba(215,38,30,0.4),transparent_65%)]" />
      <DesenhoProduto desenho="carne" className="relative w-[70%] -rotate-12" />
      <DesenhoProduto desenho="lata-cerveja" className="relative -ml-[30%] w-[60%] scale-150" />
    </div>
  );
}

const PROMOCOES: Promocao[] = [
  {
    id: "combo-galera",
    marca: "braseiro",
    rotulo: "Combo Galera do Braseiro",
    titulo: (
      <>
        Combo <span className="text-[#d7261e]">Galera</span>
      </>
    ),
    texto: "12 espetinhos + 2 acompanhamentos + 4 latas geladas",
    preco: "R$ 129,00",
    link: { to: "/braseiro", rotulo: "Ver no Braseiro" },
    arte: <CenaBrasa semFundo className="h-auto w-full max-w-lg" />,
  },
  {
    id: "cerveja-gelada",
    marca: "deusede",
    rotulo: "Cerveja gelada na DEU SEDE!",
    titulo: (
      <>
        Cerveja <span className="text-[#f0b43c]">trincando</span>
      </>
    ),
    texto: "Pack com 12 latas, direto do freezer",
    preco: "a partir de R$ 39,90",
    arte: <ArteBaldeGelado className="h-auto w-full max-w-md" />,
  },
  {
    id: "terca-espetinho",
    marca: "braseiro",
    rotulo: "Terça do Espetinho",
    titulo: (
      <>
        Terça do <span className="text-[#d7261e]">Espetinho</span>
      </>
    ),
    texto: "Na compra de 2 espetinhos, o 3º sai pela metade do preço",
    preco: "3º espeto 50% OFF",
    observacao: "Toda terça-feira",
    link: { to: "/braseiro", rotulo: "Ver cardápio" },
    arte: <Espetinhos />,
  },
  {
    id: "kit-churrasco",
    marca: "deusede",
    rotulo: "Kit Churrasco da DEU SEDE!",
    titulo: (
      <>
        Kit <span className="text-[#f0b43c]">Churrasco</span>
      </>
    ),
    texto: "Carvão 5 kg + pack de 12 latas + gelo",
    preco: "R$ 79,90",
    arte: <ArteKitChurrasco className="h-auto w-full max-w-md" />,
  },
  {
    id: "churrasquinho-gelada",
    marca: "braseiro",
    rotulo: "Churrasquinho com gelada",
    titulo: (
      <>
        Churrasquinho <span className="text-[#ffb000]">+ gelada</span>
      </>
    ),
    texto: "Espetinho de carne + cerveja lata",
    preco: "R$ 13,00",
    link: { to: "/braseiro", rotulo: "Pedir no Braseiro" },
    arte: <EspetinhoComCerveja />,
  },
];

const TEMA: Record<Marca, { fundo: string; texto: string; suave: string; preco: string; botao: string }> = {
  braseiro: {
    fundo: "bg-[#0b0b0c] bg-[radial-gradient(ellipse_at_80%_70%,rgba(215,38,30,0.35),transparent_60%)]",
    texto: "text-[#f5f1ea]",
    suave: "text-[#b8b1a8]",
    preco: "text-[#ffb000]",
    botao: "bg-[#d7261e] text-white hover:bg-[#9e1510]",
  },
  deusede: {
    fundo: "bg-[#001f07] bg-[radial-gradient(ellipse_at_80%_70%,rgba(240,180,60,0.28),transparent_60%)]",
    texto: "text-[#f5f1ea]",
    suave: "text-[#d9d2bf]",
    preco: "text-[#f0b43c]",
    botao: "bg-[#f0b43c] text-[#001f07] hover:bg-[#e2a31a]",
  },
};

function MarcaBanner({ marca }: { marca: Marca }) {
  if (marca === "braseiro")
    return (
      <span className="flex items-center gap-2">
        <IconeChama className="h-7 w-6" />
        <span className="text-lg font-black tracking-[0.25em] text-[#d7261e]">BRASEIRO</span>
      </span>
    );
  return <img src="/logo-deu-sede-horizontal.webp" alt="Distribuidora DEU SEDE!" className="h-9 w-auto" />;
}

function Banner({ p }: { p: Promocao }) {
  const t = TEMA[p.marca];
  return (
    <div className={`grid grid-cols-1 items-center gap-2 p-5 sm:p-10 md:min-h-[360px] md:grid-cols-[1.05fr_1fr] ${t.fundo}`}>
      <div className="order-2 md:order-1">
        <MarcaBanner marca={p.marca} />
        <p className={`mt-2 text-[1.7rem] leading-tight font-black sm:mt-3 sm:text-5xl ${t.texto}`}>{p.titulo}</p>
        <p className={`mt-1.5 text-sm sm:mt-2 sm:text-lg ${t.suave}`}>{p.texto}</p>
        <p className={`mt-2 text-xl font-black sm:mt-3 sm:text-3xl ${t.preco}`}>{p.preco}</p>
        {p.observacao && <p className={`text-sm ${t.suave}`}>{p.observacao}</p>}
        {p.link && (
          <Link to={p.link.to} className={`mt-4 inline-flex h-11 items-center gap-2 rounded-xl px-5 text-sm font-bold ${t.botao}`}>
            {p.link.rotulo} <ArrowRight className="size-4" />
          </Link>
        )}
      </div>
      <div className="order-1 flex h-36 items-center justify-center sm:h-48 md:order-2 md:h-auto [&>*]:max-h-full [&>*]:w-auto md:[&>*]:w-full">{p.arte}</div>
    </div>
  );
}

export function InicioPage() {
  const slides: Slide[] = PROMOCOES.map((p) => ({ id: p.id, rotulo: p.rotulo, conteudo: <Banner p={p} /> }));
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-verde sm:text-3xl">Promoções</h1>
        <p className="mt-1 text-sm text-texto-suave">Braseiro e DEU SEDE! · promoções de exemplo</p>
      </div>
      <Carrossel slides={slides} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Link to="/braseiro" className="flex items-center gap-3 rounded-2xl bg-[#0b0b0c] p-4 text-white transition-transform hover:-translate-y-0.5">
          <IconeChama className="h-10 w-8 shrink-0" />
          <span>
            <span className="block font-black tracking-[0.2em] text-[#d7261e]">BRASEIRO</span>
            <span className="text-sm text-[#b8b1a8]">Espetinhos na brasa</span>
          </span>
        </Link>
        <Link to="/pdv" className="flex items-center gap-3 rounded-2xl border border-linha bg-superficie p-4 transition-transform hover:-translate-y-0.5">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amarelo text-verde">
            <ScanBarcode className="size-5" />
          </span>
          <span>
            <span className="block font-bold text-verde">PDV</span>
            <span className="text-sm text-texto-suave">Vender no balcão</span>
          </span>
        </Link>
        <Link to="/deu-sede" className="flex items-center gap-3 rounded-2xl border border-linha bg-superficie p-4 transition-transform hover:-translate-y-0.5">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-verde text-creme">
            <ShoppingCart className="size-5" />
          </span>
          <span>
            <span className="block font-bold text-verde">ADM - DEU SEDE!</span>
            <span className="text-sm text-texto-suave">Compras, estoque e financeiro</span>
          </span>
        </Link>
      </div>
    </div>
  );
}
