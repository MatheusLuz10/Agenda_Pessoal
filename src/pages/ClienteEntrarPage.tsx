import { useState } from "react";
import { LoaderCircle, LogIn, ShoppingBag } from "lucide-react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { supabase } from "@/lib/supabaseClient";
import { C } from "@/pages/contato/cores";
import { guardarMaiorDeIdade } from "@/pages/contato/idade18";
import { clienteEntrou, guardarEntrada, type ClienteSite } from "@/pages/contato/sessaoCliente";
import { mensagemErro } from "@/pages/motoboy/sessao";
import { useTelaClara } from "@/pages/motoboy/telaClara";
import { BotaoPrincipal, Campo, CampoSenha, Erro, Moldura } from "@/pages/motoboy/ui";

// "SOU CLIENTE" (0124): /contato/entrar. WhatsApp e senha. Quem já entrou
// neste aparelho continua conectado e vai direto para o site.

export function ClienteEntrarPage() {
  useTelaClara("Entrar · DEU SEDE!");
  const navegar = useNavigate();
  const [jaEntrou] = useState(clienteEntrou);
  const [telefone, setTelefone] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [entrando, setEntrando] = useState(false);

  if (jaEntrou) return <Navigate to="/contato" replace />;

  async function entrar() {
    setErro(null);
    if (telefone.replace(/\D/g, "").length < 10) return setErro("Escreva seu WhatsApp com DDD.");
    if (!senha) return setErro("Escreva sua senha.");
    if (!supabase) return setErro("Sem conexão agora. Tente mais tarde.");
    setEntrando(true);
    try {
      const { data, error } = await supabase.rpc("deusede_site_cliente_entrar", { p_telefone: telefone, p_senha: senha });
      if (error) throw new Error(error.message);
      const r = data as { ok: boolean; erro?: string; acesso?: string } & ClienteSite;
      if (!r.ok) throw new Error(r.erro ?? "Não deu para entrar.");
      guardarEntrada({ nome: r.nome, telefone: r.telefone, bairro: r.bairro }, r.acesso);
      guardarMaiorDeIdade();
      navegar("/contato", { replace: true });
    } catch (e) {
      setErro(mensagemErro(e));
      setEntrando(false);
    }
  }

  return (
    <Moldura titulo="Sou cliente" icone={<ShoppingBag className="size-7" style={{ color: C.ouro }} />} subtitulo="Entre com seu WhatsApp e sua senha.">
      <form
        className="flex flex-col gap-3 p-4 pb-10"
        onSubmit={(e) => {
          e.preventDefault();
          if (!entrando) void entrar();
        }}
      >
        <Campo rotulo="WhatsApp com DDD" valor={telefone} mudar={setTelefone} autoComplete="tel" inputMode="tel" tipo="tel" max={20} />
        <CampoSenha rotulo="Senha" valor={senha} mudar={setSenha} autoComplete="current-password" />
        {erro && <Erro>{erro}</Erro>}
        <BotaoPrincipal tipo="submit" disabled={entrando}>
          {entrando ? <LoaderCircle className="size-5 animate-spin" /> : <LogIn className="size-5" />}
          {entrando ? "Entrando…" : "Entrar"}
        </BotaoPrincipal>
        <p className="text-center text-[13px]" style={{ color: C.suave }}>
          Esqueceu a senha? Fale com a loja no WhatsApp.
        </p>
        <Link to="/contato/cadastro" className="text-center text-[14px] font-semibold underline" style={{ color: C.suave }}>
          Ainda não tem cadastro? Cadastre-se
        </Link>
      </form>
    </Moldura>
  );
}
