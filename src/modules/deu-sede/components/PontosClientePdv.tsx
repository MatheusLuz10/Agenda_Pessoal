import { useState } from "react";
import { Gift, MessageCircle } from "lucide-react";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { executar, recarregarConsulta, useConsulta } from "@/modules/deu-sede/data/cliente";
import { foneFidelidade, linkPremioWhatsapp, mensagemPremio, type PontosCliente } from "@/modules/deu-sede/domain/fidelidade";

// CLIENTE FIEL (0102) no PDV: com o WhatsApp do cliente na venda (pedido do
// site ou digitado em "Cliente"), avisa o atendente quando ele tem prêmio,
// troca em um toque (baixa os pontos e 1 unidade do prêmio no estoque) e
// abre o WhatsApp do cliente com a mensagem pronta (o atendente envia).

export function PontosClientePdv({ telefone, nome, quem }: { telefone: string; nome?: string; quem?: string }) {
  const tel = foneFidelidade(telefone);
  const { dados } = useConsulta<PontosCliente>("fidelidade_cliente", tel ? { telefone: tel } : null);
  const [trocando, setTrocando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [trocou, setTrocou] = useState<string | null>(null);
  if (!tel || !dados?.ativo) return null;
  if (!dados.saldo && !trocou) return null;

  const premios = dados.premios ?? 0;
  const premio = dados.premio?.nome;
  const link =
    premios > 0 ? linkPremioWhatsapp(tel, mensagemPremio({ nome: dados.nome ?? nome, saldo: dados.saldo, premio, premios })) : null;

  async function trocar() {
    setErro(null);
    setTrocando(true);
    try {
      const r = await executar<PontosCliente>("fidelidade_trocar", { telefone: tel, quem });
      setTrocou(`Entregue: 1 ${r.trocou ?? "prêmio"}. Sobram ${r.saldo} pontos.`);
      recarregarConsulta("fidelidade_cliente");
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setTrocando(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-amarelo bg-amarelo/20 px-4 py-2 text-sm text-verde sm:px-6" role="status">
      <Gift className="size-5 shrink-0 text-marrom" aria-hidden />
      <span className="min-w-0 flex-1">
        {trocou ? (
          <strong>{trocou}</strong>
        ) : dados.pode_trocar ? (
          <>
            <strong>Este cliente tem prêmio para trocar!</strong> {dados.saldo} pontos: vale {premios > 1 ? `${premios} × ` : "1 "}
            {premio ?? "prêmio"}.
          </>
        ) : premios > 0 && !premio ? (
          <>Cliente com {dados.saldo} pontos. Escolha o produto do prêmio em Site → Cliente fiel para liberar a troca.</>
        ) : (
          <>
            Cliente fiel: {dados.saldo} pontos. Faltam {dados.falta} para {premio ? `1 ${premio}` : "o prêmio"}.
          </>
        )}
        {erro && <span className="block font-medium text-perigo">{erro}</span>}
      </span>
      {dados.pode_trocar && !trocou && (
        <Button size="sm" variant="secundario" onClick={() => void trocar()} disabled={trocando}>
          <Gift className="size-4" /> {trocando ? "Trocando…" : `Trocar ${dados.pontos_premio} pontos`}
        </Button>
      )}
      {link && !trocou && (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-linha bg-superficie px-3 text-sm font-medium text-verde hover:bg-offwhite"
        >
          <MessageCircle className="size-4" /> Avisar no WhatsApp
        </a>
      )}
    </div>
  );
}
