import { useState } from "react";
import { LoaderCircle, ShoppingBag, UserPlus } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "@/lib/supabaseClient";
import { foneFidelidade } from "@/modules/deu-sede/domain/fidelidade";
import { C } from "@/pages/contato/cores";
import { guardarMaiorDeIdade } from "@/pages/contato/idade18";
import { CHAVE_CLIENTE, guardar, ler } from "@/pages/contato/usePedido";
import { mensagemErro } from "@/pages/motoboy/sessao";
import { useTelaClara } from "@/pages/motoboy/telaClara";
import { BotaoPrincipal, Campo, Erro, Moldura } from "@/pages/motoboy/ui";

// "AINDA NÃO SOU CLIENTE" (0123): /contato/cadastro. Só nome, WhatsApp,
// bairro e idade. Guarda no banco (o ADM vê em Site para clientes) e neste
// aparelho, para o pedido já abrir preenchido. Não é login: não mostra nada
// de cadastro nenhum.

export function ClienteCadastroPage() {
  useTelaClara("Cadastro de cliente · DEU SEDE!");
  const navegar = useNavigate();
  const [f, setF] = useState({ nome: "", telefone: "", bairro: "", idade: "" });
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
    if (!supabase) return setErro("Sem conexão agora. Tente mais tarde.");
    setEnviando(true);
    try {
      const { error } = await supabase.rpc("deusede_site_cadastrar_cliente", { p: { nome, telefone, bairro, idade } });
      if (error) throw new Error(error.message);
      guardar(CHAVE_CLIENTE, { ...ler<object>(CHAVE_CLIENTE, {}), nome, telefone, bairro });
      guardarMaiorDeIdade();
      navegar("/contato", { replace: true });
    } catch (e) {
      setErro(mensagemErro(e));
      setEnviando(false);
    }
  }

  return (
    <Moldura titulo="Quero ser cliente" icone={<UserPlus className="size-7" style={{ color: C.ouro }} />} subtitulo="Rapidinho: só quatro informações e você já entra no site.">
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
        {erro && <Erro>{erro}</Erro>}
        <BotaoPrincipal onClick={() => void enviar()} disabled={enviando}>
          {enviando ? <LoaderCircle className="size-5 animate-spin" /> : <ShoppingBag className="size-5" />}
          {enviando ? "Enviando…" : "Cadastrar e entrar"}
        </BotaoPrincipal>
        <p className="text-center text-[13px]" style={{ color: C.suave }}>
          Seus dados ficam só com a Deu Sede, para atender você e preencher seu pedido.
        </p>
        <Link to="/contato" className="text-center text-[14px] font-semibold underline" style={{ color: C.suave }}>
          Já sou cliente: entrar no site
        </Link>
      </form>
    </Moldura>
  );
}
