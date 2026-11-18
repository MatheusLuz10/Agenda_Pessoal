import { useEffect } from "react";
import { IconeChama } from "@/modules/braseiro/ilustracoes";
import { MenuCliente } from "@/modules/braseiro/cardapioCliente";
import { useCardapioPublico } from "@/modules/braseiro/cardapioClienteDados";
import "@/modules/braseiro/braseiro.css";

// Página pública do cardápio (/cardapio), aberta pelo QR code: sem login,
// sem senha, só leitura (migração 0045).
export function CardapioClientePage() {
  const { dados, erro } = useCardapioPublico();
  useEffect(() => {
    const antes = document.title;
    document.title = "Cardápio — BRASEIRO";
    return () => {
      document.title = antes;
    };
  }, []);
  if (dados) return <MenuCliente dados={dados} />;
  return (
    <div className="braseiro flex min-h-dvh flex-col items-center justify-center gap-3 px-6 text-center">
      <IconeChama className="h-14 w-12" />
      <p className="text-3xl font-black tracking-[0.25em] text-[var(--brs-vermelho)]">BRASEIRO</p>
      <p className={erro ? "max-w-sm text-sm text-white" : "text-sm text-[var(--brs-suave)]"}>{erro ?? "Abrindo o cardápio…"}</p>
    </div>
  );
}
