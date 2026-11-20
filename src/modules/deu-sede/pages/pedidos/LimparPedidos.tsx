import { useState } from "react";
import { Eraser } from "lucide-react";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { Button } from "@/modules/deu-sede/components/ui/button";
import { Dialogo } from "@/modules/deu-sede/components/ui/dialogo";
import { StatusPedido } from "@/modules/deu-sede/components/ui/status-badge";
import { executar, useConsulta } from "@/modules/deu-sede/data/cliente";
import type { PedidoResumo } from "@/modules/deu-sede/data/tipos";
import { dataBR, moeda } from "@/modules/deu-sede/domain/formatos";
import { useSenha } from "@/modules/deu-sede/senha";

// LIMPAR PEDIDOS (0060): para quem só lança por nota. Lista TODOS os
// pedidos; os que têm recebimento vêm desmarcados (o banco não deixa
// apagar, porque o recebimento mexeu no estoque).
// compra avulsa de nota fica "recebido" sem recebimento de verdade: pode apagar
const recebido = (p: PedidoResumo) => !p.nota_entrada_id && (p.status === "recebido" || p.status === "parcialmente_recebido");

export function LimparPedidos() {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <Button variant="contorno" onClick={() => setAberto(true)} title="Apagar pedidos que sobraram (testes, não usados, compra avulsa)">
        <Eraser className="size-4" /> Limpar pedidos
      </Button>
      {aberto && <Janela aoFechar={() => setAberto(false)} />}
    </>
  );
}

function Janela({ aoFechar }: { aoFechar: () => void }) {
  const { dados, erro } = useConsulta<PedidoResumo[]>("listar_pedidos", {});
  const { confirmarComSenha } = useSenha();
  const [marcados, setMarcados] = useState<Set<string> | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<string | null>(null);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const lista = dados ?? [];
  const sel = marcados ?? new Set(lista.filter((p) => !recebido(p)).map((p) => p.id));
  const alternar = (id: string) => {
    const n = new Set(sel);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setMarcados(n);
  };

  async function apagar() {
    if (!sel.size || enviando) return;
    if (!(await confirmarComSenha(`Apagar ${sel.size} ${sel.size === 1 ? "pedido" : "pedidos"} de vez`))) return;
    setEnviando(true);
    setErroAcao(null);
    try {
      const r = await executar<{ excluidos: string[]; bloqueados: { numero: string; motivo: string }[] }>("excluir_pedidos", { ids: [...sel] });
      const partes = [`${r.excluidos.length} ${r.excluidos.length === 1 ? "pedido apagado" : "pedidos apagados"}${r.excluidos.length ? `: ${r.excluidos.join(", ")}` : ""}.`];
      if (r.bloqueados.length) partes.push(`Ficaram: ${r.bloqueados.map((b) => `${b.numero} (${b.motivo})`).join("; ")}.`);
      setResultado(partes.join(" "));
      setMarcados(new Set());
    } catch (e) {
      setErroAcao((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialogo
      aberto
      titulo="Limpar pedidos"
      aoFechar={aoFechar}
      rodape={
        <>
          <Button variant="contorno" onClick={aoFechar}>
            Fechar
          </Button>
          {!resultado && (
            <Button variant="perigo" disabled={!sel.size || enviando} onClick={() => void apagar()}>
              {enviando ? "Apagando…" : `Apagar ${sel.size} de vez`}
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-texto">
          Apaga do banco de dados os pedidos marcados, com os itens, o histórico e a conta a pagar deles. O estoque não muda (quem dá entrada é a nota).
          Pedido com recebimento não pode ser apagado. Não dá para desfazer.
        </p>
        {resultado && <Aviso tom="sucesso">{resultado}</Aviso>}
        {(erro || erroAcao) && <Aviso tom="erro">{erro || erroAcao}</Aviso>}
        {!dados && !erro && <Carregando />}
        {dados && lista.length === 0 && <p className="text-sm text-texto-suave">Nenhum pedido no banco de dados.</p>}
        {lista.length > 0 && (
          <ul className="max-h-[50vh] divide-y divide-linha overflow-y-auto rounded-xl border border-linha">
            {lista.map((p) => (
              <li key={p.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2">
                  <input type="checkbox" className="size-4 accent-verde" checked={sel.has(p.id)} disabled={recebido(p)} onChange={() => alternar(p.id)} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium break-words text-verde">
                      {p.numero_formatado} · {p.fornecedor_nome}
                    </span>
                    <span className="text-xs text-texto-suave">
                      {dataBR(p.data_pedido)} · {moeda(p.valor_total)}
                      {p.nota_entrada_id && " · compra avulsa de nota (a nota continua)"}
                      {recebido(p) && " · tem recebimento (não dá para apagar)"}
                    </span>
                  </span>
                  <StatusPedido status={p.status} />
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialogo>
  );
}
