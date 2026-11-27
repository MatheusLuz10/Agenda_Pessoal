import { useCallback, useEffect, useState } from "react";
import { Bike, Check, ClipboardCopy, LocateFixed, MapPin, MessageCircle, RefreshCw, Save, X } from "lucide-react";
import { chamar, executar } from "@/modules/deu-sede/data/cliente";
import { lerDecimal } from "@/modules/deu-sede/domain/formatos";
import { FORMATOS } from "@/modules/braseiro/cardapio";
import { linkMapa, linkWhats, moeda, pegarLocalizacao, ROTULO_FORMA, ROTULO_STATUS, type FormaEntrega, type ItemPedido, type StatusPedido } from "@/modules/braseiro/entregas";
import { botao, botaoContorno, campoPequeno, useGravar } from "@/modules/braseiro/gerenciarComum";
import { BuscaBr, Cartao, Mensagens } from "@/modules/braseiro/gerenciarUi";
import { contemBusca } from "@/modules/deu-sede/domain/formatos";

// ENTREGAS do Braseiro (Gerenciar, migração 0074): pedidos que chegam pelo
// app (/pedir), aceitar/recusar, confirmar PIX, propostas dos motoboys,
// motoboys (aprovar/bloquear) e a configuração (local de retirada, taxas).

interface Config {
  aceitando: boolean;
  retirada_endereco: string;
  retirada_lat: number | null;
  retirada_lng: number | null;
  taxa_cliente: number;
  taxa_motoboy: number;
  acrescimo_debito_pct: number;
  acrescimo_credito_pct: number;
}
interface Proposta {
  id: string;
  valor: number;
  horario: string;
  status: "aberta" | "aceita" | "recusada";
  entregador: string;
  placa: string;
  livre: boolean;
}
interface PedidoAdm {
  id: string;
  numero: number;
  status: StatusPedido;
  cliente_nome: string;
  cliente_whatsapp: string;
  destino_texto: string;
  destino_lat: number;
  destino_lng: number;
  itens: ItemPedido[];
  observacoes: string;
  subtotal: number;
  taxa_entrega: number;
  acrescimo: number;
  total: number;
  pagamento: "antecipado" | "entrega";
  forma: FormaEntrega;
  troco_para: number | null;
  pago: boolean;
  motivo: string | null;
  taxa_motoboy: number | null;
  horario_combinado: string | null;
  criado_em: string;
  entregue_em: string | null;
  recebido_forma: string | null;
  entregador: { nome: string; placa: string; whatsapp: string } | null;
  propostas: Proposta[];
}
interface Motoboy {
  id: string;
  nome: string;
  whatsapp: string;
  placa: string;
  status: "pendente" | "aprovado" | "bloqueado";
  em_corrida: boolean;
  entregas: number;
  a_receber_hoje: number;
}
interface Painel {
  config: Config;
  pedidos: PedidoAdm[];
  entregadores: Motoboy[];
}

type Aba = "pedidos" | "motoboys" | "config";
const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

export function BraseiroEntregas() {
  const [d, setD] = useState<Painel | null>(null);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [aba, setAba] = useState<Aba>("pedidos");
  const [busca, setBusca] = useState("");
  const { gravar, erro, aviso, enviando } = useGravar();
  // atualiza sozinho (pedido novo, motoboy que aceitou)
  const carregar = useCallback(() => {
    chamar<Painel>("braseiro_entregas_painel", { dias: 1 }).then(
      (x) => {
        setD(x);
        setErroCarga(null);
      },
      (e: Error) => setErroCarga(e.message),
    );
  }, []);
  useEffect(() => {
    carregar();
    const t = setInterval(carregar, 15000);
    return () => clearInterval(t);
  }, [carregar]);
  const fazer = async (fn: Parameters<typeof executar>[0], p: object, ok: string) => {
    const r = await gravar(() => executar(fn, p), ok);
    carregar();
    return r;
  };

  if (!d) return <Mensagens erro={erroCarga} aviso={erroCarga ? null : "Carregando as entregas…"} />;
  const bate = (p: PedidoAdm) => contemBusca(busca, String(p.numero), p.cliente_nome, p.cliente_whatsapp, p.destino_texto, p.entregador?.nome, ...p.itens.map((i) => i.nome));
  const novos = d.pedidos.filter((p) => p.status === "recebido" && bate(p));
  const esperando = d.pedidos.filter((p) => p.status === "aceito" && bate(p));
  const rua = d.pedidos.filter((p) => p.status === "em_entrega" && bate(p));
  const fim = d.pedidos.filter((p) => ["entregue", "recusado", "cancelado"].includes(p.status) && bate(p));
  const pendentes = d.entregadores.filter((m) => m.status === "pendente").length;
  const origem = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <div className="grid gap-4">
      <Mensagens erro={erro ?? erroCarga} aviso={aviso} />
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            ["pedidos", `Pedidos (${novos.length + esperando.length + rua.length})`],
            ["motoboys", `Motoboys${pendentes ? ` · ${pendentes} novo${pendentes > 1 ? "s" : ""}` : ""}`],
            ["config", "Configurar"],
          ] as const
        ).map(([v, r]) => (
          <button key={v} type="button" aria-pressed={aba === v} onClick={() => setAba(v)} className={`h-10 rounded-lg px-3 text-sm font-semibold ${aba === v ? "bg-[var(--brs-vermelho)] text-white" : "border border-[var(--brs-linha)] text-[var(--brs-suave)]"}`}>
            {r}
          </button>
        ))}
        <span className={`ml-auto rounded-full px-3 py-1 text-xs font-bold ${d.config.aceitando ? "bg-[var(--brs-brasa)]/20 text-[var(--brs-chama)]" : "bg-[var(--brs-vermelho)]/20 text-[var(--brs-vermelho)]"}`}>
          {d.config.aceitando ? "Recebendo pedidos" : "Pedidos fechados"}
        </span>
        <button type="button" onClick={carregar} aria-label="Atualizar" className="flex size-10 items-center justify-center rounded-lg border border-[var(--brs-linha)] text-[var(--brs-suave)]">
          <RefreshCw className="size-4" />
        </button>
      </div>

      {aba === "pedidos" && (
        <>
          <BuscaBr valor={busca} aoMudar={setBusca} placeholder="Pesquisar nº, cliente, motoboy ou item" className="sm:max-w-md" />
          <Secao titulo={`Novos (${novos.length})`} vazio="Nenhum pedido novo." itens={novos}>
            {(p) => <PedidoCartao key={p.id} p={p} taxaPadrao={d.config.taxa_motoboy} enviando={enviando} fazer={fazer} />}
          </Secao>
          <Secao titulo={`Esperando motoboy (${esperando.length})`} vazio="Nenhuma corrida esperando." itens={esperando}>
            {(p) => <PedidoCartao key={p.id} p={p} taxaPadrao={d.config.taxa_motoboy} enviando={enviando} fazer={fazer} />}
          </Secao>
          <Secao titulo={`Em entrega (${rua.length})`} vazio="Nenhum motoboy na rua." itens={rua}>
            {(p) => <PedidoCartao key={p.id} p={p} taxaPadrao={d.config.taxa_motoboy} enviando={enviando} fazer={fazer} />}
          </Secao>
          <Secao titulo={`Hoje: finalizados (${fim.length})`} vazio="Nada finalizado hoje." itens={fim}>
            {(p) => <PedidoCartao key={p.id} p={p} taxaPadrao={d.config.taxa_motoboy} enviando={enviando} fazer={fazer} />}
          </Secao>
          {fim.some((p) => p.status === "entregue") && (
            <p className="text-sm text-[var(--brs-suave)]">
              Hoje: {fim.filter((p) => p.status === "entregue").length} entregues · vendido {moeda(fim.filter((p) => p.status === "entregue").reduce((s, p) => s + Number(p.total), 0))} · a pagar aos motoboys{" "}
              <strong className="text-[var(--brs-chama)]">{moeda(fim.filter((p) => p.status === "entregue").reduce((s, p) => s + Number(p.taxa_motoboy ?? 0), 0))}</strong>
            </p>
          )}
        </>
      )}

      {aba === "motoboys" && (
        <Cartao titulo="Motoboys" subtitulo={`Eles se cadastram em ${origem}/entregador. Só pegam corrida depois de aprovados.`}>
          {!d.entregadores.length ? (
            <p className="text-sm text-[var(--brs-suave)]">Nenhum motoboy cadastrado ainda.</p>
          ) : (
            <ul className="divide-y divide-[var(--brs-linha)]">
              {d.entregadores.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-2 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-white">
                      {m.nome} {m.placa && <span className="text-xs font-normal text-[var(--brs-suave)]">· {m.placa}</span>}
                    </p>
                    <p className="text-xs text-[var(--brs-suave)]">
                      {m.status === "pendente" ? "Esperando aprovação" : m.status === "aprovado" ? (m.em_corrida ? "Em corrida agora" : "Aprovado, livre") : "Bloqueado"} · {m.entregas} entregas · a receber hoje {moeda(m.a_receber_hoje)} ·{" "}
                      <a href={linkWhats(m.whatsapp)} className="text-[var(--brs-chama)] underline">
                        WhatsApp
                      </a>
                    </p>
                  </div>
                  {m.status !== "aprovado" && (
                    <button type="button" disabled={enviando} onClick={() => void fazer("braseiro_entregas_motoboy", { id: m.id, status: "aprovado" }, `${m.nome} aprovado.`)} className={botao}>
                      <Check className="size-4" /> Aprovar
                    </button>
                  )}
                  {m.status !== "bloqueado" && (
                    <button type="button" disabled={enviando || m.em_corrida} onClick={() => window.confirm(`Bloquear ${m.nome}?`) && void fazer("braseiro_entregas_motoboy", { id: m.id, status: "bloqueado" }, `${m.nome} bloqueado.`)} className={botaoContorno}>
                      Bloquear
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Cartao>
      )}

      {aba === "config" && <ConfigCartao key={JSON.stringify(d.config)} c={d.config} origem={origem} enviando={enviando} fazer={fazer} />}
    </div>
  );
}

function Secao({ titulo, vazio, itens, children }: { titulo: string; vazio: string; itens: PedidoAdm[]; children: (p: PedidoAdm) => React.ReactNode }) {
  return (
    <section className="grid gap-2">
      <h3 className="text-sm font-bold tracking-wide text-[var(--brs-chama)] uppercase">{titulo}</h3>
      {itens.length ? itens.map(children) : <p className="text-sm text-[var(--brs-suave)]">{vazio}</p>}
    </section>
  );
}

type Fazer = (fn: Parameters<typeof executar>[0], p: object, ok: string) => Promise<boolean>;

function PedidoCartao({ p, taxaPadrao, enviando, fazer }: { p: PedidoAdm; taxaPadrao: number; enviando: boolean; fazer: Fazer }) {
  const [taxa, setTaxa] = useState(String(Number(taxaPadrao)).replace(".", ","));
  const motivo = (acao: string) => {
    const m = window.prompt(`Motivo (o cliente vê) para ${acao} o pedido nº ${p.numero}:`);
    return m && m.trim().length >= 3 ? m.trim() : null;
  };
  const final = ["entregue", "recusado", "cancelado"].includes(p.status);
  return (
    <article className={`grid gap-2 rounded-2xl border p-4 ${p.status === "recebido" ? "border-[var(--brs-brasa)]" : "border-[var(--brs-linha)]"} bg-[var(--brs-carvao)]`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-black text-white">
            Nº {p.numero} · {p.cliente_nome}
          </p>
          <p className="text-xs text-[var(--brs-suave)]">
            {hora(p.criado_em)} · {ROTULO_STATUS[p.status]}
            {p.motivo ? ` · ${p.motivo}` : ""}
          </p>
        </div>
        <p className="text-right">
          <span className="block text-lg font-black text-[var(--brs-chama)]">{moeda(p.total)}</span>
          <span className="text-xs text-[var(--brs-suave)]">
            {p.pagamento === "antecipado" ? (p.pago ? "PIX antecipado · pago" : "PIX antecipado · NÃO confirmado") : `na entrega · ${ROTULO_FORMA[p.forma]}`}
            {p.troco_para ? ` · troco p/ ${moeda(p.troco_para)}` : ""}
          </span>
        </p>
      </div>
      <ul className="text-sm text-white">
        {p.itens.map((i, k) => (
          <li key={k}>
            {i.quantidade}× {i.nome}
            {i.formato ? ` (${FORMATOS.find((f) => f.valor === i.formato)?.curto})` : ""}
          </li>
        ))}
      </ul>
      {p.observacoes && <p className="text-sm text-[var(--brs-chama)]">Obs.: {p.observacoes}</p>}
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--brs-suave)]">
        <span className="flex items-center gap-1">
          <MapPin className="size-3.5" /> {p.destino_texto || "sem referência"}
        </span>
        <a href={linkMapa(p.destino_lat, p.destino_lng)} target="_blank" rel="noreferrer" className="text-[var(--brs-chama)] underline">
          ver destino no mapa
        </a>
        <a href={linkWhats(p.cliente_whatsapp)} className="flex items-center gap-1 text-[var(--brs-chama)] underline">
          <MessageCircle className="size-3.5" /> cliente
        </a>
      </p>
      {p.entregador && (
        <p className="flex items-center gap-1 text-sm text-white">
          <Bike className="size-4 text-[var(--brs-brasa)]" /> {p.entregador.nome}
          {p.entregador.placa && ` · ${p.entregador.placa}`} · {moeda(p.taxa_motoboy)}
          {p.horario_combinado ? ` · ${p.horario_combinado}` : ""}
          {p.status === "entregue" && p.recebido_forma && p.recebido_forma !== "antecipado" ? ` · recebeu no ${ROTULO_FORMA[p.recebido_forma as FormaEntrega] ?? p.recebido_forma}` : ""}
        </p>
      )}

      {p.status === "recebido" && (
        <div className="flex flex-wrap items-end gap-2 border-t border-[var(--brs-linha)] pt-3">
          {p.pagamento === "antecipado" && !p.pago && (
            <button type="button" disabled={enviando} onClick={() => void fazer("braseiro_entregas_pedido", { id: p.id, acao: "confirmar_pix" }, "PIX confirmado.")} className={botaoContorno}>
              <Check className="size-4" /> PIX caiu
            </button>
          )}
          <label className="text-xs text-[var(--brs-suave)]">
            Motoboy recebe (R$)
            <input className={`${campoPequeno} mt-1 w-24`} inputMode="decimal" value={taxa} onChange={(e) => setTaxa(e.target.value)} />
          </label>
          <button
            type="button"
            disabled={enviando || (p.pagamento === "antecipado" && !p.pago)}
            onClick={() => void fazer("braseiro_entregas_pedido", { id: p.id, acao: "aceitar", taxa_motoboy: lerDecimal(taxa) ?? taxaPadrao }, `Pedido nº ${p.numero} aceito: já aparece para os motoboys.`)}
            className={botao}
          >
            <Check className="size-4" /> Aceitar
          </button>
          <button
            type="button"
            disabled={enviando}
            onClick={() => {
              const m = motivo("recusar");
              if (m) void fazer("braseiro_entregas_pedido", { id: p.id, acao: "recusar", motivo: m }, `Pedido nº ${p.numero} recusado.`);
            }}
            className={botaoContorno}
          >
            <X className="size-4" /> Recusar
          </button>
        </div>
      )}

      {p.status === "aceito" && (
        <div className="grid gap-2 border-t border-[var(--brs-linha)] pt-3">
          <p className="text-xs text-[var(--brs-suave)]">Na lista dos motoboys por {moeda(p.taxa_motoboy)}. O primeiro que aceitar fica com ela, ou escolha uma proposta:</p>
          {p.propostas.filter((x) => x.status === "aberta").length === 0 ? (
            <p className="text-sm text-[var(--brs-suave)]">Nenhuma proposta.</p>
          ) : (
            <ul className="grid gap-1.5">
              {p.propostas
                .filter((x) => x.status === "aberta")
                .map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--brs-linha)] px-3 py-2 text-sm text-white">
                    <span className="min-w-0 flex-1">
                      <strong>{x.entregador}</strong> pede {moeda(x.valor)}
                      {x.horario ? ` · ${x.horario}` : ""}
                      {!x.livre && <span className="text-xs text-[var(--brs-suave)]"> · em outra corrida</span>}
                    </span>
                    <button type="button" disabled={enviando || !x.livre} onClick={() => void fazer("braseiro_entregas_escolher_proposta", { proposta_id: x.id }, `Corrida nº ${p.numero} para ${x.entregador}.`)} className={botao}>
                      Escolher
                    </button>
                  </li>
                ))}
            </ul>
          )}
        </div>
      )}

      {!final && p.status !== "recebido" && (
        <div className="flex flex-wrap gap-2 border-t border-[var(--brs-linha)] pt-3">
          {p.status === "em_entrega" && (
            <button type="button" disabled={enviando} onClick={() => window.confirm("Tirar a corrida deste motoboy e voltar para a lista?") && void fazer("braseiro_entregas_pedido", { id: p.id, acao: "devolver" }, "A corrida voltou para a lista.")} className={botaoContorno}>
              Voltar para a lista
            </button>
          )}
          <button
            type="button"
            disabled={enviando}
            onClick={() => {
              const m = motivo("cancelar");
              if (m) void fazer("braseiro_entregas_pedido", { id: p.id, acao: "cancelar", motivo: m }, `Pedido nº ${p.numero} cancelado.`);
            }}
            className={botaoContorno}
          >
            Cancelar pedido
          </button>
        </div>
      )}
    </article>
  );
}

function ConfigCartao({ c, origem, enviando, fazer }: { c: Config; origem: string; enviando: boolean; fazer: Fazer }) {
  const v = (n: number | null) => (n === null || n === undefined ? "" : String(Number(n)).replace(".", ","));
  const [aceitando, setAceitando] = useState(c.aceitando);
  const [endereco, setEndereco] = useState(c.retirada_endereco);
  const [lat, setLat] = useState<number | null>(c.retirada_lat === null ? null : Number(c.retirada_lat));
  const [lng, setLng] = useState<number | null>(c.retirada_lng === null ? null : Number(c.retirada_lng));
  const [taxaCli, setTaxaCli] = useState(v(c.taxa_cliente));
  const [taxaMoto, setTaxaMoto] = useState(v(c.taxa_motoboy));
  const [deb, setDeb] = useState(v(c.acrescimo_debito_pct));
  const [cred, setCred] = useState(v(c.acrescimo_credito_pct));
  const [erroLocal, setErroLocal] = useState<string | null>(null);
  const [copiado, setCopiado] = useState<string | null>(null);
  const copiar = async (t: string) => {
    try {
      await navigator.clipboard.writeText(t);
      setCopiado(t);
      setTimeout(() => setCopiado(null), 2000);
    } catch {
      /* sem permissão: o link está na tela */
    }
  };
  const links = [
    ["Link para o cliente pedir", `${origem}/pedir`],
    ["Link dos motoboys", `${origem}/entregador`],
  ] as const;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Cartao titulo="Links">
        <ul className="grid gap-2">
          {links.map(([r, l]) => (
            <li key={l} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="w-full text-xs text-[var(--brs-suave)]">{r}</span>
              <code className="min-w-0 flex-1 truncate rounded-lg bg-[var(--brs-preto)] px-2 py-2 text-white">{l}</code>
              <button type="button" onClick={() => void copiar(l)} className={botaoContorno}>
                <ClipboardCopy className="size-4" /> {copiado === l ? "Copiado" : "Copiar"}
              </button>
            </li>
          ))}
        </ul>
      </Cartao>
      <Cartao titulo="Entregas" subtitulo="O local de retirada é o mesmo para todas as corridas (aparece para os motoboys).">
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void fazer(
              "braseiro_entregas_salvar_config",
              {
                aceitando,
                retirada_endereco: endereco.trim(),
                retirada_lat: lat,
                retirada_lng: lng,
                taxa_cliente: lerDecimal(taxaCli) ?? 0,
                taxa_motoboy: lerDecimal(taxaMoto) ?? 0,
                acrescimo_debito_pct: lerDecimal(deb) ?? 0,
                acrescimo_credito_pct: lerDecimal(cred) ?? 0,
              },
              "Configuração das entregas salva.",
            );
          }}
        >
          <label className="flex items-center gap-2 text-sm text-white">
            <input type="checkbox" checked={aceitando} onChange={(e) => setAceitando(e.target.checked)} /> Recebendo pedidos pelo app
          </label>
          <label className="text-xs text-[var(--brs-suave)]">
            Local de retirada (endereço)
            <input className={`${campoPequeno} mt-1`} value={endereco} maxLength={200} onChange={(e) => setEndereco(e.target.value)} placeholder="Ex.: Rua X, 123 — Centro" />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={botaoContorno}
              onClick={async () => {
                setErroLocal(null);
                try {
                  const l = await pegarLocalizacao();
                  setLat(l.lat);
                  setLng(l.lng);
                } catch (e) {
                  setErroLocal((e as Error).message);
                }
              }}
            >
              <LocateFixed className="size-4" /> Usar a localização daqui (estou no Braseiro)
            </button>
            {lat !== null && lng !== null && (
              <a href={linkMapa(lat, lng)} target="_blank" rel="noreferrer" className="text-xs text-[var(--brs-chama)] underline">
                ver no mapa
              </a>
            )}
          </div>
          {erroLocal && <p className="text-xs text-[var(--brs-vermelho)]">{erroLocal}</p>}
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-[var(--brs-suave)]">
              Taxa de entrega (cliente paga)
              <input className={`${campoPequeno} mt-1`} inputMode="decimal" value={taxaCli} onChange={(e) => setTaxaCli(e.target.value)} />
            </label>
            <label className="text-xs text-[var(--brs-suave)]">
              Motoboy recebe por corrida
              <input className={`${campoPequeno} mt-1`} inputMode="decimal" value={taxaMoto} onChange={(e) => setTaxaMoto(e.target.value)} />
            </label>
            <label className="text-xs text-[var(--brs-suave)]">
              Acréscimo no débito (%)
              <input className={`${campoPequeno} mt-1`} inputMode="decimal" value={deb} onChange={(e) => setDeb(e.target.value)} />
            </label>
            <label className="text-xs text-[var(--brs-suave)]">
              Acréscimo no crédito (%)
              <input className={`${campoPequeno} mt-1`} inputMode="decimal" value={cred} onChange={(e) => setCred(e.target.value)} />
            </label>
          </div>
          <button className={botao} disabled={enviando}>
            <Save className="size-4" /> Salvar
          </button>
        </form>
      </Cartao>
    </div>
  );
}
