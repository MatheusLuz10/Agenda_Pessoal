import { useEffect, useState } from "react";
import { LoaderCircle, ReceiptText } from "lucide-react";
import { Navigate } from "react-router-dom";
import { supabase } from "@/lib/supabaseClient";
import { CartaoPedido, type PedidoVisto } from "@/pages/contato/CartaoPedido";
import { C } from "@/pages/contato/cores";
import { acessoDoCliente, sairDoSite } from "@/pages/contato/sessaoCliente";
import { mensagemErro } from "@/pages/motoboy/sessao";
import { useTelaClara } from "@/pages/motoboy/telaClara";
import { Erro, Moldura } from "@/pages/motoboy/ui";

// MEUS PEDIDOS (0126): /contato/pedidos. Só de quem entrou com WhatsApp e senha.

export function MeusPedidosPage() {
  useTelaClara("Meus pedidos · DEU SEDE!");
  const [acesso] = useState(acessoDoCliente);
  const [pedidos, setPedidos] = useState<(PedidoVisto & { id: string })[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [saiu, setSaiu] = useState(!acesso);

  useEffect(() => {
    if (!acesso || !supabase) return;
    let vivo = true;
    supabase.rpc("deusede_site_meus_pedidos", { p_acesso: acesso }).then(
      ({ data, error }) => {
        if (!vivo) return;
        if (error) return setErro(mensagemErro(new Error(error.message)));
        const r = data as { ok: boolean; pedidos?: (PedidoVisto & { id: string })[] };
        // a loja liberou senha nova: precisa entrar de novo
        if (!r.ok) {
          sairDoSite();
          return setSaiu(true);
        }
        setPedidos(r.pedidos ?? []);
      },
      (e) => vivo && setErro(mensagemErro(e)),
    );
    return () => {
      vivo = false;
    };
  }, [acesso]);

  if (saiu) return <Navigate to="/contato/entrar" replace />;
  return (
    <Moldura titulo="Meus pedidos" icone={<ReceiptText className="size-7" style={{ color: C.ouro }} />} voltar="/contato">
      <div className="flex flex-col gap-3 p-4 pb-10">
        {erro ? <Erro>{erro}</Erro> : !pedidos ? <LoaderCircle className="mx-auto size-6 animate-spin" aria-label="Carregando" /> : null}
        {pedidos?.length === 0 && <p className="py-8 text-center" style={{ color: C.suave }}>Você ainda não fez nenhum pedido pelo site.</p>}
        {pedidos?.map((p) => <CartaoPedido key={p.id} p={p} />)}
      </div>
    </Moldura>
  );
}
