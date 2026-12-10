import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Copy, ExternalLink, Globe, Save } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { Campo, Input, Interruptor, Textarea } from "@/modules/deu-sede/components/ui/input";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { linkWhatsapp } from "@/modules/deu-sede/domain/site";
import { useSenha } from "@/modules/deu-sede/senha";
import { dataHoraBR } from "@/modules/deu-sede/domain/formatos";

// SITE PARA OS CLIENTES (0081): o ADM preenche os dados da página de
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
          <Campo rotulo="Quem somos (opcional)">{(id) => <Textarea id={id} rows={4} maxLength={1500} value={c.sobre} onChange={(e) => mudar({ sobre: e.target.value })} />}</Campo>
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

        {erro && <Aviso tom="erro">{erro}</Aviso>}
        {aviso && <Aviso tom="sucesso">{aviso}</Aviso>}
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => void salvar()} disabled={salvando}>
            <Save className="size-4" /> {salvando ? "Salvando…" : "Salvar site"}
          </Button>
          {inicial.atualizado_por && <span className="text-xs text-texto-suave">Última mudança: {inicial.atualizado_por}, {dataHoraBR(inicial.atualizado_em ?? "")}</span>}
        </div>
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
        <p className="text-xs text-texto-suave">Salve antes de abrir o site para ver as mudanças.</p>
      </Card>
    </div>
  );
}
