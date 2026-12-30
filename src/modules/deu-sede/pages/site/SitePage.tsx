import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Camera, Check, Copy, EyeOff, ExternalLink, GlassWater, Globe, ImageOff, Save, Search } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { Campo, Input, Interruptor } from "@/modules/deu-sede/components/ui/input";
import { executar, recarregarConsulta, useConsulta } from "@/modules/deu-sede/data/cliente";
import { escondidosSemEstoque, infoProduto, linkProcurarFoto, linkWhatsapp, type RespostaSite } from "@/modules/deu-sede/domain/site";
import { supabase } from "@/lib/supabaseClient";
import type { ItemEstoque } from "@/modules/deu-sede/data/tipos";
import { apagarFotoSite, enviarFotoSite, urlFotoSite } from "@/modules/deu-sede/data/siteFotos";
import { descreverEmbalagem } from "@/modules/deu-sede/domain/formatos";
import { useSenha } from "@/modules/deu-sede/senha";
import { dataHoraBR } from "@/modules/deu-sede/domain/formatos";
import { EntregaSite } from "@/modules/deu-sede/pages/site/EntregaSite";
import { AgendamentoPixSite } from "@/modules/deu-sede/pages/site/AgendamentoPixSite";
import { ClientesCadastrados } from "@/modules/deu-sede/pages/site/ClientesCadastrados";
import { ClienteFielSite } from "@/modules/deu-sede/pages/site/ClienteFielSite";

// SITE PARA OS CLIENTES (0086): o ADM preenche os dados da página de
// contato (/contato), liga/desliga os preços e esconde categorias.

interface Config {
  publicado: boolean;
  nome: string;
  slogan: string;
  sobre: string;
  whatsapp: string;
  telefone: string;
  endereco: string;
  mapa_link: string;
  horario: string;
  instagram: string;
  mostrar_produtos: boolean;
  mostrar_precos: boolean;
  categorias_ocultas: string[];
  atualizado_em: string | null;
  atualizado_por: string | null;
  categorias: { id: string; nome: string; produtos: number }[];
}

export function SitePage() {
  const { dados, erro } = useConsulta<Config>("site_config", {});
  return (
    <>
      <PageHeader title="Site para clientes" description="A página de contato que o cliente abre pelo link ou pelo QR code, sem login." />
      {erro ? <Aviso tom="erro">{erro}</Aviso> : !dados ? <Carregando /> : <Editor inicial={dados} />}
    </>
  );
}

function Editor({ inicial }: { inicial: Config }) {
  const { operador } = useSenha();
  const [c, setC] = useState<Config>(inicial);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  // o que está gravado no banco: a barra "Salvar" aparece quando a tela difere
  const [salvo, setSalvo] = useState<Config>(inicial);
  const mudou = JSON.stringify({ ...c, categorias: null }) !== JSON.stringify({ ...salvo, categorias: null });
  const [qr, setQr] = useState("");
  const [copiado, setCopiado] = useState(false);
  const url = `${window.location.origin}/contato`;
  const mudar = (x: Partial<Config>) => setC((v) => ({ ...v, ...x }));
  const ocultas = new Set(c.categorias_ocultas ?? []);

  useEffect(() => {
    QRCode.toDataURL(url, { margin: 1, width: 360 }).then(setQr, () => setQr(""));
  }, [url]);

  async function salvar() {
    setErro(null);
    setAviso(null);
    if (c.publicado && !linkWhatsapp(c.whatsapp, "x")) return setErro("Para publicar, coloque o WhatsApp: é por ele que o cliente pede o valor.");
    setSalvando(true);
    try {
      await executar("site_salvar", { ...c, categorias: undefined, quem: operador?.nome });
      setSalvo(c);
      setAviso(c.publicado ? "Site salvo e no ar." : "Salvo. O site está desligado (o cliente vê “Página em construção”).");
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
      <div className="grid gap-4">
        <Card className="grid gap-1 p-4">
          <Interruptor ligado={c.publicado} aoMudar={(v) => mudar({ publicado: v })} rotulo={c.publicado ? "Site no ar (qualquer pessoa com o link vê)" : "Site desligado (mostra “Página em construção”)"} />
          <Interruptor ligado={c.mostrar_produtos} aoMudar={(v) => mudar({ mostrar_produtos: v })} rotulo="Mostrar a lista de produtos" />
          <Interruptor ligado={c.mostrar_precos} aoMudar={(v) => mudar({ mostrar_precos: v })} rotulo={c.mostrar_precos ? "Mostrar os preços (os do PDV)" : "Preços escondidos: aparece o botão “Solicitar valor”"} />
        </Card>

        <EscondidosDoSite />
        <Card className="grid gap-3 p-4">
          <p className="font-semibold text-verde">Dados da loja</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo rotulo="Nome da loja">{(id) => <Input id={id} value={c.nome} maxLength={80} onChange={(e) => mudar({ nome: e.target.value })} />}</Campo>
            <Campo rotulo="Frase de destaque" ajuda="Aparece embaixo do nome.">
              {(id) => <Input id={id} value={c.slogan} maxLength={120} placeholder="Ex.: Bebida gelada e entrega rápida" onChange={(e) => mudar({ slogan: e.target.value })} />}
            </Campo>
            <Campo rotulo="WhatsApp" ajuda="Com DDD. É para ele que vai o “Solicitar valor”.">
              {(id) => <Input id={id} inputMode="tel" value={c.whatsapp} placeholder="(11) 99999-0000" onChange={(e) => mudar({ whatsapp: e.target.value })} />}
            </Campo>
            <Campo rotulo="Telefone (opcional)">{(id) => <Input id={id} inputMode="tel" value={c.telefone} onChange={(e) => mudar({ telefone: e.target.value })} />}</Campo>
            <Campo rotulo="Instagram (opcional)">{(id) => <Input id={id} value={c.instagram} placeholder="@deusede" onChange={(e) => mudar({ instagram: e.target.value })} />}</Campo>
            <Campo rotulo="Horário">{(id) => <Input id={id} value={c.horario} placeholder="Seg. a sáb., 9h às 22h" onChange={(e) => mudar({ horario: e.target.value })} />}</Campo>
            <Campo rotulo="Endereço">{(id) => <Input id={id} value={c.endereco} onChange={(e) => mudar({ endereco: e.target.value })} />}</Campo>
            <Campo rotulo="Link do Google Maps (opcional)" ajuda="Sem link, o “Como chegar” procura o endereço.">
              {(id) => <Input id={id} value={c.mapa_link} placeholder="https://maps.app.goo.gl/..." onChange={(e) => mudar({ mapa_link: e.target.value })} />}
            </Campo>
          </div>
          <p className="text-xs text-texto-suave">No site, abaixo do endereço, passam as mesmas artes de promoção do Início do app.</p>
        </Card>

        {c.mostrar_produtos && (
          <Card className="grid gap-2 p-4">
            <p className="font-semibold text-verde">Categorias no site</p>
            <p className="text-sm text-texto-suave">Só entram produtos ativos e com preço de venda. Desmarque o que não deve aparecer (ex.: cigarro).</p>
            <div className="grid gap-1 sm:grid-cols-2">
              {c.categorias.map((cat) => (
                <label key={cat.id} className="flex min-h-10 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-verde"
                    checked={!ocultas.has(cat.id)}
                    onChange={(e) => mudar({ categorias_ocultas: e.target.checked ? [...ocultas].filter((x) => x !== cat.id) : [...ocultas, cat.id] })}
                  />
                  <span className="text-verde">{cat.nome}</span>
                  <span className="text-xs text-texto-suave">({cat.produtos})</span>
                </label>
              ))}
            </div>
          </Card>
        )}

        {/* barra que gruda embaixo da tela enquanto houver mudança sem salvar */}
        <div className={`grid gap-2 ${mudou || erro ? "sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 -mx-1 rounded-2xl border-2 border-ouro bg-superficie p-3 shadow-lg lg:bottom-4" : ""}`}>
          {erro && <Aviso tom="erro">{erro}</Aviso>}
          {aviso && !mudou && <Aviso tom="sucesso">{aviso}</Aviso>}
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => void salvar()} disabled={salvando}>
              <Save className="size-4" /> {salvando ? "Salvando…" : "Salvar site"}
            </Button>
            {mudou ? (
              <span className="text-sm font-semibold text-marrom">Mudanças ainda não salvas: aperte “Salvar site”.</span>
            ) : (
              inicial.atualizado_por && <span className="text-xs text-texto-suave">Última mudança: {inicial.atualizado_por}, {dataHoraBR(inicial.atualizado_em ?? "")}</span>
            )}
          </div>
        </div>
        <ClientesCadastrados />
        <EntregaSite />
        <AgendamentoPixSite />
        <ClienteFielSite loja={c.nome} />
        {c.mostrar_produtos && <FotosProdutos />}
        <BuscasClientes />
      </div>

      <Card className="grid gap-3 p-4 lg:sticky lg:top-4">
        <p className="flex items-center gap-2 font-semibold text-verde">
          <Globe className="size-5" /> Link do site
        </p>
        <p className="rounded-lg bg-offwhite px-3 py-2 text-sm break-all text-verde">{url}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="contorno"
            size="sm"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                setCopiado(true);
                setTimeout(() => setCopiado(false), 2000);
              } catch {
                /* sem área de transferência */
              }
            }}
          >
            <Copy className="size-4" /> {copiado ? "Copiado!" : "Copiar link"}
          </Button>
          <a href="/contato" target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-linha px-3 text-sm font-medium text-verde hover:bg-offwhite">
            <ExternalLink className="size-4" /> Abrir o site
          </a>
        </div>
        {qr && (
          <>
            <img src={qr} alt="QR code do site" className="mx-auto w-48 rounded-lg border border-linha bg-white p-2" />
            <a href={qr} download="qrcode-site-deu-sede.png" className="text-center text-sm font-medium text-marrom underline">
              Baixar o QR code (para imprimir)
            </a>
          </>
        )}
        <p className={`text-xs ${mudou ? "font-semibold text-marrom" : "text-texto-suave"}`}>{mudou ? "Há mudanças sem salvar: o site ainda mostra a versão antiga." : salvo.publicado ? "O site está no ar." : "O site está desligado: o cliente vê “Página em construção”."}</p>
      </Card>
    </div>
  );
}

// ---------- FOTOS E INFORMAÇÕES DOS PRODUTOS (0087)
interface ProdutoDoSite {
  produto_id: string;
  nome: string;
  categoria: string;
  marca: string | null;
  volume: number | null;
  unidade_medida: string | null;
  tipo_embalagem: string;
  unidades_por_embalagem: number;
  foto: string | null;
  info: string;
  no_site: boolean;
  // 0101: botão "No site" (ligado = aparece para o cliente). Sem a 0101 no banco vem vazio.
  mostrar?: boolean;
}

function FotosProdutos() {
  const { dados, erro } = useConsulta<ProdutoDoSite[]>("site_produtos_listar", {});
  const [busca, setBusca] = useState("");
  const [semFoto, setSemFoto] = useState(false);
  const [soDesligados, setSoDesligados] = useState(false);
  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (!dados) return <Carregando />;
  const doSite = dados.filter((p) => p.no_site);
  const temBotao = doSite.some((p) => typeof p.mostrar === "boolean");
  const desligados = doSite.filter((p) => p.mostrar === false).length;
  const b = busca.trim().toLowerCase();
  const lista = doSite.filter(
    (p) => (!semFoto || !p.foto) && (!soDesligados || p.mostrar === false) && (!b || `${p.nome} ${p.marca ?? ""} ${p.categoria}`.toLowerCase().includes(b)),
  );
  const comFoto = doSite.filter((p) => p.foto).length;
  return (
    <Card className="grid gap-3 p-4">
      <div>
        <p className="font-semibold text-verde">Fotos e informações dos produtos</p>
        <p className="text-sm text-texto-suave">
          {comFoto} de {doSite.length} com foto. “Procurar foto” abre a busca de imagens do produto: salve a foto no aparelho e toque em “Enviar foto”. Use foto sua, do fornecedor ou do fabricante.
        </p>
        {temBotao && (
          <p className="mt-1 text-sm text-texto-suave">
            Botão “No site”: desligado, o produto some do site do cliente (continua no app, no PDV e no estoque).{" "}
            {desligados > 0 ? <span className="font-semibold text-marrom">{desligados} desligado{desligados > 1 ? "s" : ""}.</span> : "Todos ligados."}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar produto" aria-label="Procurar produto" className="h-10 max-w-xs" />
        <Interruptor ligado={semFoto} aoMudar={setSemFoto} rotulo="Só os sem foto" />
        {temBotao && <Interruptor ligado={soDesligados} aoMudar={setSoDesligados} rotulo="Só os desligados" />}
      </div>
      <ul className="grid gap-2">
        {lista.map((p) => (
          <LinhaFoto key={p.produto_id} p={p} />
        ))}
        {lista.length === 0 && <li className="text-sm text-texto-suave">Nenhum produto.</li>}
      </ul>
    </Card>
  );
}

function LinhaFoto({ p }: { p: ProdutoDoSite }) {
  const { operador } = useSenha();
  const [info, setInfo] = useState(p.info);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [nomeCopiado, setNomeCopiado] = useState(false);
  const embalagem = p.unidades_por_embalagem > 1 ? descreverEmbalagem(p.tipo_embalagem as Parameters<typeof descreverEmbalagem>[0], p.unidades_por_embalagem) : "";
  const detalhes = infoProduto(p, embalagem);
  const foto = urlFotoSite(p.foto);

  async function salvar(mudanca: { foto?: string | null; info?: string; mostrar?: boolean }, rotulo: string) {
    setErro(null);
    setOcupado(rotulo);
    try {
      const r = await executar<{ anterior: string | null }>("site_produto_salvar", { produto_id: p.produto_id, quem: operador?.nome, ...mudanca });
      await apagarFotoSite(r?.anterior);
      recarregarConsulta("site_produtos_listar");
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado(null);
    }
  }

  // Copia o nome do produto para colar na busca de imagens.
  async function copiarNome() {
    try {
      await navigator.clipboard.writeText(p.nome);
      setNomeCopiado(true);
      setTimeout(() => setNomeCopiado(false), 2000);
    } catch {
      setErro("Não deu para copiar o nome neste aparelho.");
    }
  }

  async function enviar(arquivo: File | undefined) {
    if (!arquivo) return;
    setErro(null);
    setOcupado("Enviando foto…");
    let caminho: string;
    try {
      caminho = await enviarFotoSite(arquivo);
    } catch (e) {
      setOcupado(null);
      return setErro((e as Error).message);
    }
    await salvar({ foto: caminho }, "Enviando foto…");
  }

  return (
    <li className={`flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:flex-wrap sm:items-center ${p.mostrar === false ? "border-amber-300 bg-amber-50/60" : "border-linha"}`}>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-linha bg-white">
          {foto ? <img src={foto} alt={p.nome} className="size-full object-contain" loading="lazy" /> : <GlassWater className="size-7 text-linha" aria-hidden />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-tight text-verde">
            {p.nome}
            {p.mostrar === false && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 align-middle text-xs font-semibold text-amber-900">Fora do site</span>}
          </p>
          <p className="text-xs text-texto-suave">{[p.categoria, detalhes].filter(Boolean).join(" · ")}</p>
          <Input
            value={info}
            maxLength={200}
            onChange={(e) => setInfo(e.target.value)}
            onBlur={() => info.trim() !== p.info && void salvar({ info }, "Salvando…")}
            placeholder="Informações no site (opcional). Ex.: Gelada, pronta para beber"
            aria-label={`Informações de ${p.nome} no site`}
            className="mt-1.5 h-9 text-sm"
          />
        </div>
      </div>
      <div className="flex flex-wrap gap-2 sm:w-44 sm:flex-col">
        {typeof p.mostrar === "boolean" && (
          <div className={ocupado ? "pointer-events-none opacity-50" : ""}>
            <Interruptor ligado={p.mostrar} aoMudar={(v) => void salvar({ mostrar: v }, v ? "Ligando…" : "Desligando…")} rotulo={p.mostrar ? "No site" : "Fora do site"} />
          </div>
        )}
        <button
          type="button"
          onClick={() => void copiarNome()}
          aria-label={`Copiar o nome ${p.nome}`}
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-linha px-3 text-sm font-medium text-verde hover:bg-offwhite"
        >
          {nomeCopiado ? <Check className="size-4" /> : <Copy className="size-4" />} {nomeCopiado ? "Nome copiado!" : "Copiar nome"}
        </button>
        <a
          href={linkProcurarFoto(p)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-linha px-3 text-sm font-medium text-verde hover:bg-offwhite"
        >
          <Search className="size-4" /> Procurar foto
        </a>
        <label className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-verde px-3 text-sm font-medium text-creme hover:opacity-90 has-[:disabled]:opacity-50">
          <Camera className="size-4" /> {ocupado ?? (p.foto ? "Trocar foto" : "Enviar foto")}
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            disabled={!!ocupado}
            aria-label={`Enviar foto de ${p.nome}`}
            onChange={(e) => {
              void enviar(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        {p.foto && (
          <button type="button" disabled={!!ocupado} onClick={() => void salvar({ foto: null }, "Tirando…")} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-medium text-texto-suave hover:text-perigo">
            <ImageOff className="size-4" /> Tirar foto
          </button>
        )}
      </div>
      {erro && <p className="text-sm text-perigo sm:basis-full">{erro}</p>}
    </li>
  );
}

interface ResumoBuscas {
  dias: number;
  total: number;
  termos: { termo: string; vezes: number; ultima: string; achou: boolean }[];
}

// 0090: o que os clientes procuraram no site (só o termo e a hora).
// Entra até o que o cliente escreveu e depois apagou.
function BuscasClientes() {
  const { dados, erro } = useConsulta<ResumoBuscas>("site_buscas_resumo", { dias: 30 });
  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (!dados) return <Carregando />;
  const recentes = [...dados.termos].sort((a, b) => b.ultima.localeCompare(a.ultima)).slice(0, 10);
  const maisBuscados = dados.termos.slice(0, 10);
  const semProduto = dados.termos.filter((t) => !t.achou).length;
  const linha = (t: ResumoBuscas["termos"][number]) => (
    <li key={t.termo} className="flex items-center justify-between gap-3 rounded-lg border border-borda px-3 py-2 text-sm">
      <span className="min-w-0 truncate font-medium">{t.termo}</span>
      <span className="flex shrink-0 items-center gap-2 text-texto-suave">
        {!t.achou && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">Sem produto</span>}
        {t.vezes}× · {dataHoraBR(t.ultima)}
      </span>
    </li>
  );
  return (
    <Card className="grid gap-3 p-4">
      <div>
        <p className="font-semibold text-verde">
          <Search className="mr-1 inline size-4" aria-hidden /> O que os clientes procuram
        </p>
        <p className="text-sm text-texto-suave">
          {dados.total} buscas nos últimos {dados.dias} dias, até as que o cliente escreveu e apagou.
          {semProduto > 0 && ` ${semProduto} sem produto: é o que procuraram e o app não tem, boa ideia para comprar.`}
        </p>
      </div>
      {dados.termos.length === 0 ? (
        <p className="text-sm text-texto-suave">Nenhuma busca ainda.</p>
      ) : (
        <>
          <div className="grid gap-1.5">
            <p className="text-xs font-semibold tracking-wide text-texto-suave">Últimas buscas</p>
            <ul className="grid gap-1.5">{recentes.map(linha)}</ul>
          </div>
          <div className="grid gap-1.5">
            <p className="text-xs font-semibold tracking-wide text-texto-suave">Mais buscados</p>
            <ul className="grid gap-1.5">{maisBuscados.map(linha)}</ul>
          </div>
        </>
      )}
    </Card>
  );
}

// Pedido do dono: no site, o que está sem estoque nem aparece. Aqui fica o
// aviso do que está escondido (produto, promoção e combo, com o item que falta).
// Lê o mesmo que o cliente vê (deusede_site_cliente) e o estoque do app.
function EscondidosDoSite() {
  const [site, setSite] = useState<RespostaSite | null>(null);
  const [erroSite, setErroSite] = useState<string | null>(null);
  const estoque = useConsulta<ItemEstoque[]>("estoque");
  const combos = useConsulta<{ id: string; itens: { produto_id: string; nome: string; quantidade: number }[] }[]>("listar_combos");
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        if (!supabase) throw new Error("Essa lista só funciona com o banco on-line.");
        const { data, error } = await supabase.rpc("deusede_site_cliente");
        if (error) throw new Error(error.message);
        if (vivo) setSite((data ?? { publicado: false }) as RespostaSite);
      } catch (e) {
        if (vivo) setErroSite((e as Error).message);
      }
    })();
    return () => {
      vivo = false;
    };
  }, []);
  const erro = erroSite ?? estoque.erro ?? combos.erro;
  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (!site || !estoque.dados || !combos.dados) return <Carregando texto="Conferindo o que está sem estoque…" />;
  if (!site.publicado) return null;
  const saldo = new Map(estoque.dados.map((e) => [e.produto_id, Number(e.saldo_unidades)]));
  const lista = escondidosSemEstoque(site, combos.dados, saldo);
  const titulo = { produto: "Produtos", promocao: "Promoções", combo: "Combos" } as const;
  return (
    <Card className={`grid gap-3 p-4 ${lista.length ? "border-amber-300" : ""}`}>
      <div>
        <p className="flex items-center gap-2 font-semibold text-verde">
          <EyeOff className="size-4" aria-hidden /> Sem estoque: não aparecem no site ({lista.length})
        </p>
        <p className="text-sm text-texto-suave">
          {lista.length ? "Voltam sozinhos para o site quando entrar estoque. Combo some se faltar qualquer produto dele." : "Tudo o que está no site tem estoque."}
        </p>
      </div>
      {(["produto", "promocao", "combo"] as const).map((tipo) => {
        const itens = lista.filter((x) => x.tipo === tipo);
        if (!itens.length) return null;
        return (
          <div key={tipo} className="grid gap-1.5">
            <p className="text-xs font-semibold tracking-wide text-texto-suave">
              {titulo[tipo]} ({itens.length})
            </p>
            <ul className="grid gap-1.5">
              {itens.map((x) => (
                <li key={`${tipo}-${x.id}`} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 rounded-lg border border-borda px-3 py-2 text-sm">
                  <span className="min-w-0 font-medium">{x.nome}</span>
                  <span className="text-xs text-amber-900">{x.motivo}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </Card>
  );
}
