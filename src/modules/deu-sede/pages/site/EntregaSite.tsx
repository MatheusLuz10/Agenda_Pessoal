import { useState } from "react";
import { Bike, LocateFixed, Plus, Save, Trash2 } from "lucide-react";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { Campo, Input, Interruptor } from "@/modules/deu-sede/components/ui/input";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { dataHoraBR } from "@/modules/deu-sede/domain/formatos";
import { useSenha } from "@/modules/deu-sede/senha";

// ENTREGA PELO SITE (0091): o ADM marca o ponto da loja, as faixas de km
// com a taxa de cada uma e como o cliente pode mandar o pedido.

interface ConfigEntrega {
  ativo: boolean;
  pedido_app: boolean;
  pedido_whatsapp: boolean;
  loja_lat: number | null;
  loja_lng: number | null;
  faixas: { ate_km: number; taxa: number }[];
  aviso: string;
  atualizado_em: string | null;
  atualizado_por: string | null;
}

interface Form {
  ativo: boolean;
  pedido_app: boolean;
  pedido_whatsapp: boolean;
  ponto: string;
  faixas: { ate_km: string; taxa: string }[];
  aviso: string;
}

const txt = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n).replace(".", ","));
const lerNum = (s: string) => {
  const t = s.trim().replace(/\s/g, "").replace(",", ".");
  return t === "" || Number.isNaN(Number(t)) ? null : Number(t);
};

/** "-3.6812, -53.7301" (ou colado do Google Maps) → { lat, lng } */
function lerPonto(s: string): { lat: number; lng: number } | null {
  const m = s.match(/(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

const paraForm = (c: ConfigEntrega): Form => ({
  ativo: c.ativo,
  pedido_app: c.pedido_app,
  pedido_whatsapp: c.pedido_whatsapp,
  ponto: c.loja_lat !== null && c.loja_lng !== null ? `${c.loja_lat}, ${c.loja_lng}` : "",
  faixas: (c.faixas ?? []).map((f) => ({ ate_km: txt(f.ate_km), taxa: txt(f.taxa) })),
  aviso: c.aviso ?? "",
});

export function EntregaSite() {
  const { dados, erro } = useConsulta<ConfigEntrega>("site_entrega_config", {});
  return (
    <Card className="grid gap-3 p-4">
      <p className="flex items-center gap-2 font-semibold text-verde">
        <Bike className="size-5" /> Entrega e pedidos pelo site
      </p>
      {erro ? <Aviso tom="erro">{erro}</Aviso> : !dados ? <Carregando /> : <Editor inicial={dados} />}
    </Card>
  );
}

function Editor({ inicial }: { inicial: ConfigEntrega }) {
  const { operador } = useSenha();
  const [f, setF] = useState<Form>(() => paraForm(inicial));
  const [salvo, setSalvo] = useState<Form>(() => paraForm(inicial));
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [buscando, setBuscando] = useState(false);
  const mudou = JSON.stringify(f) !== JSON.stringify(salvo);
  const mudar = (x: Partial<Form>) => setF((v) => ({ ...v, ...x }));
  const mudarFaixa = (i: number, x: Partial<Form["faixas"][number]>) => mudar({ faixas: f.faixas.map((fx, j) => (j === i ? { ...fx, ...x } : fx)) });
  const ponto = lerPonto(f.ponto);

  function usarAqui() {
    setErro(null);
    if (!("geolocation" in navigator)) return setErro("Este aparelho não dá a localização.");
    setBuscando(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setBuscando(false);
        mudar({ ponto: `${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}` });
      },
      () => {
        setBuscando(false);
        setErro("Não deu para pegar a localização. Libere a localização no navegador ou cole o ponto do Google Maps.");
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  async function salvar() {
    setErro(null);
    setAviso(null);
    if (f.ponto.trim() && !ponto) return setErro("Ponto da loja inválido. Use o botão ou cole do Google Maps (ex.: -3.6812, -53.7301).");
    const faixas: { ate_km: number; taxa: number }[] = [];
    for (const fx of f.faixas) {
      if (!fx.ate_km.trim() && !fx.taxa.trim()) continue;
      const km = lerNum(fx.ate_km);
      const taxa = lerNum(fx.taxa);
      if (km === null || km <= 0) return setErro("Coloque os km de cada faixa (ex.: 3).");
      if (taxa === null || taxa < 0) return setErro("Coloque a taxa de cada faixa (0 = grátis).");
      faixas.push({ ate_km: km, taxa });
    }
    setSalvando(true);
    try {
      const r = await executar<ConfigEntrega>("site_entrega_salvar", {
        ativo: f.ativo,
        pedido_app: f.pedido_app,
        pedido_whatsapp: true,
        loja_lat: ponto?.lat ?? null,
        loja_lng: ponto?.lng ?? null,
        faixas,
        aviso: f.aviso,
        quem: operador?.nome,
      });
      const novo = paraForm(r);
      setF(novo);
      setSalvo(novo);
      setAviso(r.ativo ? "Entrega ligada no site." : "Salvo. Entrega desligada: o site oferece só retirar na loja.");
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="grid gap-3">
      <div className="grid gap-1">
        <Interruptor ligado={f.ativo} aoMudar={(v) => mudar({ ativo: v })} rotulo={f.ativo ? "Fazemos entrega (taxa pela distância)" : "Entrega desligada: só retirar na loja"} />
        <Interruptor ligado={f.pedido_app} aoMudar={(v) => mudar({ pedido_app: v })} rotulo="Guardar cada pedido no app, com número (aparece no PDV, aba “Site”)" />
        <p className="text-xs text-texto-suave">O cliente tem um botão só: “Fazer pedido no WhatsApp”. A mensagem sai padronizada, com nome, WhatsApp, endereço, bairro e referência.</p>
      </div>

      <Campo rotulo="Ponto de saída (a loja)" ajuda="Aperte o botão estando na loja, ou cole a localização do Google Maps. A distância é medida em linha reta daqui até o cliente.">
        {(id) => (
          <div className="flex flex-wrap gap-2">
            <Input id={id} className="min-w-0 flex-1" value={f.ponto} maxLength={60} placeholder="-3.6812, -53.7301" onChange={(e) => mudar({ ponto: e.target.value })} />
            <Button variant="contorno" onClick={usarAqui} disabled={buscando}>
              <LocateFixed className="size-4" /> {buscando ? "Buscando…" : "Usar onde estou"}
            </Button>
          </div>
        )}
      </Campo>
      {ponto && (
        <a href={`https://www.google.com/maps?q=${ponto.lat},${ponto.lng}`} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-marrom underline">
          Conferir o ponto no mapa
        </a>
      )}

      <div className="grid gap-2">
        <p className="text-sm font-semibold text-verde">Taxa por distância</p>
        <p className="text-xs text-texto-suave">Cada faixa vale até aqueles km. Acima da última, o site diz “fora da área”. Como é linha reta, deixe uma folga.</p>
        {f.faixas.map((fx, i) => (
          <div key={i} className="flex items-end gap-2">
            <Campo rotulo={i === 0 ? "Até (km)" : ""} className="w-28">
              {(id) => <Input id={id} inputMode="decimal" value={fx.ate_km} maxLength={6} placeholder="3" onChange={(e) => mudarFaixa(i, { ate_km: e.target.value })} aria-label={`Faixa ${i + 1}: até quantos km`} />}
            </Campo>
            <Campo rotulo={i === 0 ? "Taxa (R$)" : ""} className="w-32">
              {(id) => <Input id={id} inputMode="decimal" value={fx.taxa} maxLength={8} placeholder="5,00" onChange={(e) => mudarFaixa(i, { taxa: e.target.value })} aria-label={`Faixa ${i + 1}: taxa`} />}
            </Campo>
            <Button variant="contorno" size="sm" className="mb-1" aria-label={`Tirar a faixa ${i + 1}`} onClick={() => mudar({ faixas: f.faixas.filter((_, j) => j !== i) })}>
              <Trash2 className="size-4" />
            </Button>
          </div>
        ))}
        <div>
          <Button variant="contorno" size="sm" onClick={() => mudar({ faixas: [...f.faixas, { ate_km: "", taxa: "" }] })}>
            <Plus className="size-4" /> Adicionar faixa
          </Button>
        </div>
      </div>

      <Campo rotulo="Aviso da entrega (opcional)" ajuda="Aparece para o cliente na hora de escolher a entrega.">
        {(id) => <Input id={id} value={f.aviso} maxLength={300} placeholder="Ex.: Entregas das 18h à meia-noite" onChange={(e) => mudar({ aviso: e.target.value })} />}
      </Campo>

      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {aviso && !mudou && <Aviso tom="sucesso">{aviso}</Aviso>}
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => void salvar()} disabled={salvando}>
          <Save className="size-4" /> {salvando ? "Salvando…" : "Salvar entrega"}
        </Button>
        {mudou ? (
          <span className="text-sm font-semibold text-marrom">Mudanças ainda não salvas.</span>
        ) : (
          inicial.atualizado_por && <span className="text-xs text-texto-suave">Última mudança: {inicial.atualizado_por}, {dataHoraBR(inicial.atualizado_em ?? "")}</span>
        )}
      </div>
    </div>
  );
}
