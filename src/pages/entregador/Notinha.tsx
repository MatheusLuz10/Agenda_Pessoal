import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { FUSO_LOJA, moeda } from "@/modules/deu-sede/domain/formatos";
import {
  ROTULO_PAGAMENTO_SITE,
  type FormaPagamentoSite,
} from "@/modules/deu-sede/domain/entrega";

// NOTINHA DA ENTREGA (dez/2026): o motoboy abre na tela do celular e o
// cliente pode tirar foto. Preto e branco, com a logo da DEU SEDE!.
// Não é documento fiscal.

export interface DadosNotinha {
  numero: number;
  nome: string;
  endereco: string;
  referencia: string;
  itens: {
    nome: string;
    quantidade: number;
    embalagem: string | null;
    preco?: number | null;
  }[];
  subtotal: number;
  taxa_entrega: number | null;
  forma_pagamento: FormaPagamentoSite;
  troco_para: number | null;
  entregue_em: string | null;
}

const n = (v: unknown) => Number(v ?? 0) || 0;

export function Notinha({
  p,
  aoFechar,
}: {
  p: DadosNotinha;
  aoFechar: () => void;
}) {
  useEffect(() => {
    const fechar = (e: KeyboardEvent) => e.key === "Escape" && aoFechar();
    window.addEventListener("keydown", fechar);
    return () => window.removeEventListener("keydown", fechar);
  }, [aoFechar]);

  const taxa = p.taxa_entrega === null ? null : n(p.taxa_entrega);
  const total = n(p.subtotal) + (taxa ?? 0);
  const troco =
    p.forma_pagamento === "dinheiro" && p.troco_para !== null
      ? n(p.troco_para) - total
      : null;
  const [abertaEm] = useState(() => new Date().toISOString());
  const quando = new Date(p.entregue_em ?? abertaEm).toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: FUSO_LOJA,
  });
  const tracos = <div className="my-2 border-t border-dashed border-black" />;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center overflow-y-auto bg-neutral-200 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Notinha do pedido ${p.numero}`}
    >
      <button
        type="button"
        onClick={aoFechar}
        className="mb-3 flex items-center gap-1.5 self-end rounded-full bg-black px-4 py-2 text-[14px] font-bold text-white"
      >
        <X className="size-4" /> Fechar
      </button>
      <div className="w-full max-w-[340px] bg-white px-5 py-6 font-mono text-[13px] leading-snug text-black shadow">
        <img
          src="/logo-deu-sede-slogan.webp"
          alt="DEU SEDE!"
          className="mx-auto mb-2 h-20 w-auto object-contain"
          style={{ filter: "grayscale(1) contrast(1.4)" }}
        />
        <p className="text-center text-[11px]">
          Distribuidora de bebidas · Uruará - PA
        </p>
        {tracos}
        <p className="text-center text-[15px] font-bold">
          Pedido nº {p.numero}
        </p>
        <p className="text-center text-[11px]">{quando}</p>
        {tracos}
        <p>
          <strong>Cliente:</strong> {p.nome}
        </p>
        <p>
          <strong>Entrega:</strong> {p.endereco}
        </p>
        {p.referencia && <p className="text-[12px]">Ref.: {p.referencia}</p>}
        {tracos}
        <ul className="flex flex-col gap-1">
          {p.itens.map((i, k) => {
            const preco =
              i.preco === null || i.preco === undefined ? null : n(i.preco);
            return (
              <li key={k}>
                <p>
                  {i.nome}
                  {i.embalagem && ` (${i.embalagem})`}
                </p>
                <p className="flex justify-between tabular-nums">
                  <span>
                    {n(i.quantidade)} x {preco === null ? "—" : moeda(preco)}
                  </span>
                  <span>
                    {preco === null ? "" : moeda(preco * n(i.quantidade))}
                  </span>
                </p>
              </li>
            );
          })}
        </ul>
        {tracos}
        <p className="flex justify-between tabular-nums">
          <span>Produtos</span>
          <span>{moeda(n(p.subtotal))}</span>
        </p>
        <p className="flex justify-between tabular-nums">
          <span>Taxa de entrega</span>
          <span>{taxa === null ? "a combinar" : moeda(taxa)}</span>
        </p>
        <p className="mt-1 flex justify-between text-[17px] font-bold tabular-nums">
          <span>Total</span>
          <span>{moeda(total)}</span>
        </p>
        {tracos}
        <p>
          <strong>Pagamento:</strong> {ROTULO_PAGAMENTO_SITE[p.forma_pagamento]}
        </p>
        {troco !== null && (
          <>
            <p className="flex justify-between tabular-nums">
              <span>Valor entregue</span>
              <span>{moeda(n(p.troco_para))}</span>
            </p>
            <p className="flex justify-between font-bold tabular-nums">
              <span>Troco</span>
              <span>{moeda(Math.max(troco, 0))}</span>
            </p>
          </>
        )}
        {tracos}
        <p className="text-center font-bold">Obrigado pela preferência!</p>
        <p className="text-center text-[12px]">A gente resolve!</p>
        <p className="mt-2 text-center text-[10px]">Não é documento fiscal.</p>
      </div>
    </div>
  );
}
