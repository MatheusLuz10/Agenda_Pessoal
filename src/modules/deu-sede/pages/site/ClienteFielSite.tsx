import { useMemo, useState } from "react";
import { Gift, MessageCircle, Save, Sparkles } from "lucide-react";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Badge } from "@/modules/deu-sede/components/ui/badge";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Card } from "@/modules/deu-sede/components/ui/card";
import { Campo, Input, Interruptor } from "@/modules/deu-sede/components/ui/input";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import { useCadastros } from "@/modules/deu-sede/data/hooks";
import { dataBR, dataHoraBR, moeda, numero } from "@/modules/deu-sede/domain/formatos";
import {
  foneBonito,
  linkPremioWhatsapp,
  mensagemPremio,
  premiosDoSaldo,
  type ConfigFidelidade,
  type DadosFidelidade,
} from "@/modules/deu-sede/domain/fidelidade";
import { useSenha } from "@/modules/deu-sede/senha";

// CLIENTE FIEL (0102): o ADM liga o programa, escolhe o prêmio (ex.: a
// latinha) e os números. Embaixo, os clientes com pontos (com o botão de
// avisar no WhatsApp quem já tem prêmio) e as últimas trocas.

interface Form {
  ativo: boolean;
  pontos_por_real: string;
  pontos_premio: string;
  premio_produto_id: string;
  validade_dias: string;
  balcao_ativo: boolean;
}

const txt = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n).replace(".", ","));
const lerNum = (s: string) => {
  const t = s.trim().replace(/\s/g, "").replace(",", ".");
  return t === "" || Number.isNaN(Number(t)) ? null : Number(t);
};
const paraForm = (c: ConfigFidelidade): Form => ({
  ativo: c.ativo,
  pontos_por_real: txt(c.pontos_por_real),
  pontos_premio: txt(c.pontos_premio),
  premio_produto_id: c.premio_produto_id ?? "",
  validade_dias: txt(c.validade_dias),
  balcao_ativo: c.balcao_ativo,
});

export function ClienteFielSite({ loja }: { loja?: string }) {
  const { dados, erro } = useConsulta<DadosFidelidade>("fidelidade_dados", {});
  return (
    <Card className="grid gap-3 p-4">
      <p className="flex items-center gap-2 font-semibold text-verde">
        <Gift className="size-5" /> Cliente fiel (pontos)
      </p>
      {erro ? <Aviso tom="erro">{erro}</Aviso> : !dados ? <Carregando /> : <Editor inicial={dados} loja={loja} />}
    </Card>
  );
}

function Editor({ inicial, loja }: { inicial: DadosFidelidade; loja?: string }) {
  const { operador } = useSenha();
  const cadastros = useCadastros();
  const [dados, setDados] = useState(inicial);
  const [f, setF] = useState<Form>(() => paraForm(inicial.config));
  const [salvo, setSalvo] = useState<Form>(() => paraForm(inicial.config));
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const mudou = JSON.stringify(f) !== JSON.stringify(salvo);
  const mudar = (x: Partial<Form>) => setF((v) => ({ ...v, ...x }));

  // só produtos ativos (os inativos ficam de fora)
  const produtos = useMemo(
    () => (cadastros.dados?.produtos ?? []).filter((p) => p.ativo).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    [cadastros.dados],
  );
  const escolhido = produtos.find((p) => p.id === f.premio_produto_id);
  const custoPremio = escolhido ? (escolhido.custo_referencia ?? (dados.premio?.produto_id === escolhido.id ? dados.premio.custo : null)) : null;
  const porReal = lerNum(f.pontos_por_real);
  const pontosPremio = lerNum(f.pontos_premio);
  // quanto do que o cliente gastou volta como prêmio
  const gastoParaPremio = porReal && pontosPremio ? pontosPremio / porReal : null;
  const devolve = custoPremio && gastoParaPremio ? (Number(custoPremio) / gastoParaPremio) * 100 : null;

  async function salvar() {
    setErro(null);
    setAviso(null);
    if (porReal === null || porReal <= 0) return setErro("Pontos por real: use um número maior que zero (ex.: 1).");
    if (pontosPremio === null || pontosPremio < 1 || !Number.isInteger(pontosPremio)) return setErro("Pontos do prêmio: use um número inteiro (ex.: 100).");
    const validade = lerNum(f.validade_dias);
    if (validade === null || validade < 1 || !Number.isInteger(validade)) return setErro("Validade: use dias inteiros (ex.: 90).");
    setSalvando(true);
    try {
      const r = await executar<DadosFidelidade>("fidelidade_salvar", {
        ativo: f.ativo,
        pontos_por_real: porReal,
        pontos_premio: pontosPremio,
        premio_produto_id: f.premio_produto_id || null,
        validade_dias: validade,
        balcao_ativo: f.balcao_ativo,
        quem: operador?.nome,
      });
      setDados(r);
      const novo = paraForm(r.config);
      setF(novo);
      setSalvo(novo);
      setAviso(!r.config.ativo ? "Salvo. Programa de pontos desligado." : r.config.premio_produto_id ? "Programa de pontos salvo." : "Salvo. Falta escolher o produto do prêmio para liberar as trocas e mostrar os pontos no site.");
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  const comPremio = dados.clientes.filter((c) => premiosDoSaldo(c.saldo, dados.config.pontos_premio) > 0);

  return (
    <div className="grid gap-3">
      <p className="text-xs text-texto-suave">
        O cliente junta pontos pelo WhatsApp dele. Só conta pedido do site que virou venda no PDV. A troca dá baixa nos pontos e no estoque do prêmio, sem
        mexer no preço e sem passar pelo caixa.
      </p>
      <div className="grid gap-1">
        <Interruptor ligado={f.ativo} aoMudar={(v) => mudar({ ativo: v })} rotulo={f.ativo ? "Programa de pontos ligado" : "Programa de pontos desligado (some do site)"} />
        <Interruptor
          ligado={f.balcao_ativo}
          aoMudar={(v) => mudar({ balcao_ativo: v })}
          rotulo={f.balcao_ativo ? "Compras no balcão também ganham pontos" : "Compras no balcão não ganham pontos (só pedidos do site)"}
        />
        <p className="text-xs text-texto-suave">No balcão, o atendente digita o WhatsApp do cliente em “Cliente”, na venda.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Campo rotulo="Pontos a cada R$ 1" ajuda="Ex.: 1 (R$ 30 de compra = 30 pontos)">
          {(id) => <Input id={id} inputMode="decimal" value={f.pontos_por_real} maxLength={6} onChange={(e) => mudar({ pontos_por_real: e.target.value })} />}
        </Campo>
        <Campo rotulo="Pontos para o prêmio" ajuda="Ex.: 100">
          {(id) => <Input id={id} inputMode="numeric" value={f.pontos_premio} maxLength={6} onChange={(e) => mudar({ pontos_premio: e.target.value })} />}
        </Campo>
        <Campo rotulo="Pontos valem por (dias)" ajuda="Cada compra vence depois desses dias">
          {(id) => <Input id={id} inputMode="numeric" value={f.validade_dias} maxLength={4} onChange={(e) => mudar({ validade_dias: e.target.value })} />}
        </Campo>
      </div>

      <Campo
        rotulo="Produto do prêmio"
        ajuda={escolhido ? `Custo: ${moeda(custoPremio)} · Preço de venda: ${moeda(escolhido.preco_venda)} (não muda)` : "Escolha a latinha (ou outro produto) que o cliente ganha. Sem prêmio escolhido, os pontos não aparecem no site."}
      >
        {(id) => (
          <select
            id={id}
            value={f.premio_produto_id}
            onChange={(e) => mudar({ premio_produto_id: e.target.value })}
            className="h-11 rounded-xl border border-linha bg-superficie px-3 text-verde"
          >
            <option value="">Escolher produto…</option>
            {produtos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </select>
        )}
      </Campo>
      {dados.sugestao && dados.sugestao.produto_id !== f.premio_produto_id && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-marrom">
          <Sparkles className="size-4" />
          <span>
            Sugestão: <strong>{dados.sugestao.nome}</strong>, a lata de menor custo ({moeda(dados.sugestao.custo)}).
          </span>
          <Button variant="contorno" size="sm" onClick={() => mudar({ premio_produto_id: dados.sugestao!.produto_id })}>
            Usar a sugestão
          </Button>
        </div>
      )}
      {devolve !== null && gastoParaPremio !== null && (
        <p className="text-sm text-verde">
          O cliente ganha o prêmio a cada {moeda(gastoParaPremio)} em compras. Você devolve cerca de <strong>{numero(devolve, 1)}%</strong> do que ele gastou.
        </p>
      )}

      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {aviso && !mudou && <Aviso tom="sucesso">{aviso}</Aviso>}
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => void salvar()} disabled={salvando}>
          <Save className="size-4" /> {salvando ? "Salvando…" : "Salvar pontos"}
        </Button>
        {mudou ? (
          <span className="text-sm font-semibold text-marrom">Mudanças ainda não salvas.</span>
        ) : (
          dados.config.atualizado_por && (
            <span className="text-xs text-texto-suave">
              Última mudança: {dados.config.atualizado_por}, {dataHoraBR(dados.config.atualizado_em ?? "")}
            </span>
          )
        )}
      </div>

      <div className="grid gap-2 border-t border-linha pt-3">
        <p className="text-sm font-semibold text-verde">
          Clientes com pontos ({dados.clientes.length}){comPremio.length > 0 && <span className="text-marrom"> · {comPremio.length} com prêmio para trocar</span>}
        </p>
        {dados.clientes.length === 0 ? (
          <p className="text-xs text-texto-suave">Ninguém juntou pontos ainda.</p>
        ) : (
          <ul className="grid gap-1.5">
            {dados.clientes.slice(0, 50).map((c) => {
              const premios = premiosDoSaldo(c.saldo, dados.config.pontos_premio);
              const link = premios > 0 ? linkPremioWhatsapp(c.telefone, mensagemPremio({ nome: c.nome, saldo: c.saldo, premio: dados.premio?.nome, premios, loja })) : null;
              return (
                <li key={c.telefone} className="flex flex-wrap items-center gap-2 rounded-xl bg-offwhite/60 px-3 py-2 text-sm">
                  <span className="font-medium text-verde">{c.nome ? `${c.nome} · ` : ""}{foneBonito(c.telefone)}</span>
                  <Badge tone={premios > 0 ? "amarelo" : "neutro"}>{c.saldo} pontos</Badge>
                  {c.vence_em && <span className="text-xs text-texto-suave">{c.a_vencer} vencem em {dataBR(c.vence_em)}</span>}
                  {link && (
                    <a
                      href={link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-xl bg-verde px-3 text-sm font-semibold text-creme hover:bg-verde-700"
                    >
                      <MessageCircle className="size-4" /> Avisar no WhatsApp
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {dados.trocas.length > 0 && (
        <div className="grid gap-1.5 border-t border-linha pt-3">
          <p className="text-sm font-semibold text-verde">Últimas trocas ({dados.totais.trocas} no total)</p>
          <ul className="grid gap-1 text-sm">
            {dados.trocas.slice(0, 10).map((t) => (
              <li key={t.id} className="text-verde">
                {dataHoraBR(t.quando)} · {foneBonito(t.telefone)} · {t.produto ?? "Prêmio"} ({t.pontos} pontos{t.custo !== null ? `, custo ${moeda(t.custo)}` : ""})
                {t.quem ? ` · ${t.quem}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
