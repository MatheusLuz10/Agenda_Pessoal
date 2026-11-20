import { useMemo, useState } from "react";
import { AvisoDaAba } from "@/modules/deu-sede/components/AvisoDaAba";
import { Link } from "react-router-dom";
import { PackageCheck, Undo2 } from "lucide-react";
import { PageHeader } from "@/modules/deu-sede/components/PageHeader";
import { Button, LinkBotao } from "@/modules/deu-sede/components/ui/button";
import { Confirmar } from "@/modules/deu-sede/components/ui/dialogo";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Aviso, Carregando, Vazio } from "@/modules/deu-sede/components/ui/aviso";
import { CampoBusca } from "@/modules/deu-sede/components/ui/filtros";
import { Secao } from "@/modules/deu-sede/components/ui/secao";
import { StatusPedido } from "@/modules/deu-sede/components/ui/status-badge";
import { rota } from "@/modules/deu-sede/config/modules";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import type { PedidoResumo, RecebimentoResumo } from "@/modules/deu-sede/data/tipos";
import { contemBusca, dataBR, moeda, numero } from "@/modules/deu-sede/domain/formatos";

export function RecebimentosPage() {
  const [buscaPendentes, setBuscaPendentes] = useState("");
  const [buscaHistorico, setBuscaHistorico] = useState("");
  const aguardando = useConsulta<PedidoResumo[]>("listar_pedidos", { aguardando_recebimento: true });
  const historico = useConsulta<RecebimentoResumo[]>("listar_recebimentos");
  // pedido que veio errado: volta para "Em elaboração" para corrigir (0052)
  const [devolvendo, setDevolvendo] = useState<PedidoResumo | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const pedidosFiltrados = useMemo(() => (aguardando.dados ?? []).filter((p) => contemBusca(buscaPendentes, p.numero_formatado, p.fornecedor_nome, p.data_pedido, p.previsao_entrega)), [aguardando.dados, buscaPendentes]);
  const recebimentosFiltrados = useMemo(() => (historico.dados ?? []).filter((r) => contemBusca(buscaHistorico, r.numero_formatado, r.pedido_numero, r.fornecedor_nome, r.nota_fiscal, r.data_recebimento)), [historico.dados, buscaHistorico]);

  return (
    <>
      <PageHeader
        title="Recebimentos"
        description="Conferência do que chegou de cada pedido. Nesta versão é só conferência e histórico, sem controle de estoque."
      />
      <AvisoDaAba chave="recebimentos" />
      <div className="grid gap-5">
        {aviso && <Aviso tom="sucesso">{aviso}</Aviso>}
        <Secao titulo="Aguardando entrega" descricao="Pedidos já enviados ao fornecedor." semPadding>
          {aguardando.erro && <Aviso tom="erro" className="mx-5 mb-4">{aguardando.erro}</Aviso>}
          {!aguardando.dados && !aguardando.erro && <Carregando />}
          {aguardando.dados && aguardando.dados.length > 0 && <div className="px-5 pb-3"><CampoBusca valor={buscaPendentes} aoMudar={setBuscaPendentes} placeholder="Pesquisar pedido ou fornecedor" /></div>}
          {aguardando.dados && aguardando.dados.length === 0 && (
            <div className="px-5 pb-5">
              <Vazio icone={PackageCheck} titulo="Nenhuma entrega pendente">
                Quando um pedido for enviado ao fornecedor, ele aparece aqui para conferência.
              </Vazio>
            </div>
          )}
          {aguardando.dados && aguardando.dados.length > 0 && pedidosFiltrados.length === 0 && <p className="px-5 pb-4 text-sm text-texto-suave">Nenhuma entrega corresponde à busca.</p>}
          {aguardando.dados && pedidosFiltrados.length > 0 && (
            <ul className="divide-y divide-linha">
              {pedidosFiltrados.map((p) => (
                <li key={p.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <Link to={rota("pedidos", p.id)} className="min-w-0">
                    <span className="block font-semibold text-verde">
                      {p.numero_formatado} · {p.fornecedor_nome}
                    </span>
                    <span className="text-sm text-texto-suave">
                      {dataBR(p.data_pedido)} · {moeda(p.valor_total)}
                      {p.previsao_entrega && ` · previsão ${dataBR(p.previsao_entrega)}`}
                      {Number(p.quantidade_pendente) > 0 && ` · ${numero(p.quantidade_pendente)} emb. pendentes`}
                    </span>
                  </Link>
                  <span className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
                    <StatusPedido status={p.status} />
                    {p.status !== "parcialmente_recebido" && (
                      <Button size="sm" variant="contorno" onClick={() => setDevolvendo(p)} title="Pedido veio errado: volta para corrigir (ou cancelar) em Pedidos de compra">
                        <Undo2 className="size-4" /> Devolver para correção
                      </Button>
                    )}
                    <LinkBotao size="sm" to={rota("recebimentos", "novo", p.id)}>
                      Conferir entrega
                    </LinkBotao>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Secao>

        <Secao titulo="Histórico de recebimentos" semPadding>
          {historico.erro && <Aviso tom="erro" className="mx-5 mb-4">{historico.erro}</Aviso>}
          {historico.dados && historico.dados.length === 0 && <p className="px-5 pb-4 text-sm text-texto-suave">Nenhum recebimento registrado ainda.</p>}
          {historico.dados && historico.dados.length > 0 && <div className="px-5 pb-3"><CampoBusca valor={buscaHistorico} aoMudar={setBuscaHistorico} placeholder="Pesquisar pedido, fornecedor ou nota fiscal" /></div>}
          {historico.dados && historico.dados.length > 0 && recebimentosFiltrados.length === 0 && <p className="px-5 pb-4 text-sm text-texto-suave">Nenhum recebimento corresponde à busca.</p>}
          {historico.dados && recebimentosFiltrados.length > 0 && (
            <ul className="divide-y divide-linha">
              {recebimentosFiltrados.map((r) => (
                <li key={r.id}>
                  <Link to={rota("pedidos", r.pedido_id)} className="flex flex-col gap-1 px-5 py-3 hover:bg-offwhite/60 sm:flex-row sm:items-center sm:justify-between">
                    <span>
                      <span className="block font-medium text-verde">
                        {r.numero_formatado} · pedido {r.pedido_numero} · {r.fornecedor_nome}
                      </span>
                      <span className="text-sm text-texto-suave">
                        {dataBR(r.data_recebimento)}
                        {r.nota_fiscal && ` · NF ${r.nota_fiscal}`} · {numero(r.total_recebido)} emb. recebidas
                        {Number(r.total_danificado) > 0 && ` · ${numero(r.total_danificado)} avariadas`}
                      </span>
                    </span>
                    <span className="flex gap-1">
                      {r.divergencias_preco > 0 && <Badge tone="amarelo">{r.divergencias_preco} divergência(s) de preço</Badge>}
                      <StatusPedido status={r.pedido_status} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Secao>
      </div>
      <Confirmar
        aberto={!!devolvendo}
        pedirMotivo
        rotuloMotivo="O que precisa ser corrigido?"
        titulo="Devolver o pedido para correção?"
        mensagem={
          devolvendo && (
            <p>
              O pedido <strong>{devolvendo.numero_formatado}</strong> ({devolvendo.fornecedor_nome}) sai do recebimento e volta para <strong>Em elaboração</strong> em
              Pedidos de compra, para corrigir e enviar de novo — ou cancelar. A conta a pagar dele é cancelada e entra de novo quando o pedido for reenviado.
            </p>
          )
        }
        textoConfirmar="Devolver"
        aoFechar={() => setDevolvendo(null)}
        aoConfirmar={async (motivo) => {
          if (!devolvendo) return;
          await executar("devolver_pedido_correcao", { id: devolvendo.id, motivo });
          setAviso(`Pedido ${devolvendo.numero_formatado} devolvido para correção. Abra em Pedidos de compra para corrigir ou cancelar.`);
        }}
      />
    </>
  );
}
