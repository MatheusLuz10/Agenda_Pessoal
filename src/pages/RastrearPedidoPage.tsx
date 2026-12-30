import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, PackageSearch, Search } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { supabase } from "@/lib/supabaseClient";
import { codigoCompleto, formatarCodigo } from "@/modules/deu-sede/domain/motoboyAcesso";
import { CartaoPedido, type PedidoVisto } from "@/pages/contato/CartaoPedido";
import { C } from "@/pages/contato/cores";
import { mensagemErro } from "@/pages/motoboy/sessao";
import { useTelaClara } from "@/pages/motoboy/telaClara";
import { Aviso, BotaoPrincipal, Campo, Erro, Moldura } from "@/pages/motoboy/ui";

// RASTREIO (0126): /contato/pedido e /contato/pedido/CODIGO. Quem pediu sem
// cadastro acompanha aquele pedido. Quando o PDV conclui, o código morre.

export function RastrearPedidoPage() {
  const { codigo = "" } = useParams();
  return <Rastrear key={codigo} codigo={codigoCompleto(codigo) ? formatarCodigo(codigo) : ""} />;
}

function Rastrear({ codigo }: { codigo: string }) {
  useTelaClara("Acompanhar pedido · DEU SEDE!");
  const navegar = useNavigate();
  const [texto, setTexto] = useState(codigo);
  // undefined = buscando; null = o código não vale mais
  const [pedido, setPedido] = useState<PedidoVisto | null | undefined>(undefined);
  const [erro, setErro] = useState<string | null>(null);

  const buscar = useCallback(async () => {
    if (!codigo || !supabase) return;
    const { data, error } = await supabase.rpc("deusede_site_rastrear", { p_codigo: codigo });
    if (error) return setErro(mensagemErro(new Error(error.message)));
    setErro(null);
    setPedido(data as PedidoVisto | null);
  }, [codigo]);

  useEffect(() => {
    const t0 = window.setTimeout(() => void buscar(), 0);
    const t = window.setInterval(() => document.visibilityState === "visible" && void buscar(), 20000);
    return () => {
      window.clearTimeout(t0);
      window.clearInterval(t);
    };
  }, [buscar]);

  function procurar() {
    if (!codigoCompleto(texto)) return setErro("O código tem 8 letras e números (ex.: K7QM-2XPA).");
    setErro(null);
    if (formatarCodigo(texto) === codigo) void buscar();
    else navegar(`/contato/pedido/${formatarCodigo(texto)}`, { replace: true });
  }

  return (
    <Moldura titulo="Acompanhar pedido" icone={<PackageSearch className="size-7" style={{ color: C.ouro }} />} subtitulo="Coloque o código que apareceu no fim do seu pedido." voltar="/contato">
      <form
        className="flex flex-col gap-3 p-4 pb-10"
        onSubmit={(e) => {
          e.preventDefault();
          procurar();
        }}
      >
        <Campo rotulo="Código do pedido" valor={texto} mudar={(v) => setTexto(formatarCodigo(v))} max={9} autoComplete="off" maiusculas />
        {erro && <Erro>{erro}</Erro>}
        <BotaoPrincipal tipo="submit">
          <Search className="size-5" /> Acompanhar
        </BotaoPrincipal>
        {codigo && pedido === undefined && !erro && <LoaderCircle className="mx-auto size-6 animate-spin" aria-label="Buscando" />}
        {codigo && pedido === null && <Aviso>Este código não vale mais. O pedido já foi entregue ou o código está errado.</Aviso>}
        {pedido && (
          <>
            <CartaoPedido p={pedido} />
            <p className="text-center text-[13px]" style={{ color: C.suave }}>
              Atualiza sozinho. O código vale até o pedido ser entregue.
            </p>
          </>
        )}
        <Link to="/contato/cadastro" className="text-center text-[14px] font-semibold underline" style={{ color: C.suave }}>
          Quer guardar seus pedidos? Cadastre-se
        </Link>
      </form>
    </Moldura>
  );
}
