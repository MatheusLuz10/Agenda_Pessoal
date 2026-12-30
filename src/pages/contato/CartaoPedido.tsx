import { Bike, Check, ShoppingBag, X } from "lucide-react";
import { textoAgendado } from "@/modules/deu-sede/domain/agendamento";
import { codigoPedido, ROTULO_STATUS_SITE, type StatusPedidoSite } from "@/modules/deu-sede/domain/entrega";
import { dataHoraBR, moeda } from "@/modules/deu-sede/domain/formatos";
import { C } from "@/pages/contato/cores";

// Pedido do site visto pelo cliente (0126): no rastreio e no histórico.
export interface PedidoVisto {
  numero: number;
  criado_em: string;
  status: StatusPedidoSite;
  tipo: "entrega" | "retirada";
  motivo: string | null;
  agendado_para: string | null;
  entregue_em: string | null;
  subtotal: number;
  taxa_entrega: number | null;
  itens: { nome: string; quantidade: number; embalagem: string | null }[];
}

export function CartaoPedido({ p }: { p: PedidoVisto }) {
  const cancelado = p.status === "cancelado";
  const entregue = !cancelado && (p.status === "concluido" || !!p.entregue_em);
  const Icone = cancelado ? X : entregue ? Check : p.status === "saiu" ? Bike : ShoppingBag;
  const rotulo = entregue ? (p.tipo === "entrega" ? "Entregue" : "Retirado") : ROTULO_STATUS_SITE[p.status];
  return (
    <section className="flex flex-col gap-3 rounded-2xl p-4 ring-1" style={{ background: "#fff", color: C.tinta, ["--tw-ring-color" as string]: cancelado ? C.erro : C.linha }}>
      <div className="flex items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full" style={{ background: cancelado ? "#fde7e5" : entregue ? "#e8f6ec" : "#fff4d6", color: cancelado ? C.erro : entregue ? "#0f6b34" : C.dourado }}>
          <Icone className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="text-[12px] font-bold" style={{ color: C.suave }}>
            Pedido nº {codigoPedido(p.numero)} · {dataHoraBR(p.criado_em)}
          </p>
          <p className="text-[17px] leading-snug font-extrabold">{rotulo}</p>
          {p.agendado_para && !entregue && !cancelado && <p className="text-[13px] font-semibold">Agendado para {textoAgendado(p.agendado_para)}</p>}
          {cancelado && p.motivo && <p className="text-[13px]">{p.motivo}</p>}
        </div>
      </div>
      <ul className="text-[14px]">
        {p.itens.map((i, n) => (
          <li key={n}>
            {i.quantidade}x {i.nome}
            {i.embalagem ? ` (${i.embalagem})` : ""}
          </li>
        ))}
      </ul>
      <p className="border-t pt-2 text-[14px] font-bold" style={{ borderColor: C.linha }}>
        {p.tipo === "entrega" ? "Entrega" : "Retirada na loja"} · {moeda(Number(p.subtotal) + Number(p.taxa_entrega ?? 0))}
      </p>
    </section>
  );
}
