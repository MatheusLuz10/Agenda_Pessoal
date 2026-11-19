import { NavLink, Outlet } from "react-router-dom";
import { useSoPedidos } from "@/modules/deu-sede/soPedidos";
import { rota } from "@/modules/deu-sede/config/modules";
import { cn } from "@/lib/utils";

export function ComprasLayout() {
  const podeVerRecebimentos = useSoPedidos() === false;

  return (
    <>
      <nav aria-label="Seções de compras" className="mb-4 flex gap-2 rounded-2xl border border-linha bg-superficie p-1.5">
        <NavLink
          to={rota("pedidos")}
          className={({ isActive }) => cn(
            "flex min-h-11 flex-1 items-center justify-center rounded-xl px-3 text-center text-sm font-semibold transition-colors",
            isActive ? "bg-amarelo text-verde" : "text-texto-suave hover:bg-offwhite hover:text-verde",
          )}
        >
          Pedidos de compra
        </NavLink>
        {podeVerRecebimentos && (
          <NavLink
            to={rota("recebimentos")}
            className={({ isActive }) => cn(
              "flex min-h-11 flex-1 items-center justify-center rounded-xl px-3 text-center text-sm font-semibold transition-colors",
              isActive ? "bg-amarelo text-verde" : "text-texto-suave hover:bg-offwhite hover:text-verde",
            )}
          >
            Recebimentos
          </NavLink>
        )}
      </nav>
      <Outlet />
    </>
  );
}
