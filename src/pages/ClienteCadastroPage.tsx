import { useState } from "react";
import { LoaderCircle, ShoppingBag, UserPlus } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "@/lib/supabaseClient";
import { foneFidelidade } from "@/modules/deu-sede/domain/fidelidade";
import { C } from "@/pages/contato/cores";
import { guardarMaiorDeIdade } from "@/pages/contato/idade18";
import { guardarEntrada } from "@/pages/contato/sessaoCliente";
import { mensagemErro } from "@/pages/motoboy/sessao";
import { useTelaClara } from "@/pages/motoboy/telaClara";
import { BotaoPrincipal, Campo, CampoSenha, Erro, Moldura } from "@/pages/motoboy/ui";

// "QUERO SER CLIENTE" (0123): /contato/cadastro, pela barra do site. Nome,
// WhatsApp, bairro, idade e a senha para entrar depois (0124). O ADM vê a
// lista em Site para clientes. Terminou: já fica conectado neste aparelho.

export function ClienteCadastroPage() {
  useTelaClara("Cadastro de cliente · DEU SEDE!");
  const navegar = useNavigate();
  const [f, setF] = useState({ nome: "", telefone: "", bairro: "", idade: "", senha: "" });
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const mudar = (x: Partial<typeof f>) => setF((v) => ({ ...v, ...x }));

  async function enviar() {
    setErro(null);
    const nome = f.nome.trim();
    const bairro = f.bairro.trim();
    const telefone = foneFidelidade(f.telefone);
    const idade = Number(f.idade);
    if (nome.length < 3) return setErro("Escreva seu nome.");
    if (!telefone || telefone.length > 11) return setErro("Escreva seu WhatsApp com DDD.");
    if (bairro.length < 3) return setErro("Escreva o bairro onde você mora.");
    if (!f.idade || idade > 120) return setErro("Escreva sua idade.");
    if (idade < 18) return setErro("O cadastro é só para maiores de 18 anos.");
    if (f.senha.length < 6) return setErro("Crie uma senha com pelo menos 6 letras ou números.");
    if (!supabase) return setErro("Sem conexão agora. Tente mais tarde.");
    setEnviando(true);
    try {
      const { data, error } = await supabase.rpc("deusede_site_cadastrar_cliente", { p: { nome, telefone, bairro, idade, senha: f.senha } });
      if (error) throw new Error(error.message);
      const r = data as { ok: boolean; acesso?: string };
      if (!r.ok) throw new Error("Esse WhatsApp já tem cadastro. Toque em “Já sou cliente” para entrar.");
      guardarEntrada({ nome, telefone, bairro }, r.acesso);
      guardarMaiorDeIdade();
      navegar("/contato", { replace: true });
    } catch (e) {
      setErro(mensagemErro(e));
      setEnviando(false);
    }
  }

  return (
    <Moldura titulo="Quero ser cliente" icone={<UserPlus className="size-7" style={{ color: C.ouro }} />} subtitulo="Rapidinho: preencha e já saia comprando.">
      <form
        className="flex flex-col gap-3 p-4 pb-10"
        onSubmit={(e) => {
          e.preventDefault();
          if (!enviando) void enviar();
        }}
      >
        <Campo rotulo="Nome *" valor={f.nome} mudar={(v) => mudar({ nome: v })} autoComplete="name" max={80} />
        <Campo rotulo="WhatsApp com DDD *" valor={f.telefone} mudar={(v) => mudar({ telefone: v })} autoComplete="tel" inputMode="tel" tipo="tel" max={20} />
        <Campo rotulo="Bairro onde mora *" valor={f.bairro} mudar={(v) => mudar({ bairro: v })} max={60} />
        <Campo rotulo="Idade *" valor={f.idade} mudar={(v) => mudar({ idade: v.replace(/\D/g, "") })} autoComplete="off" inputMode="numeric" max={3} />
        <CampoSenha rotulo="Crie uma senha (6 ou mais letras ou números) *" valor={f.senha} mudar={(v) => mudar({ senha: v })} autoComplete="new-password" />
        {erro && <Erro>{erro}</Erro>}
        <BotaoPrincipal tipo="submit" disabled={enviando}>
          {enviando ? <LoaderCircle className="size-5 animate-spin" /> : <ShoppingBag className="size-5" />}
          {enviando ? "Enviando…" : "Cadastrar e entrar"}
        </BotaoPrincipal>
        <p className="text-center text-[13px]" style={{ color: C.suave }}>
          Seus dados ficam só com a Deu Sede, para atender você e preencher seu pedido.
        </p>
        <Link to="/contato/entrar" className="text-center text-[14px] font-semibold underline" style={{ color: C.suave }}>
          Já sou cliente: entrar
        </Link>
      </form>
    </Moldura>
  );
}
