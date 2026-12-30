import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AtSign,
  Bike,
  Check,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Clock,
  GlassWater,
  LayoutGrid,
  List,
  LogOut,
  MoreVertical,
  PackageSearch,
  Phone,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabaseClient";
import {
  agruparCombosSite,
  agruparProdutosSite,
  combosDaBusca,
  promocoesDaBusca,
  economiaPromocao,
  foraDoSite,
  infoProduto,
  itensComQuantidade,
  linkWhatsapp,
  mensagemPromocao,
  mensagemValor,
  promocaoForaDoSite,
  textoItensCombo,
  type ComboSite,
  type InfoSite,
  type ProdutoSite,
  type PromocaoSite,
  type RespostaSite,
  rotuloCategoria,
} from "@/modules/deu-sede/domain/site";
import { descreverEmbalagem, moeda } from "@/modules/deu-sede/domain/formatos";
import { cn } from "@/lib/utils";
import { urlFotoSite } from "@/modules/deu-sede/data/siteFotos";
import { FotoProduto } from "@/pages/contato/FotoProduto";
import { Vitrine } from "@/modules/promocoes/Vitrine";
import { ARTES_DEU_SEDE } from "@/modules/promocoes/artesDeuSede";
import { slidesCervejas } from "@/pages/contato/slidesCervejas";
import { IconeWhatsapp } from "@/pages/contato/estilo";
import { MeusPontos } from "@/pages/contato/Pontos";
import {
  AcompanharPedido,
  AvisoForaDoHorario,
  BarraPedido,
  BotaoAdicionar,
  BotaoCarrinho,
  SeloConsumoNoLocal,
  TelaPedido,
} from "@/pages/contato/Pedido";
import { guardar, ler, useAgendamento, useCarrinho, useEntrega, type Carrinho } from "@/pages/contato/usePedido";
import { registrarAcesso } from "@/lib/registrarAcesso";
import { PesquisaAoSair } from "@/pages/contato/Pesquisa";
import { acessoDoCliente, clienteEntrou, sairDoSite } from "@/pages/contato/sessaoCliente";
import { PerguntaIdade } from "@/pages/contato/Idade";
import { lerMaiorDeIdade } from "@/pages/contato/idade18";
import { OndeEstamos } from "@/pages/contato/OndeEstamos";
import { montarEstoque } from "@/modules/deu-sede/domain/estoqueSite";
import { TEXTO_HORARIO_ENTREGA } from "@/modules/deu-sede/domain/horarioPedidos";
import { soConsumoNoLocal } from "@/modules/deu-sede/domain/consumoNoLocal";

// SITE PARA OS CLIENTES (0086): página pública (sem login) em /contato.
// Os dados vêm de public.deusede_site_cliente(); o ADM edita em
// DEU SEDE! → Site para clientes. Sem preço, cada produto tem o botão
// "Solicitar valor" (abre o WhatsApp com a mensagem pronta).

export function ContatoPage() {
  const [maior, setMaior] = useState(lerMaiorDeIdade);
  return maior ? <PaginaSite /> : <PerguntaIdade aoConfirmar={() => setMaior(true)} />;
}

function PaginaSite() {
  const [dados, setDados] = useState<RespostaSite | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        if (!supabase)
          throw new Error("O site só funciona com o banco on-line.");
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

  // O site tem cores próprias e fixas. O modo escuro do app (classe "dark"
  // no <html>) trocava os cartões brancos por verde-escuro e a letra escura
  // sumia: aqui ele fica desligado e volta ao sair da página.
  useEffect(() => {
    const html = document.documentElement;
    const tinhaEscuro = html.classList.contains("dark");
    html.classList.remove("dark");
    return () => {
      if (tinhaEscuro) html.classList.add("dark");
    };
  }, []);

  useEffect(() => {
    if (dados?.publicado) document.title = `${dados.info.nome} · Contato`;
  }, [dados]);

  if (erro)
    return (
      <Tela>
        <p className="text-center opacity-85">
          Não foi possível abrir a página agora. Tente de novo em instantes.
        </p>
      </Tela>
    );
  if (!dados)
    return (
      <Tela>
        <p className="text-center opacity-85">Carregando…</p>
      </Tela>
    );
  if (!dados.publicado)
    return (
      <Tela>
        <p className="text-center text-lg font-semibold">
          Página em construção. Volte em breve!
        </p>
      </Tela>
    );
  return (
    <Site
      info={dados.info}
      produtos={comEstoque(dados.produtos).filter((p) => !foraDoSite(p))}
      promocoes={comEstoque(dados.promocoes ?? []).filter((p) => !promocaoForaDoSite(p))}
      combos={comEstoque(dados.combos ?? [])}
    />
  );
}

// Pedido do dono: o que está sem estoque nem aparece no site (sem selo "em
// falta"). Combo some se faltar qualquer produto dele. O ADM vê a lista do
// que ficou escondido em DEU SEDE! → Site para clientes.
const comEstoque = <T extends { disponivel: boolean }>(xs: T[]): T[] =>
  xs.filter((x) => x.disponivel);

// Cores fixas do site (não seguem o modo escuro do aparelho): o verde
// escuro e o dourado das artes de promoção da DEU SEDE!.
const C = {
  // página só no modo escuro: fundo cinza escuro, blocos em cinza mais claro
  escuro: "#121314",
  verde: "#2f9e57",
  ouro: "#f0b43c",
  amarelo: "#ffd23f",
  creme: "#f2f2f2",
  papel: "#1d1e20",
  cartao: "#2d2f32",
  tinta: "#f2f2f2",
  suave: "#aeb2b7",
  linha: "#3e4145",
  // dourado para letra sobre o cinza (enfeites e "economize")
  dourado: "#f0b43c",
  // preço em destaque sobre o cinza
  preco: "#ffd23f",
};
const HEROI = `radial-gradient(120% 80% at 85% 0%, rgba(240,180,60,0.38), transparent 55%), radial-gradient(90% 70% at 0% 100%, rgba(240,180,60,0.16), transparent 60%), ${C.escuro}`;

function Tela({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="flex min-h-dvh flex-col items-center justify-center gap-6 p-6 text-center"
      style={{ background: HEROI, color: C.creme }}
    >
      <img
        src="/logo-deu-sede.webp"
        alt="DEU SEDE!"
        className="h-36 w-auto max-w-[85%] object-contain drop-shadow-[0_8px_24px_rgba(0,0,0,0.5)]"
      />
      {children}
    </div>
  );
}

/** Título de seção: etiqueta dourada pequena + título grande. */
function Titulo({
  id,
  etiqueta,
  children,
  extra,
}: {
  id: string;
  etiqueta: string;
  children: React.ReactNode;
  extra?: React.ReactNode;
}) {
  return (
    <div className="px-1">
      <p
        className="flex items-center gap-1.5 text-[11px] font-bold tracking-[0.2em]"
        style={{ color: C.dourado }}
      >
        <Sparkles className="size-3.5" /> {etiqueta}
      </p>
      <h2
        id={id}
        className="mt-0.5 text-[26px] leading-tight font-black tracking-tight"
        style={{ color: C.tinta }}
      >
        {children}
      </h2>
      {extra}
    </div>
  );
}

/** Deixa o termo do jeito que o banco guarda: minúsculo, sem espaço sobrando. */
function termoDaBusca(texto: string) {
  return texto.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 60);
}

/**
 * 0090: guarda o que o cliente procurou (só o termo, sem dado pessoal).
 * Pedido do dono: guardar mesmo se o cliente escrever e apagar. Então a busca
 * vai para o banco em qualquer um destes momentos:
 * - ele para de digitar por um instante;
 * - ele começa a apagar (vai o que estava escrito antes de apagar);
 * - ele sai da barra, troca de aba ou fecha o site.
 * O mesmo termo só vai uma vez por visita. Nada de nome, telefone ou endereço.
 */
function useRegistrarBusca(busca: string) {
  const enviados = useRef(new Set<string>());
  const anterior = useRef("");
  const escrevendo = useRef(false);
  const pendente = useRef("");

  const enviar = useCallback((texto: string, aoSair = false) => {
    const termo = termoDaBusca(texto);
    if (termo.length < 2 || enviados.current.has(termo)) return;
    enviados.current.add(termo);
    if (pendente.current === texto) pendente.current = "";
    const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
    const chave = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
    if (aoSair && url && chave) {
      // fechando o site: keepalive deixa o envio terminar mesmo com a página saindo
      try {
        void fetch(`${url}/rest/v1/rpc/deusede_site_registrar_busca`, {
          method: "POST",
          keepalive: true,
          headers: { "Content-Type": "application/json", apikey: chave, Authorization: `Bearer ${chave}` },
          body: JSON.stringify({ p_termo: termo }),
        }).catch(() => undefined);
      } catch {
        /* sem internet: deixa para lá */
      }
      return;
    }
    void supabase
      ?.rpc("deusede_site_registrar_busca", { p_termo: termo })
      .then(
        () => undefined,
        () => undefined,
      );
  }, []);

  // digitando ou apagando
  useEffect(() => {
    const antes = anterior.current;
    anterior.current = busca;
    if (busca.length < antes.length) {
      // começou a apagar: guarda o que estava escrito antes
      if (escrevendo.current) enviar(antes);
      escrevendo.current = false;
    } else if (busca.length > antes.length) {
      escrevendo.current = true;
    }
    pendente.current = busca;
    const t = window.setTimeout(() => enviar(busca), 1200);
    return () => window.clearTimeout(t);
  }, [busca, enviar]);

  // saiu do site ou trocou de aba antes da pausa: manda o que estava escrito
  useEffect(() => {
    const sair = () => {
      if (pendente.current) enviar(pendente.current, true);
    };
    const aoEsconder = () => {
      if (document.visibilityState === "hidden") sair();
    };
    window.addEventListener("pagehide", sair);
    document.addEventListener("visibilitychange", aoEsconder);
    return () => {
      window.removeEventListener("pagehide", sair);
      document.removeEventListener("visibilitychange", aoEsconder);
    };
  }, [enviar]);

  // saiu da barra de busca (ex.: tocou num produto)
  return useCallback(() => {
    if (pendente.current) enviar(pendente.current);
  }, [enviar]);
}

// Feita para o CELULAR: uma coluna só (no computador fica no meio, do
// tamanho de um celular), botões grandes para o dedo, busca e categorias
// grudadas no topo da lista e o WhatsApp sempre à mão embaixo.
function Site({
  info,
  produtos,
  promocoes,
  combos,
}: {
  info: InfoSite;
  produtos: ProdutoSite[];
  promocoes: PromocaoSite[];
  combos: ComboSite[];
}) {
  const [busca, setBusca] = useState("");
  const [categoria, setCategoria] = useState<string | null>(null);
  // pedido do dono (20/12): o cliente escolhe ver os produtos com foto ou
  // só em lista; a escolha fica guardada neste aparelho
  const [modo, setModo] = useState<ModoProdutos>(() =>
    ler<ModoProdutos>(CHAVE_MODO, "fotos") === "lista" ? "lista" : "fotos",
  );
  const trocarModo = () => {
    const novo: ModoProdutos = modo === "fotos" ? "lista" : "fotos";
    setModo(novo);
    guardar(CHAVE_MODO, novo);
  };
  // 0091: pedido pelo site (carrinho) e entrega por distância
  // 0117: o carrinho só aceita o que tem no estoque
  const estoque = useMemo(() => montarEstoque(produtos, promocoes, combos), [produtos, promocoes, combos]);
  const carrinho = useCarrinho(estoque);
  const entrega = useEntrega();
  const agendamento = useAgendamento();
  const [pedidoAberto, setPedidoAberto] = useState(false);
  const [entrou] = useState(clienteEntrou);
  useEffect(() => registrarAcesso("site", acessoDoCliente()), []);
  const buscaSaiuDaBarra = useRegistrarBusca(busca);
  const sloganNaLogo = sloganDaLogo(info.slogan);
  const grupos = useMemo(
    () => agruparProdutosSite(produtos, busca),
    [produtos, busca],
  );
  const categorias = useMemo(
    () => agruparProdutosSite(produtos).map((g) => g.categoria),
    [produtos],
  );
  // pedido do dono (20/12): buscar uma bebida também mostra os combos e as
  // promoções que levam ela
  const combosBusca = useMemo(
    () => combosDaBusca(combos, busca),
    [combos, busca],
  );
  const promocoesBusca = useMemo(
    () => promocoesDaBusca(promocoes, busca),
    [promocoes, busca],
  );
  const ofertasBusca = combosBusca.length + promocoesBusca.length;
  // o slide passa primeiro as cervejas do site (com preço) e depois as artes
  const slidesVitrine = useMemo(
    () => [...slidesCervejas(produtos, info.mostrar_precos), ...ARTES_DEU_SEDE],
    [produtos, info.mostrar_precos],
  );
  const visiveis = categoria
    ? grupos.filter((g) => g.categoria === categoria)
    : grupos;
  const zap = linkWhatsapp(
    info.whatsapp,
    `Olá! Vim pelo site da ${info.nome}.`,
  );
  const tel = info.telefone
    ? `tel:${info.telefone.replace(/[^\d+]/g, "")}`
    : "";
  const insta = info.instagram ? `https://instagram.com/${info.instagram}` : "";
  const atalhos = [
    zap && {
      href: zap,
      rotulo: "WhatsApp",
      icone: <IconeWhatsapp className="size-7" />,
      cor: "#1faa59",
      fora: true,
    },
    tel && {
      href: tel,
      rotulo: "Ligar",
      icone: <Phone className="size-6" strokeWidth={2.25} />,
      cor: C.verde,
      fora: false,
    },
    insta && {
      href: insta,
      rotulo: "Instagram",
      icone: <AtSign className="size-6" strokeWidth={2.25} />,
      cor: "#c13584",
      fora: true,
    },
  ].filter(Boolean) as {
    href: string;
    rotulo: string;
    icone: React.ReactNode;
    cor: string;
    fora: boolean;
  }[];

  return (
    <div
      className="min-h-dvh"
      style={{ background: "#0e0f10", colorScheme: "dark" }}
    >
      <div
        className="relative mx-auto flex min-h-dvh w-full max-w-md flex-col shadow-2xl"
        style={{ background: C.papel, color: C.tinta }}
      >
        {/* pedido do dono (30/12): quem não entrou vê o site, com o convite fixo no alto */}
        {!entrou && (
          <div className="sticky top-0 z-20 flex items-center justify-between gap-3 px-4 pt-[calc(env(safe-area-inset-top)+0.375rem)] pb-1.5" style={{ background: C.amarelo, color: "#121314" }}>
            <span className="text-[15px] font-extrabold">Seja nosso cliente</span>
            <Link to="/contato/cadastro" className="flex h-11 items-center rounded-full px-5 text-[14px] font-extrabold active:scale-95" style={{ background: "#121314", color: C.amarelo }}>
              Cadastrar
            </Link>
          </div>
        )}
        {/* ---------- topo ---------- */}
        <header
          className="relative overflow-hidden rounded-b-[2.25rem] px-6 pt-[calc(env(safe-area-inset-top)+2rem)] pb-16 text-center"
          style={{ background: HEROI, color: C.creme }}
        >
          {/* brilhos dourados de enfeite */}
          <span
            aria-hidden
            className="pointer-events-none absolute -top-10 -left-10 size-40 rounded-full opacity-20 blur-2xl"
            style={{ background: C.ouro }}
          />
          {/* pedido do dono (30/12): sair volta para a tela inicial única (motoboy, cliente, ADM) */}
          <Link
            to="/inicio"
            onClick={sairDoSite}
            className="absolute top-[calc(env(safe-area-inset-top)+0.9rem)] left-4 z-10 flex h-11 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-bold active:scale-95"
            style={{ background: "rgba(255,255,255,0.1)", color: C.creme }}
          >
            <LogOut className="size-4" aria-hidden /> Sair
          </Link>
          {/* carrinho sempre à vista no canto do topo */}
          <div className="absolute top-[calc(env(safe-area-inset-top)+0.9rem)] right-4 z-10">
            <BotaoCarrinho
              carrinho={carrinho}
              aoAbrir={() => setPedidoAberto(true)}
            />
          </div>
          {/* "A gente resolve" faz parte da imagem da logo (pedido do dono);
              outra frase, se trocarem no ADM, continua como texto */}
          <img
            src={sloganNaLogo ? "/logo-deu-sede-slogan.webp" : "/logo-deu-sede.webp"}
            alt={sloganNaLogo ? `${info.nome}: ${info.slogan}` : info.nome}
            className={cn(
              "relative mx-auto w-auto max-w-[85%] object-contain drop-shadow-[0_10px_30px_rgba(0,0,0,0.55)]",
              sloganNaLogo ? "h-48" : "h-40",
            )}
          />
          <h1 className="sr-only">{info.nome}</h1>
          {info.slogan && !sloganNaLogo && (
            <p className="relative mx-auto mt-4 max-w-xs text-lg leading-snug font-semibold">
              {info.slogan}
            </p>
          )}
          {info.horario && (
            <p
              className="relative mx-auto mt-4 inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-medium backdrop-blur"
              style={{
                borderColor: "rgba(240,180,60,0.45)",
                background: "rgba(255,255,255,0.06)",
              }}
            >
              <Clock className="size-4" style={{ color: C.ouro }} />{" "}
              {info.horario}
            </p>
          )}
        </header>

        {/* ---------- atalhos: cartões brancos flutuando sobre o topo ---------- */}
        {atalhos.length > 0 && (
          <nav
            aria-label="Contato"
            className={cn(
              "relative z-10 -mt-11 grid gap-2.5 px-4",
              atalhos.length >= 4
                ? "grid-cols-4"
                : atalhos.length === 3
                  ? "grid-cols-3"
                  : "grid-cols-2",
            )}
          >
            {atalhos.map((a) => (
              <a
                key={a.rotulo}
                href={a.href}
                {...(a.fora
                  ? { target: "_blank", rel: "noopener noreferrer" }
                  : {})}
                className="flex min-h-[88px] flex-col items-center justify-center gap-2 rounded-2xl px-1 text-[12px] font-bold shadow-[0_10px_30px_-10px_rgba(0,31,7,0.35)] ring-1 transition-transform active:scale-95"
                style={{
                  background: C.cartao,
                  color: C.tinta,
                  ["--tw-ring-color" as string]: C.linha,
                }}
              >
                <span
                  className="flex size-12 shrink-0 items-center justify-center rounded-full text-white shadow-md"
                  style={{ background: a.cor }}
                >
                  {a.icone}
                </span>
                {a.rotulo}
              </a>
            ))}
          </nav>
        )}

        <main className="flex flex-1 flex-col gap-7 px-4 pt-5 pb-28">
          {/* 0091: entrega e o último pedido feito pelo site */}
          {entrega.ativo && (
            <p
              className="flex items-center gap-2.5 rounded-2xl px-3.5 py-3 text-[13.5px] leading-snug font-semibold ring-1"
              style={{
                background: "rgba(240,180,60,0.14)",
                color: C.dourado,
                ["--tw-ring-color" as string]: "rgba(240,180,60,0.4)",
              }}
            >
              <Bike className="size-5 shrink-0" aria-hidden />
              <span>
                Fazemos entrega {TEXTO_HORARIO_ENTREGA}!
                <span
                  className="block text-[12px] font-medium"
                  style={{ color: C.suave }}
                >
                  Monte seu pedido aqui embaixo: a taxa sai pela distância e você paga só na entrega.
                </span>
              </span>
            </p>
          )}
          <p className="flex items-center gap-2.5 rounded-2xl px-3.5 py-3 text-[13.5px] leading-snug font-semibold ring-1" style={{ background: "rgba(47,158,87,0.14)", color: "#8fdcaa", ["--tw-ring-color" as string]: "rgba(47,158,87,0.4)" }}>
            <Check className="size-5 shrink-0" strokeWidth={3} aria-hidden /> Peça sem pagar agora: você só paga {entrega.ativo ? "na entrega ou na retirada" : "na retirada"}.
          </p>
          <AcompanharPedido info={info} agendamento={agendamento} />
          {/* 0126: quem entrou vê os pedidos anteriores; sem cadastro, acompanha pelo código */}
          <Link to={entrou ? "/contato/pedidos" : "/contato/pedido"} className="flex min-h-12 items-center gap-2.5 rounded-2xl px-3.5 text-[14px] font-bold ring-1" style={{ background: C.cartao, color: C.tinta, ["--tw-ring-color" as string]: C.linha }}>
            <PackageSearch className="size-5 shrink-0" style={{ color: C.ouro }} aria-hidden />
            <span className="flex-1">{entrou ? "Meus pedidos" : "Acompanhar pedido com o código"}</span>
            <ChevronRight className="size-5 shrink-0" style={{ color: C.suave }} aria-hidden />
          </Link>
          <OndeEstamos info={info} />
          {/* 0102: cliente fiel (pontos pelo WhatsApp) */}
          <MeusPontos />

          {/* ordem pedida pelo dono: 1) cupons e promoções, 2) combos da semana
              em slides, 3) combos por grupo, que abrem e fecham ao tocar */}
          {promocoes.length > 0 && (
            <CuponsPromocoes
              info={info}
              promocoes={promocoes}
              carrinho={carrinho}
            />
          )}

          {/* ofertas da semana: as cervejas do site com o preço do app (24/12) e
              depois as artes do Instagram, na mesma vitrine (slides) do Início do app */}
          <section
            aria-labelledby="promocoes"
            className="-mx-4 flex flex-col gap-3"
          >
            <div className="px-4">
              <Titulo id="promocoes" etiqueta="Cervejas e combos">
                Ofertas da semana
              </Titulo>
            </div>
            <Vitrine artes={slidesVitrine} celular />
          </section>

          {combos.length > 0 && (
            <CombosPorGrupo info={info} combos={combos} carrinho={carrinho} />
          )}

          {/* 0089: aviso de que os preços vêm na hora do app (só sem cupons; com cupons ele vai junto deles) */}
          {info.mostrar_precos && promocoes.length === 0 && <AvisoPrecos />}

          {/* ---------- produtos ---------- */}
          {info.mostrar_produtos && produtos.length > 0 && (
            <section aria-labelledby="produtos" className="flex flex-col gap-3">
              {/* bloco escuro de destaque: título + busca juntos */}
              <div
                className="flex flex-col gap-3 rounded-3xl p-4 shadow-[0_14px_34px_-18px_rgba(0,31,7,0.7)]"
                style={{ background: HEROI, color: C.creme }}
              >
                <div className="px-1">
                  <p
                    className="flex items-center gap-1.5 text-[11px] font-bold tracking-[0.2em]"
                    style={{ color: C.ouro }}
                  >
                    <Sparkles className="size-3.5" /> Cardápio de bebidas
                  </p>
                  <h2
                    id="produtos"
                    className="mt-0.5 text-[26px] leading-tight font-black tracking-tight"
                    style={{ color: C.creme }}
                  >
                    Nossos produtos
                  </h2>
                  {!info.mostrar_precos && (
                    <p
                      className="mt-1 text-sm"
                      style={{ color: "rgba(242,242,242,0.8)" }}
                    >
                      Toque em “Solicitar valor” e a gente responde no WhatsApp.
                    </p>
                  )}
                </div>
              </div>
              {/* pedido do dono (20/12): categorias num filtro de 3 pontinhos ao lado da busca.
                  Pedido do dono (27/12): a busca fica presa no alto da tela e desce
                  junto enquanto o cliente rola os produtos. */}
              <div
                className={cn("sticky z-10 -mt-1 rounded-full p-1.5 shadow-[0_12px_26px_-12px_rgba(0,0,0,0.85)]", entrou ? "top-[calc(env(safe-area-inset-top)+0.5rem)]" : "top-[calc(env(safe-area-inset-top)+4rem)]")}
                style={{ background: HEROI }}
              >
                <div className="flex items-center gap-2">
                  <label className="relative min-w-0 flex-1">
                    <span className="sr-only">Procurar produto</span>
                    <Search
                      className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2"
                      style={{ color: C.suave }}
                    />
                    <input
                      type="search"
                      value={busca}
                      onChange={(e) => setBusca(e.target.value)}
                      onBlur={buscaSaiuDaBarra}
                      placeholder="Procurar bebida…"
                      enterKeyHint="search"
                      className="h-12 w-full rounded-full pr-4 pl-12 text-base placeholder:text-[#9a9ea3] placeholder:opacity-100 outline-none focus:ring-2"
                      style={{
                        background: C.cartao,
                        color: C.tinta,
                        ["--tw-ring-color" as string]: C.ouro,
                      }}
                    />
                  </label>
                  <BotaoModo modo={modo} onTrocar={trocarModo} />
                  {categorias.length > 1 && (
                    <FiltroCategorias
                      categorias={categorias}
                      valor={categoria}
                      onEscolher={setCategoria}
                    />
                  )}
                </div>
              </div>
              {categoria && (
                <button
                  type="button"
                  onClick={() => setCategoria(null)}
                  className="flex h-9 items-center gap-1.5 self-start rounded-full px-3.5 text-[13px] font-bold shadow-sm"
                  style={{ background: C.amarelo, color: C.escuro }}
                  aria-label={`Tirar o filtro ${rotuloCategoria(categoria)}`}
                >
                  {rotuloCategoria(categoria)}
                  <X className="size-4" strokeWidth={2.5} />
                </button>
              )}
              {ofertasBusca > 0 && (
                <div className="flex flex-col gap-2.5">
                  <h3
                    className="flex items-center gap-2 px-1 text-sm font-extrabold tracking-wide"
                    style={{ color: C.tinta }}
                  >
                    <span
                      className="h-4 w-1 rounded-full"
                      style={{ background: C.ouro }}
                    />
                    Combos e promoções
                    <span
                      className="text-xs font-medium"
                      style={{ color: C.suave }}
                    >
                      ({ofertasBusca})
                    </span>
                  </h3>
                  <ul className="flex flex-col gap-2.5">
                    {promocoesBusca.map((p) => (
                      <ItemPromocao
                        key={p.id}
                        p={p}
                        info={info}
                        carrinho={carrinho}
                      />
                    ))}
                    {combosBusca.map((c) => (
                      <ItemCombo
                        key={c.id}
                        c={c}
                        info={info}
                        carrinho={carrinho}
                      />
                    ))}
                  </ul>
                </div>
              )}
              {visiveis.length === 0 && ofertasBusca === 0 && (
                <p className="py-8 text-center" style={{ color: C.suave }}>
                  Nenhum produto encontrado.
                </p>
              )}
              {visiveis.map((g) => (
                <div key={g.categoria} className="flex flex-col gap-2.5">
                  <h3
                    className="flex items-center gap-2 px-1 text-sm font-extrabold tracking-wide"
                    style={{ color: C.tinta }}
                  >
                    <span
                      className="h-4 w-1 rounded-full"
                      style={{ background: C.ouro }}
                    />
                    {rotuloCategoria(g.categoria)}
                    <span
                      className="text-xs font-medium"
                      style={{ color: C.suave }}
                    >
                      ({g.produtos.length})
                    </span>
                  </h3>
                  {/* sem estoque o produto não aparece; categoria toda sem estoque some */}
                  {modo === "lista" ? (
                    <ul className="flex flex-col gap-2">
                      {g.produtos.map((p) => (
                        <ItemProdutoLinha
                          key={p.id}
                          p={p}
                          info={info}
                          carrinho={carrinho}
                        />
                      ))}
                    </ul>
                  ) : (
                    <ul className="grid grid-cols-2 gap-3">
                      {g.produtos.map((p) => (
                        <ItemProduto
                          key={p.id}
                          p={p}
                          info={info}
                          carrinho={carrinho}
                        />
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </section>
          )}
        </main>

        {/* 0092: recrutar motoboy */}
        <div className="px-4 pb-6">
          <a
            href="/contato/motoboy"
            className="flex items-center gap-3 rounded-2xl p-3.5 ring-1 active:scale-[0.99]"
            style={{
              background: C.cartao,
              ["--tw-ring-color" as string]: C.linha,
            }}
          >
            <span
              className="flex size-12 shrink-0 items-center justify-center rounded-xl"
              style={{ background: C.escuro, color: C.amarelo }}
            >
              <Bike className="size-6" />
            </span>
            <span className="min-w-0 flex-1">
              <span
                className="block text-[15px] font-extrabold"
                style={{ color: C.tinta }}
              >
                Seja nosso motoboy
              </span>
              <span className="block text-[12.5px]" style={{ color: C.suave }}>
                Tem moto? Faça entregas com a gente. Cadastre-se aqui.
              </span>
            </span>
            <ChevronRight
              className="size-5 shrink-0"
              style={{ color: C.suave }}
            />
          </a>
        </div>

        <footer
          className="px-6 pt-8 pb-[calc(env(safe-area-inset-bottom)+7rem)] text-center text-xs"
          style={{ background: C.escuro, color: "rgba(242,242,242,0.7)" }}
        >
          <img
            src="/logo-deu-sede.webp"
            alt=""
            className="mx-auto mb-3 h-12 w-auto opacity-90"
          />
          <p className="font-semibold" style={{ color: C.creme }}>
            Venda de bebidas alcoólicas proibida para menores de 18 anos.
          </p>
          <p className="mt-0.5">
            Beba com moderação.
            {info.mostrar_precos &&
              " Preços sempre atualizados, direto do nosso estoque."}
          </p>
          <p className="mt-3">
            © {new Date().getFullYear()} {info.nome}
          </p>
        </footer>

        {/* ---------- pedido (0091) ou WhatsApp sempre à mão ---------- */}
        {carrinho.itens.length > 0 && !pedidoAberto && (
          <div
            className="fixed inset-x-0 bottom-0 z-20 mx-auto w-full max-w-md px-4 pt-6 pb-[calc(env(safe-area-inset-bottom)+0.85rem)]"
            style={{
              background:
                "linear-gradient(to top, rgba(29,30,32,1) 40%, rgba(29,30,32,0))",
            }}
          >
            <BarraPedido
              carrinho={carrinho}
              aoAbrir={() => setPedidoAberto(true)}
            />
          </div>
        )}
        {/* a tela do pedido tem cores claras próprias (campos e opções) */}
        {pedidoAberto && (
          <div style={{ colorScheme: "light" }}>
            <TelaPedido
              info={info}
              entrega={entrega}
              carrinho={carrinho}
              agendamento={agendamento}
              aoFechar={() => setPedidoAberto(false)}
            />
          </div>
        )}
        <AvisoForaDoHorario info={info} carrinho={carrinho} agendamento={agendamento} />
        {!pedidoAberto && <VoltarAoTopo />}
        {/* 0127: pesquisa de satisfação ao sair (computador), uma vez só */}
        <PesquisaAoSair desligada={pedidoAberto} />
        {zap && carrinho.itens.length === 0 && (
          <div
            className="fixed inset-x-0 bottom-0 z-20 mx-auto w-full max-w-md px-4 pt-6 pb-[calc(env(safe-area-inset-bottom)+0.85rem)]"
            style={{
              background:
                "linear-gradient(to top, rgba(29,30,32,1) 40%, rgba(29,30,32,0))",
            }}
          >
            <a
              href={zap}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-14 w-full items-center justify-center gap-2.5 rounded-full text-[17px] font-extrabold shadow-[0_12px_30px_-8px_rgba(0,31,7,0.55)] transition-transform active:scale-[0.98]"
              style={{
                background: `linear-gradient(135deg, ${C.amarelo}, ${C.ouro})`,
                color: C.escuro,
              }}
            >
              <IconeWhatsapp className="size-6" /> Chamar no WhatsApp
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Pedido do dono (27/12): lá embaixo nos produtos aparece uma setinha para
 * cima; um toque volta ao início do site. Fica acima da barra do pedido ou
 * do botão do WhatsApp.
 */
function VoltarAoTopo() {
  const [aparece, setAparece] = useState(false);
  useEffect(() => {
    const ver = () => setAparece(window.scrollY > 700);
    ver();
    window.addEventListener("scroll", ver, { passive: true });
    return () => window.removeEventListener("scroll", ver);
  }, []);
  if (!aparece) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+5.75rem)] z-30 mx-auto flex w-full max-w-md justify-end px-4">
      <button
        type="button"
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        className="pointer-events-auto flex size-12 items-center justify-center rounded-full shadow-[0_10px_24px_-6px_rgba(0,0,0,0.7)] ring-2 transition-transform active:scale-90"
        style={{ background: C.escuro, color: C.amarelo, ["--tw-ring-color" as string]: C.amarelo }}
        aria-label="Voltar ao início"
        title="Voltar ao início"
      >
        <ChevronUp className="size-7" strokeWidth={3} />
      </button>
    </div>
  );
}

/** Contas de um produto, iguais no cartão com foto e na linha da lista. */
function dadosDoProduto(p: ProdutoSite, info: InfoSite) {
  const temPreco =
    info.mostrar_precos && (p.preco !== null || p.preco_embalagem !== null);
  const pedir = linkWhatsapp(info.whatsapp, mensagemValor(p.nome));
  const embalagem =
    p.unidades_por_embalagem > 1
      ? descreverEmbalagem(
          p.tipo_embalagem as Parameters<typeof descreverEmbalagem>[0],
          p.unidades_por_embalagem,
        )
      : "";
  // no cartão só o preço da unidade; a caixa fica no botão "Informações da caixa"
  const detalhes = infoProduto(p, "");
  const temCaixa = embalagem !== "" && p.preco !== null;
  // cerveja 600ml: só consumo no local, sem entrega (pedido de 20/12)
  const consumoNoLocal = soConsumoNoLocal(p);
  // 0091: monta o pedido (unidade e, se tiver preço de caixa, a caixa)
  const podeUnidade =
    p.disponivel && (!info.mostrar_precos || p.preco !== null);
  const podeCaixa =
    p.disponivel &&
    info.mostrar_precos &&
    p.preco_embalagem !== null &&
    p.unidades_por_embalagem > 1;
  return {
    temPreco,
    pedir,
    embalagem,
    detalhes,
    temCaixa,
    consumoNoLocal,
    podeUnidade,
    podeCaixa,
  };
}

type ModoProdutos = "fotos" | "lista";
const CHAVE_MODO = "deusede.site.modo-produtos";

/** Botão ao lado da busca: troca entre ver os produtos com foto ou em lista. */
function BotaoModo({
  modo,
  onTrocar,
}: {
  modo: ModoProdutos;
  onTrocar: () => void;
}) {
  const rotulo = modo === "fotos" ? "Ver em lista" : "Ver com fotos";
  return (
    <button
      type="button"
      onClick={onTrocar}
      aria-label={rotulo}
      title={rotulo}
      className="grid size-12 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-2"
      style={{
        background: C.cartao,
        color: C.tinta,
        ["--tw-ring-color" as string]: C.ouro,
      }}
    >
      {modo === "fotos" ? (
        <List className="size-6" strokeWidth={2.5} />
      ) : (
        <LayoutGrid className="size-6" strokeWidth={2.25} />
      )}
    </button>
  );
}

/** O produto em lista (sem foto): nome, preço, avisos e o botão de adicionar. */
function ItemProdutoLinha({
  p,
  info,
  carrinho,
}: {
  p: ProdutoSite;
  info: InfoSite;
  carrinho: Carrinho;
}) {
  const {
    temPreco,
    pedir,
    embalagem,
    detalhes,
    consumoNoLocal,
    podeUnidade,
    podeCaixa,
  } = dadosDoProduto(p, info);
  const precoPrincipal = p.preco ?? p.preco_embalagem;
  const caixaAVenda =
    temPreco && embalagem !== "" && p.preco !== null && p.preco_embalagem !== null;
  return (
    <li
      className="flex flex-col gap-2 rounded-2xl p-3 ring-1"
      style={{ background: C.cartao, ["--tw-ring-color" as string]: C.linha }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p
            className="line-clamp-2 text-[15px] leading-snug font-bold"
            style={{ color: C.tinta }}
          >
            {p.nome}
          </p>
          {detalhes && (
            <p
              className="line-clamp-1 text-[12.5px] font-medium"
              style={{ color: C.suave }}
            >
              {detalhes}
            </p>
          )}
          {p.info && (
            <p
              className="line-clamp-1 text-[12.5px] italic"
              style={{ color: C.suave }}
            >
              {p.info}
            </p>
          )}
        </div>
        {temPreco && precoPrincipal !== null && (
          <div className="shrink-0 text-right">
            <p
              className="text-lg leading-tight font-black tabular-nums"
              style={{ color: C.preco }}
            >
              {moeda(precoPrincipal)}
            </p>
            {p.preco !== null && embalagem !== "" && (
              <p
                className="text-[11px] font-bold tracking-wide"
                style={{ color: C.suave }}
              >
                Unidade
              </p>
            )}
          </div>
        )}
      </div>
      {caixaAVenda && (
        <p
          className="text-[12.5px] font-semibold tabular-nums"
          style={{ color: C.dourado }}
        >
          {embalagem}: {moeda(p.preco_embalagem as number)}
        </p>
      )}
      {consumoNoLocal && <SeloConsumoNoLocal />}
      {(podeUnidade || podeCaixa) && (
        <div className="flex gap-2">
          {podeUnidade && (
            <div className="min-w-0 flex-1">
              <BotaoAdicionar
                carrinho={carrinho}
                rotulo={p.nome}
                item={{
                  produto_id: p.id,
                  nome: p.nome,
                  embalagem: false,
                  preco: info.mostrar_precos ? p.preco : null,
                  quantidade: 1,
                  consumoNoLocal,
                }}
              />
            </div>
          )}
          {podeCaixa && (
            <div className="min-w-0 flex-1">
              <BotaoAdicionar
                carrinho={carrinho}
                rotulo={`${p.nome} (${embalagem})`}
                item={{
                  produto_id: p.id,
                  nome: p.nome,
                  embalagem: true,
                  rotuloEmbalagem: embalagem,
                  preco: p.preco_embalagem,
                  quantidade: 1,
                  consumoNoLocal,
                }}
              />
            </div>
          )}
        </div>
      )}
      {!info.mostrar_precos && pedir && (
        <a
          href={pedir}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Solicitar valor de ${p.nome}`}
          className="flex items-center justify-center gap-1 text-[12px] font-bold underline"
          style={{ color: C.dourado }}
        >
          <IconeWhatsapp className="size-3.5" /> Solicitar valor
        </a>
      )}
    </li>
  );
}

function ItemProduto({
  p,
  info,
  carrinho,
}: {
  p: ProdutoSite;
  info: InfoSite;
  carrinho: Carrinho;
}) {
  const {
    temPreco,
    pedir,
    embalagem,
    detalhes,
    temCaixa,
    consumoNoLocal,
    podeUnidade,
    podeCaixa,
  } = dadosDoProduto(p, info);
  const foto = urlFotoSite(p.foto);
  const [verCaixa, setVerCaixa] = useState(false);
  const adicionarCaixa = podeCaixa && (
    <BotaoAdicionar
      carrinho={carrinho}
      rotulo={`${p.nome} (${embalagem})`}
      item={{
        produto_id: p.id,
        nome: p.nome,
        embalagem: true,
        rotuloEmbalagem: embalagem,
        preco: p.preco_embalagem,
        quantidade: 1,
        consumoNoLocal,
      }}
    />
  );
  return (
    <li
      className="flex flex-col overflow-hidden rounded-2xl shadow-[0_8px_24px_-14px_rgba(0,31,7,0.45)] ring-1"
      style={{ background: C.cartao, ["--tw-ring-color" as string]: C.linha }}
    >
      {/* foto grande, quadrada e padronizada (ou desenho, se ainda não tem) */}
      <div
        className="relative aspect-square"
        style={{
          background: foto
            ? "#fff"
            : `linear-gradient(160deg, #36393d, ${C.cartao})`,
        }}
      >
        {foto ? (
          <FotoProduto key={foto} src={foto} alt={p.nome} />
        ) : (
          <span className="flex size-full items-center justify-center">
            <GlassWater
              className="size-12"
              style={{ color: "#d9cba4" }}
              aria-hidden
            />
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3 pt-2.5">
        <p
          className="line-clamp-2 text-[14px] leading-snug font-bold"
          style={{ color: C.tinta }}
        >
          {p.nome}
        </p>
        {detalhes && (
          <p
            className="line-clamp-1 text-[12.5px] font-medium"
            style={{ color: C.suave }}
          >
            {detalhes}
          </p>
        )}
        {p.info && (
          <p
            className="line-clamp-2 text-[12.5px] italic"
            style={{ color: C.suave }}
          >
            {p.info}
          </p>
        )}
        {consumoNoLocal && <SeloConsumoNoLocal />}
        <div className="mt-auto flex flex-col gap-1.5 pt-2">
          {temPreco && (
            <div>
              {p.preco !== null ? (
                <p className="flex items-baseline gap-1.5">
                  <span
                    className="text-[12px] font-bold tracking-wide"
                    style={{ color: C.suave }}
                  >
                    Unidade
                  </span>
                  <span
                    className="text-xl font-black tabular-nums"
                    style={{ color: C.preco }}
                  >
                    {moeda(p.preco)}
                  </span>
                </p>
              ) : (
                p.preco_embalagem !== null && (
                  <p
                    className="text-xl font-black tabular-nums"
                    style={{ color: C.preco }}
                  >
                    {moeda(p.preco_embalagem)}
                  </p>
                )
              )}
              {temCaixa && (
                <div className="mt-2">
                  <button
                    type="button"
                    aria-expanded={verCaixa}
                    onClick={() => setVerCaixa((v) => !v)}
                    className="flex h-9 w-full items-center justify-center gap-1 rounded-full text-[12.5px] font-bold ring-1"
                    style={{
                      background: C.papel,
                      color: C.tinta,
                      ["--tw-ring-color" as string]: C.linha,
                    }}
                  >
                    Informações da caixa
                    <ChevronDown
                      className={cn(
                        "size-4 transition-transform",
                        verCaixa && "rotate-180",
                      )}
                      aria-hidden
                    />
                  </button>
                  {verCaixa && (
                    <div className="mt-1.5 flex flex-col gap-1.5">
                      <p
                        className="text-center text-[12.5px] font-semibold tabular-nums"
                        style={{ color: C.dourado }}
                      >
                        {embalagem}
                        {p.preco_embalagem !== null
                          ? `: ${moeda(p.preco_embalagem)}`
                          : " (preço da caixa no WhatsApp)"}
                      </p>
                      {adicionarCaixa}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          {podeUnidade && (
            <BotaoAdicionar
              carrinho={carrinho}
              rotulo={p.nome}
              item={{
                produto_id: p.id,
                nome: p.nome,
                embalagem: false,
                preco: info.mostrar_precos ? p.preco : null,
                quantidade: 1,
                consumoNoLocal,
              }}
            />
          )}
          {/* sem preço de unidade: a caixa vai direto no cartão */}
          {!temCaixa && adicionarCaixa}
          {!info.mostrar_precos && pedir && (
            <a
              href={pedir}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Solicitar valor de ${p.nome}`}
              className="flex items-center justify-center gap-1 text-[12px] font-bold underline"
              style={{ color: C.dourado }}
            >
              <IconeWhatsapp className="size-3.5" /> Solicitar valor
            </a>
          )}
        </div>
      </div>
    </li>
  );
}

/** 0089: os preços do site saem na hora do app (estoque e PDV). */
function AvisoPrecos() {
  return (
    <p
      className="flex items-center gap-2.5 rounded-2xl px-3.5 py-3 text-[13.5px] leading-snug font-semibold ring-1"
      style={{
        background: "rgba(47,158,87,0.14)",
        color: "#8fdcaa",
        ["--tw-ring-color" as string]: "rgba(47,158,87,0.4)",
      }}
    >
      <RefreshCw className="size-5 shrink-0" aria-hidden />
      <span>
        Preços sempre atualizados, direto do nosso estoque.
        <span
          className="block text-[12px] font-medium"
          style={{ color: C.suave }}
        >
          Mudou no balcão, muda aqui no site na hora.
        </span>
      </span>
    </p>
  );
}

/** 0094: combo e promoção vão para o carrinho quando têm no estoque (e preço, se o site mostra preços). */
function podeNoCarrinho(
  info: InfoSite,
  x: { disponivel: boolean; preco: number | null },
) {
  return x.disponivel && (!info.mostrar_precos || x.preco !== null);
}

/** A frase "A gente resolve" já vem desenhada na imagem da logo. */
function sloganDaLogo(slogan: string | null | undefined) {
  return (
    (slogan ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z ]/gi, "")
      .trim()
      .toLowerCase() === "a gente resolve"
  );
}

/** Botão de pedir no WhatsApp (ou "Consulte" se não tem número). */
function BotaoPedir({
  info,
  mensagem,
  rotulo,
}: {
  info: InfoSite;
  mensagem: string;
  rotulo: string;
}) {
  const link = linkWhatsapp(info.whatsapp, mensagem);
  if (!link)
    return (
      <span className="text-xs" style={{ color: C.suave }}>
        Consulte
      </span>
    );
  return (
    <a
      href={link}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={rotulo}
      className="flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-[13px] font-bold transition-transform active:scale-95"
      style={{ background: C.escuro, color: C.amarelo }}
    >
      <IconeWhatsapp className="size-4" /> Pedir
    </a>
  );
}

// Seção "Cupons e promoções": cada promoção ativa no app ("leve 6 por R$ 48"),
// com o preço de agora. Fica no topo da página.
function CuponsPromocoes({
  info,
  promocoes,
  carrinho,
}: {
  info: InfoSite;
  promocoes: PromocaoSite[];
  carrinho: Carrinho;
}) {
  return (
    <section aria-labelledby="cupons" className="flex flex-col gap-3">
      <Titulo id="cupons" etiqueta="Ofertas de hoje">
        Cupons e promoções
      </Titulo>
      {info.mostrar_precos && <AvisoPrecos />}
      {
        <ul className="flex flex-col gap-2.5">
          {promocoes.map((p) => (
            <ItemPromocao
              key={p.id}
              p={p}
              info={info}
              carrinho={carrinho}
            />
          ))}
        </ul>
      }
    </section>
  );
}

// Combos do app por grupo (Bebida Mista, Gin, Vodka, Whisky...), do jeito que
// estão cadastrados. Cada grupo é um bloco fechado: toca, abre; toca de novo
// (ou abre outro), fecha. Assim não ocupa espaço na página.
function CombosPorGrupo({
  info,
  combos,
  carrinho,
}: {
  info: InfoSite;
  combos: ComboSite[];
  carrinho: Carrinho;
}) {
  const grupos = useMemo(() => agruparCombosSite(combos), [combos]);
  const [aberto, setAberto] = useState<string | null>(null);
  return (
    <section aria-labelledby="combos" className="flex flex-col gap-3">
      <Titulo id="combos" etiqueta="Monte seu rolê">
        Combos
      </Titulo>
      <div className="flex flex-col gap-2">
        {grupos.map((g) => {
          const abre = aberto === g.grupo;
          const id = `combos-${g.grupo.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
          return (
            <div
              key={g.grupo}
              className="overflow-hidden rounded-2xl ring-1"
              style={{
                background: C.cartao,
                ["--tw-ring-color" as string]: abre ? C.ouro : C.linha,
              }}
            >
              <button
                type="button"
                aria-expanded={abre}
                aria-controls={id}
                onClick={() => setAberto(abre ? null : g.grupo)}
                className="flex h-14 w-full items-center gap-3 px-4 text-left"
                style={
                  abre
                    ? { background: C.escuro, color: C.amarelo }
                    : { color: C.tinta }
                }
              >
                <Tag
                  className="size-4 shrink-0"
                  style={{ color: abre ? C.amarelo : C.dourado }}
                  aria-hidden
                />
                <span className="flex-1 text-[15px] font-extrabold">
                  {g.grupo}
                </span>
                <span
                  className="text-xs font-semibold"
                  style={{ color: abre ? C.amarelo : C.suave }}
                >
                  {g.combos.length} {g.combos.length === 1 ? "combo" : "combos"}
                </span>
                <ChevronDown
                  className={cn(
                    "size-5 shrink-0 transition-transform",
                    abre && "rotate-180",
                  )}
                  aria-hidden
                />
              </button>
              {abre && (
                <ul id={id} className="flex flex-col gap-2 p-2.5">
                  {g.combos.map((c) => (
                    <ItemCombo
                      key={c.id}
                      c={c}
                      info={info}
                      carrinho={carrinho}
                    />
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Botão de 3 pontinhos ao lado da busca: abre a lista de categorias para
 *  filtrar os produtos (no lugar de mostrar todas as categorias na tela). */
function FiltroCategorias({
  categorias,
  valor,
  onEscolher,
}: {
  categorias: string[];
  valor: string | null;
  onEscolher: (c: string | null) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => {
      if (!caixa.current?.contains(e.target as Node)) setAberto(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAberto(false);
    };
    document.addEventListener("pointerdown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);

  return (
    <div ref={caixa} className="relative shrink-0">
      <button
        type="button"
        aria-label="Filtrar por categoria"
        aria-haspopup="menu"
        aria-expanded={aberto}
        onClick={() => setAberto((a) => !a)}
        className="relative grid size-12 place-items-center rounded-full outline-none focus-visible:ring-2"
        style={{
          background: valor ? C.amarelo : C.cartao,
          color: valor ? C.escuro : C.tinta,
          ["--tw-ring-color" as string]: C.ouro,
        }}
      >
        <MoreVertical className="size-6" strokeWidth={2.5} />
      </button>
      {aberto && (
        <div
          role="menu"
          aria-label="Categorias"
          className="absolute top-full right-0 z-40 mt-2 flex max-h-[60vh] w-60 flex-col overflow-y-auto rounded-2xl p-1.5 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)]"
          style={{ background: C.papel, border: `1px solid ${C.linha}` }}
        >
          <p
            className="px-3 pt-1.5 pb-1 text-[11px] font-bold tracking-[0.15em]"
            style={{ color: C.suave }}
          >
            Categorias
          </p>
          {[null, ...categorias].map((c) => {
            const ativo = valor === c;
            return (
              <button
                key={c ?? "todas"}
                type="button"
                role="menuitemradio"
                aria-checked={ativo}
                onClick={() => {
                  onEscolher(c);
                  setAberto(false);
                }}
                className="flex min-h-11 items-center justify-between gap-2 rounded-xl px-3 text-left text-[15px] font-bold"
                style={
                  ativo
                    ? { background: C.amarelo, color: C.escuro }
                    : { color: C.tinta }
                }
              >
                {c ? rotuloCategoria(c) : "Todas"}
                {ativo && <Check className="size-4 shrink-0" strokeWidth={3} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Um cartão de promoção ("leve 6 por R$ 48"): na lista de cupons e na busca. */
function ItemPromocao({
  p,
  info,
  carrinho,
}: {
  p: PromocaoSite;
  info: InfoSite;
  carrinho: Carrinho;
}) {
  const economia = economiaPromocao(p);
  const texto = `${p.quantidade} ${p.nome}${p.preco !== null ? ` por ${moeda(p.preco)}` : ""}`;
  // promoção de cerveja 600ml também é só consumo no local (sem entrega)
  const consumoNoLocal = soConsumoNoLocal({ nome: p.nome });
  return (
    <li
      className="flex items-center gap-3 rounded-2xl border-2 border-dashed p-3"
      style={{ background: C.cartao, borderColor: C.ouro }}
    >
      <span
        className="flex size-14 shrink-0 flex-col items-center justify-center rounded-xl leading-none"
        style={{ background: C.escuro, color: C.amarelo }}
      >
        <span className="text-[10px] font-bold tracking-wider">
          Leve
        </span>
        <span className="text-2xl font-black">{p.quantidade}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-1.5">
          <span
            className="line-clamp-2 text-[14px] leading-snug font-bold"
            style={{ color: C.tinta }}
          >
            {p.nome}
          </span>
        </span>
        {p.preco !== null ? (
          <span className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
            <span
              className="text-lg font-black tabular-nums"
              style={{ color: C.preco }}
            >
              {p.quantidade} por {moeda(p.preco)}
            </span>
            {economia !== null && (
              <span
                className="text-[12px] font-bold"
                style={{ color: C.dourado }}
              >
                economize {moeda(economia)}
              </span>
            )}
          </span>
        ) : (
          <span
            className="mt-0.5 block text-[13px] font-semibold"
            style={{ color: C.suave }}
          >
            Leve {p.quantidade} e pague menos
          </span>
        )}
        {consumoNoLocal && (
          <span className="mt-1.5 block">
            <SeloConsumoNoLocal />
          </span>
        )}
      </span>
      {podeNoCarrinho(info, p) ? (
        <span className="w-28 shrink-0">
          <BotaoAdicionar
            carrinho={carrinho}
            rotulo={`promoção ${texto}`}
            item={{
              produto_id: p.id,
              tipo: "promocao",
              nome: texto,
              embalagem: false,
              preco: info.mostrar_precos ? p.preco : null,
              quantidade: 1,
              consumoNoLocal,
            }}
          />
        </span>
      ) : (
        <BotaoPedir
          info={info}
          mensagem={mensagemPromocao(texto)}
          rotulo={`Pedir a promoção de ${p.nome}`}
        />
      )}
    </li>
  );
}

/** Um cartão de combo, com o que vem nele: nos grupos de combos e na busca. */
function ItemCombo({
  c,
  info,
  carrinho,
}: {
  c: ComboSite;
  info: InfoSite;
  carrinho: Carrinho;
}) {
  // combo com cerveja 600ml também é só consumo no local (sem entrega)
  const consumoNoLocal = (c.itens ?? []).some((i) =>
    soConsumoNoLocal({ nome: i.nome }),
  );
  return (
    <li
      className="flex items-center gap-3 rounded-2xl p-3 ring-1"
      style={{
        background: C.cartao,
        ["--tw-ring-color" as string]: C.linha,
      }}
    >
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-1.5">
          <span
            className="text-[14px] leading-snug font-bold"
            style={{ color: C.tinta }}
          >
            {c.nome}
          </span>
        </span>
        {/* pedido do dono (20/12): a quantidade de cada produto bem à vista */}
        <ul className="mt-1.5 flex flex-col gap-1" aria-label="Vem no combo">
          {itensComQuantidade(c.itens).map((i, n) => (
            <li
              key={n}
              className="flex items-center gap-2 text-[13px] leading-snug"
              style={{ color: C.tinta }}
            >
              <span
                className="flex h-6 min-w-8 shrink-0 items-center justify-center rounded-full px-1.5 text-[12px] font-black tabular-nums"
                style={{ background: C.escuro, color: C.amarelo }}
              >
                {i.qtd}x
              </span>
              <span className="min-w-0">{i.nome}</span>
            </li>
          ))}
        </ul>
        {c.preco !== null && (
          <span
            className="mt-1 block text-lg font-black tabular-nums"
            style={{ color: C.preco }}
          >
            {moeda(c.preco)}
          </span>
        )}
        {consumoNoLocal && (
          <span className="mt-1.5 block">
            <SeloConsumoNoLocal />
          </span>
        )}
      </span>
      {podeNoCarrinho(info, c) ? (
        <span className="w-28 shrink-0">
          <BotaoAdicionar
            carrinho={carrinho}
            rotulo={c.nome}
            item={{
              produto_id: c.id,
              tipo: "combo",
              nome: c.itens?.length
                ? `${c.nome} (${textoItensCombo(c.itens)})`
                : c.nome,
              embalagem: false,
              preco: info.mostrar_precos ? c.preco : null,
              quantidade: 1,
              consumoNoLocal,
            }}
          />
        </span>
      ) : (
        <BotaoPedir
          info={info}
          mensagem={mensagemPromocao(
            `${c.nome}${c.preco !== null ? ` por ${moeda(c.preco)}` : ""}`,
          )}
          rotulo={`Pedir o ${c.nome}`}
        />
      )}
    </li>
  );
}
