import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import { ScanBarcode, ShieldCheck } from "lucide-react";
import { useSenha } from "@/modules/deu-sede/senha";
import { soVenda, TELA_DA_ATENDENTE } from "@/modules/deu-sede/soVenda";

// Atendente: só a venda do PDV (regra em soVenda.ts).

/** Envolve todas as rotas: a atendente fica no PDV; as outras telas pedem a senha de um administrador. */
export function TravaAtendente() {
  const { operador, autorizador, pedirSenha } = useSenha();
  const { pathname } = useLocation();
  if (!soVenda(operador, autorizador) || pathname === TELA_DA_ATENDENTE) return <Outlet />;
  if (pathname === "/") return <Navigate to={TELA_DA_ATENDENTE} replace />;
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-fundo p-6 text-center">
      <p className="text-lg font-semibold text-verde">A atendente usa só a venda do PDV.</p>
      <p className="max-w-sm text-sm text-texto-suave">Para abrir esta tela, um administrador digita a senha dele.</p>
      <div className="flex flex-wrap justify-center gap-2">
        <button
          type="button"
          onClick={() => void pedirSenha("deu-sede")}
          className="flex items-center gap-2 rounded-xl border border-linha bg-superficie px-4 py-2 font-semibold text-verde"
        >
          <ShieldCheck className="size-4" /> Senha de administrador
        </button>
        <Link to={TELA_DA_ATENDENTE} className="flex items-center gap-2 rounded-xl bg-amarelo px-4 py-2 font-semibold text-verde">
          <ScanBarcode className="size-4" /> Ir para o PDV
        </Link>
      </div>
    </div>
  );
}
