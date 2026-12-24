import { useState } from "react";
import { Bike, CalendarClock, Check, FileText, HandCoins, MapPin, Phone, Store, X } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { Input } from "@/modules/deu-sede/components/ui/input";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { PendenteOffline } from "@/modules/deu-sede/data/offline";
import type { ListaPedidosSite } from "@/modules/deu-sede/data/pedidosSite";
import { kmTexto, linkLocalizacao, ROTULO_PAGAMENTO_SITE, type PedidoSite, type StatusPedidoSite } from "@/modules/deu-sede/domain/entrega";
import { dataHoraBR, moeda } from "@/modules/deu-sede/domain/formatos";
import { liberadoParaMotoboy, textoAgendado } from "@/modules/deu-sede/domain/agendamento";
import { linkWhatsapp } from "@/modules/deu-sede/domain/site";
import { useSenha } from "@/modules/deu-sede/senha";
import { avisarMotoboys } from "@/pages/entregador/avisos";

// PEDIDOS DO SITE (0091): o que os clientes mandaram pelo site. Aceitar →
// (saiu para entrega) → "Receber no caixa" leva os itens e o frete para o
// PDV; o pedido fica concluído quando a venda for concluída.

const ETIQUETA: Record<StatusPedidoSite, { texto: string; tom: "amarelo" | "verde" | "marrom" | "perigo" | "neutro" }> = {
  novo: { texto: "Novo", tom: "perigo" },
  aceito: { texto: "Confirmado", tom: "amarelo" },
  saiu: { texto: "Saiu para entrega", tom: "marrom" },
  concluido: { texto: "Concluído", tom: "verde" },
  cancelado: { texto: "Cancelado", tom: "neutro" },
};

const AVISO_CLIENTE: Partial<Record<StatusPedidoSite, (p: PedidoSite) => string>> = {
  aceito: (p) =>
    p.agendado_para
      ? `Olá, ${p.nome.split(" ")[0]}! Recebemos o seu Pix. O pedido nº ${p.numero} está confirmado para ${textoAgendado(p.agendado_para)}.`
      : `Olá, ${p.nome.split(" ")[0]}! Seu pedido nº ${p.numero} foi aceito e já estamos separando.`,
  saiu: (p) => `Olá, ${p.nome.split(" ")[0]}! Seu pedido nº ${p.numero} saiu para entrega.`,
};

export function PedidosSitePainel({ aoReceber }: { aoReceber: (p: PedidoSite) => void }) {
  const [historico, setHistorico] = useState(false);
  const lista = useConsulta<ListaPedidosSite>("site_pedidos_listar", historico ? { abertos: false, dias: 2 } : { abertos: true });
  const pedidos = lista.dados?.pedidos ?? [];
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-verde">Pedidos do site</h2>
          <p className="text-sm text-texto-suave">Chegam sozinhos (confere a cada 15 s, com aviso sonoro).</p>
        </div>
        <Button variant="contorno" size="sm" onClick={() => setHistorico((h) => !h)}>
          {historico ? "Ver só os abertos" : "Ver os últimos 2 dias"}
        </Button>
      </div>
      {lista.erro ? (
        <Aviso tom="erro">{lista.erro}</Aviso>
      ) : !lista.dados ? (
        <Carregando />
      ) : pedidos.length === 0 ? (
        <Card className="p-6 text-center text-texto-suave">{historico ? "Nenhum pedido nos últimos 2 dias." : "Nenhum pedido aberto. Quando um cliente mandar pelo site, ele aparece aqui."}</Card>
      ) : (
        pedidos.map((p) => <CartaoPedido key={p.id} p={p} aoReceber={aoReceber} />)
      )}
    </div>
  );
}

function CartaoPedido({ p, aoReceber }: { p: PedidoSite; aoReceber: (p: PedidoSite) => void }) {
  const { operador } = useSenha();
  const [erro, setErro] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  const [cancelando, setCancelando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const aberto = p.status === "novo" || p.status === "aceito" || p.status === "saiu";
  const taxa = p.taxa_entrega === null ? null : Number(p.taxa_entrega);
  const subtotal = Number(p.subtotal);
  const zapCliente = (msg: string) => linkWhatsapp(p.telefone, msg);
  const avisoAtual = AVISO_CLIENTE[p.status]?.(p);
  // 0112: agendado, pago antes no Pix (só o administrador aceita ou recusa)
  const agendado = !!p.agendado_para;
  const motoboyJaVe = liberadoParaMotoboy(p.agendado_para);

  async function verComprovante() {
    if (!p.comprovante || !supabase) return;
    const janela = window.open("", "_blank");
    const { data, error } = await supabase.storage.from("deusede-comprovantes").createSignedUrl(p.comprovante, 300);
    if (error || !data?.signedUrl) {
      janela?.close();
      return setErro("Não deu para abrir o comprovante agora. Tente de novo.");
    }
    if (janela) janela.location.href = data.signedUrl;
    else window.location.href = data.signedUrl;
  }

  async function mudar(status: StatusPedidoSite, extra: object = {}) {
    setErro(null);
    setGravando(true);
    try {
      await executar("site_pedido_status", { id: p.id, status, quem: operador?.nome, ...extra });
      // confirmado e é entrega: avisa os motoboys na barra do celular (0092)
      // agendado: os motoboys só veem 1 hora antes (o aviso vai pelo botão, na hora)
      if (status === "aceito" && p.tipo === "entrega" && motoboyJaVe) avisarMotoboys(p.id);
      setCancelando(false);
    } catch (e) {
      // sem internet: ficou guardado no aparelho e vai sozinho quando a internet voltar
      if (e instanceof PendenteOffline) {
        setErro("Sem internet: ficou guardado e vai sozinho quando a internet voltar.");
        return;
      }
      setErro((e as Error).message);
    } finally {
      setGravando(false);
    }
  }

  return (
    <Card className={`grid gap-3 p-4 ${p.status === "novo" && (!agendado || p.comprovante) ? "border-2 border-perigo" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="flex flex-wrap items-center gap-2 text-lg font-bold text-verde">
            Nº {p.numero} · {p.nome}
            <Badge tone={ETIQUETA[p.status].tom}>{ETIQUETA[p.status].texto}</Badge>
          </p>
          <p className="text-xs text-texto-suave">{dataHoraBR(p.criado_em)}</p>
        </div>
        {agendado && (
          <Badge tone="amarelo" className="gap-1 text-sm">
            <CalendarClock className="size-4" /> Agendado: {textoAgendado(p.agendado_para!)}
          </Badge>
        )}
        <Badge tone={p.tipo === "entrega" ? "marrom" : "neutro"} className="gap-1 text-sm">
          {p.tipo === "entrega" ? <Bike className="size-4" /> : <Store className="size-4" />} {p.tipo === "entrega" ? "Entrega" : "Retirar na loja"}
        </Badge>
      </div>

      <ul className="grid gap-1 rounded-xl bg-offwhite p-3 text-sm">
        {p.itens.map((i, n) => (
          <li key={n} className="flex justify-between gap-3">
            <span className="text-verde">
              <strong>{i.quantidade}x</strong> {i.nome}
              {i.embalagem && <span className="text-texto-suave"> ({i.embalagem})</span>}
            </span>
            <span className="tabular-nums text-texto-suave">{moeda(Number(i.preco) * Number(i.quantidade))}</span>
          </li>
        ))}
        <li className="mt-1 flex justify-between border-t border-linha pt-1">
          <span>Produtos</span>
          <span className="tabular-nums">{moeda(subtotal)}</span>
        </li>
        {p.tipo === "entrega" && (
          <li className="flex justify-between">
            <span>Entrega{p.distancia_km !== null ? ` (${kmTexto(Number(p.distancia_km))})` : ""}</span>
            <span className="tabular-nums">{taxa === null ? "a combinar" : moeda(taxa)}</span>
          </li>
        )}
        <li className="flex justify-between text-base font-bold text-verde">
          <span>Total</span>
          <span className="tabular-nums">{moeda(subtotal + (taxa ?? 0))}</span>
        </li>
        {agendado && p.pix_valor != null && (
          <li className="flex justify-between font-semibold text-marrom">
            <span>Pix pago antes (conferir no banco)</span>
            <span className="tabular-nums">{moeda(Number(p.pix_valor))}</span>
          </li>
        )}
      </ul>

      <div className="grid gap-1 text-sm text-verde">
        <p>
          <strong>Pagamento:</strong> {ROTULO_PAGAMENTO_SITE[p.forma_pagamento]}
          {p.forma_pagamento === "dinheiro" && p.troco_para !== null && ` · troco para ${moeda(Number(p.troco_para))}`}
        </p>
        {p.tipo === "entrega" && (
          <p>
            <strong>Endereço:</strong> {p.endereco}
            {p.referencia && <span className="text-texto-suave"> · Ref.: {p.referencia}</span>}
          </p>
        )}
        {p.observacao && (
          <p>
            <strong>Obs.:</strong> {p.observacao}
          </p>
        )}
        {agendado && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-offwhite p-2.5">
            {p.comprovante ? (
              <>
                <Button variant="secundario" size="sm" onClick={() => void verComprovante()}>
                  <FileText className="size-4" /> Ver comprovante do Pix
                </Button>
                {p.comprovante_em && <span className="text-xs text-texto-suave">enviado {dataHoraBR(p.comprovante_em)}</span>}
              </>
            ) : (
              <span className="font-semibold text-marrom">Esperando o cliente pagar o Pix e mandar o comprovante.</span>
            )}
          </div>
        )}
        {p.status === "cancelado" && p.motivo && <p className="text-perigo">Cancelado: {p.motivo}{agendado && p.comprovante ? " · devolva o Pix pelo banco" : ""}</p>}
        {p.tipo === "entrega" && p.status === "aceito" && !p.motoboy && (
          <p className="font-semibold text-marrom">
            {motoboyJaVe ? "🛵 Aguardando um motoboy pegar (já aparece na tela dos motoboys)." : "🛵 Aparece para os motoboys 1 hora antes do horário agendado."}
          </p>
        )}
        {p.motoboy && (
          <p>
            <strong>Motoboy:</strong> {p.motoboy}
            {p.entregue_em ? <Badge tone="verde" className="ml-2">entregou {dataHoraBR(p.entregue_em)}</Badge> : p.status === "saiu" && <span className="text-texto-suave"> · a caminho</span>}
          </p>
        )}
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {zapCliente("x") && (
            <a href={zapCliente(`Olá, ${p.nome.split(" ")[0]}! Sobre o seu pedido nº ${p.numero} no site da DEU SEDE!:`)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-marrom underline">
              <Phone className="size-4" /> {p.telefone}
            </a>
          )}
          {p.lat !== null && p.lng !== null && (
            <a href={linkLocalizacao(Number(p.lat), Number(p.lng))} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-marrom underline">
              <MapPin className="size-4" /> Abrir no mapa
            </a>
          )}
        </div>
      </div>

      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {aberto && !cancelando && (
        <div className="flex flex-wrap gap-2">
          {p.status === "novo" && (
            <Button onClick={() => void mudar("aceito")} disabled={gravando || (agendado && !p.comprovante)}>
              <Check className="size-4" /> {agendado ? "Pix conferido: aceitar" : "Confirmar pedido"}
            </Button>
          )}
          {agendado && p.status === "aceito" && p.tipo === "entrega" && !p.motoboy && motoboyJaVe && (
            <Button variant="secundario" onClick={() => avisarMotoboys(p.id)}>
              <Bike className="size-4" /> Avisar os motoboys
            </Button>
          )}
          {p.status !== "novo" && (
            <Button onClick={() => aoReceber(p)}>
              <HandCoins className="size-4" /> Entregue: receber no caixa
            </Button>
          )}
          {p.status === "aceito" && p.tipo === "entrega" && (
            <Button variant="secundario" onClick={() => void mudar("saiu")} disabled={gravando}>
              <Bike className="size-4" /> Saiu para entrega
            </Button>
          )}
          {avisoAtual && zapCliente("x") && (
            <a href={zapCliente(avisoAtual)} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center gap-2 rounded-xl border border-linha bg-superficie px-4 text-sm font-medium text-verde hover:bg-offwhite">
              Avisar o cliente
            </a>
          )}
          <Button variant="fantasma" onClick={() => setCancelando(true)}>
            <X className="size-4" /> {agendado && p.status === "novo" ? "Recusar" : "Não entregue / cancelar"}
          </Button>
        </div>
      )}
      {cancelando && (
        <div className="flex flex-wrap items-center gap-2">
          <Input aria-label="Motivo do cancelamento" className="min-w-0 flex-1" placeholder={agendado ? "Motivo (ex.: Pix não caiu, sem o produto)" : "Motivo (ex.: cliente desistiu, não atendeu)"} maxLength={200} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          <Button variant="perigo" onClick={() => void mudar("cancelado", { motivo })} disabled={gravando || motivo.trim().length < 3}>
            {agendado && p.status === "novo" ? "Recusar pedido" : "Cancelar pedido"}
          </Button>
          {agendado && p.comprovante && <p className="w-full text-xs text-texto-suave">O cliente já pagou: devolva o Pix pelo app do banco.</p>}
          <Button variant="contorno" onClick={() => setCancelando(false)}>
            Voltar
          </Button>
        </div>
      )}
    </Card>
  );
}
