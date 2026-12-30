import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { ANO_NOVO_LIGADO } from "@/components/anoNovoLigado";
import { FelizAnoNovo, FogosAnoNovo } from "@/components/AnoNovo";

// Pedido do dono (30/12): quando o cliente entra, aparece uma tela de fogos de
// 2027. Tocou, some; se não tocar, some sozinha em 3 segundos. Uma vez por
// abertura do app (também para quem chega direto pelo link ou QR code).
const ENTRADAS = ["/contato", "/contato/entrar"];
const DURACAO = 3000;
const SAIDA = 200;

export function AberturaAnoNovo() {
  const { pathname } = useLocation();
  const [feita, setFeita] = useState(false);
  if (!ANO_NOVO_LIGADO || feita || !ENTRADAS.includes(pathname)) return null;
  return <Tela aoFechar={() => setFeita(true)} />;
}

function Tela({ aoFechar }: { aoFechar: () => void }) {
  const [saindo, setSaindo] = useState(false);
  const fechar = useRef(aoFechar);
  useEffect(() => {
    const t = window.setTimeout(() => setSaindo(true), DURACAO - SAIDA);
    return () => window.clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!saindo) return;
    const t = window.setTimeout(() => fechar.current(), SAIDA);
    return () => window.clearTimeout(t);
  }, [saindo]);
  return (
    <button
      type="button"
      onClick={() => setSaindo(true)}
      aria-label="Feliz 2027! Tocar para continuar"
      className="fixed inset-0 z-[100] flex w-full cursor-pointer flex-col items-center justify-center gap-7 overflow-hidden bg-verde px-6 transition-opacity ease-out"
      style={{ opacity: saindo ? 0 : 1, transitionDuration: `${SAIDA}ms` }}
    >
      <FogosAnoNovo tela />
      <img src="/logo-deu-sede.webp" alt="" className="relative h-32 w-auto max-w-[70vw] object-contain" />
      <FelizAnoNovo grande />
      <span className="absolute bottom-[calc(env(safe-area-inset-bottom)+1.75rem)] text-[14px] font-semibold text-white/75">Toque para continuar</span>
    </button>
  );
}
