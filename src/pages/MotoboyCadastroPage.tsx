import { useState } from "react";
import { Bike, Check, LoaderCircle, LogIn, MessageCircle, Search } from "lucide-react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabaseClient";
import { linkFalarAdm, type MotivoRepetido } from "@/modules/deu-sede/domain/motoboyAcesso";
import { C } from "@/pages/contato/cores";
import { abreEntregas, enviarFotoMotoboy, guardarCodigo, mensagemErro } from "@/pages/motoboy/sessao";
import { Aviso, AvisoAppNovo, BotaoPrincipal, CaixaCodigo, Campo, CampoFoto, Erro, LinkEscuro, Moldura, SimNao } from "@/pages/motoboy/ui";
import { useTelaClara } from "@/pages/motoboy/telaClara";

// "SEJA NOSSO MOTOBOY" (0092): página pública em /contato/motoboy. O
// cadastro chega no ADM (DEU SEDE! → Motoboys) como candidato.
// 0096: pede a FOTO da pessoa e, no fim, mostra o CÓDIGO para copiar. Com o
// código ele consulta a aprovação em /contato/motoboy/status e cria a senha.
// 0099: um cadastro por WhatsApp e por nome. Se já existe, mostra o botão
// "Falar com o administrador" (abre o WhatsApp da loja com a mensagem pronta).

type Feito = { tipo: "novo"; codigo: string; fotoErro: string | null } | { tipo: "ja"; motivo?: MotivoRepetido; link: string };

export function MotoboyCadastroPage() {
  useTelaClara("Seja nosso motoboy · DEU SEDE!");
  const [f, setF] = useState({
    nome: "",
    telefone: "",
    bairro: "",
    tem_moto: true,
    tem_cnh: true,
    cnh_numero: "",
    moto: "",
    disponibilidade: "",
    observacao: "",
  });
  const [foto, setFoto] = useState<File | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [feito, setFeito] = useState<Feito | null>(null);
  const mudar = (x: Partial<typeof f>) => setF((v) => ({ ...v, ...x }));

  async function enviar() {
    setErro(null);
    if (f.nome.trim().length < 3) return setErro("Escreva seu nome completo.");
    const d = f.telefone.replace(/\D/g, "");
    if (d.length < 10 || d.length > 13) return setErro("Escreva seu WhatsApp com DDD.");
    if (f.bairro.trim().length < 3) return setErro("Escreva o bairro onde você mora.");
    if (f.tem_cnh && f.cnh_numero.replace(/\D/g, "").length !== 11) return setErro("Escreva o número da sua CNH (11 números).");
    if (!foto) return setErro("Coloque uma foto sua (rosto bem visível).");
    if (!/^image\//.test(foto.type)) return setErro("A foto precisa ser uma imagem.");
    if (!supabase) return setErro("Sem conexão agora. Tente mais tarde.");
    setEnviando(true);
    try {
      const { data, error } = await supabase.rpc("deusede_site_cadastrar_motoboy", { p: { ...f, cnh_numero: f.tem_cnh ? f.cnh_numero.replace(/\D/g, "") : "" } });
      if (error) throw new Error(error.message);
      const r = data as {
        ja_cadastrado?: boolean;
        motivo?: MotivoRepetido;
        contato?: string;
        codigo?: string;
        foto_caminho?: string;
      };
      if (r.ja_cadastrado || !r.codigo) {
        setFeito({ tipo: "ja", motivo: r.motivo, link: linkFalarAdm(r.contato, r.motivo, f.nome, f.telefone) });
        return;
      }
      guardarCodigo(r.codigo);
      let fotoErro: string | null = null;
      try {
        if (r.foto_caminho) await enviarFotoMotoboy(r.codigo, r.foto_caminho, foto);
      } catch (e) {
        fotoErro = mensagemErro(e);
      }
      setFeito({ tipo: "novo", codigo: r.codigo, fotoErro });
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Moldura
      titulo="Seja nosso motoboy"
      icone={<Bike className="size-7" style={{ color: C.ouro }} />}
      subtitulo="Faça entregas da DEU SEDE! e ganhe a taxa de cada entrega. Cadastre-se e espere a aprovação da loja."
    >
      {feito?.tipo === "novo" ? (
        <div className="flex flex-1 flex-col items-center gap-4 p-6 text-center">
          <span className="flex size-16 items-center justify-center rounded-full" style={{ background: "#e8f6ec", color: "#0f6b34" }}>
            <Check className="size-9" strokeWidth={3} />
          </span>
          <p className="text-2xl font-black">Cadastro enviado!</p>
          <p className="text-[15px]" style={{ color: C.suave }}>
            <strong>Copie e guarde este código.</strong> Com ele você vê se foi aprovado e, depois de aprovado, cria sua senha.
          </p>
          <CaixaCodigo codigo={feito.codigo} />
          {feito.fotoErro && <Aviso>A foto não foi enviada ({feito.fotoErro}). Envie de novo em “Ver se fui aprovado”.</Aviso>}
          <LinkEscuro para="/contato/motoboy/status">Ver se fui aprovado</LinkEscuro>
          <Link to="/contato" className="text-[14px] font-semibold underline" style={{ color: C.suave }}>
            Voltar para o site
          </Link>
        </div>
      ) : feito?.tipo === "ja" ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
          <p className="text-2xl font-black">{feito.motivo === "nome" ? "Já existe cadastro com esse nome" : "Esse WhatsApp já tem cadastro"}</p>
          <p className="text-[15px]" style={{ color: C.suave }}>
            Cada pessoa pode ter um cadastro só. Se o cadastro é seu, use o código que apareceu nele para ver se foi aprovado. Perdeu o código ou acha que é engano? Fale com o administrador.
          </p>
          <a
            href={feito.link}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-12 w-full items-center justify-center gap-2 rounded-full text-[15px] font-extrabold"
            style={{ background: "#1f9d55", color: "#fff" }}
          >
            <MessageCircle className="size-5" /> Falar com o administrador
          </a>
          <LinkEscuro para="/contato/motoboy/status">Ver se fui aprovado</LinkEscuro>
          <Link to="/entregador" reloadDocument className="text-[14px] font-semibold underline" style={{ color: C.suave }}>
            Sou cadastrado: entrar com WhatsApp e senha
          </Link>
          <Link to="/contato" className="text-[14px] font-semibold underline" style={{ color: C.suave }}>
            Voltar para o site
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-3 p-4 pb-10">
          <AvisoAppNovo />
          {/* quem já tem cadastro: entrar (WhatsApp e senha, sem e-mail) ou ver a aprovação */}
          <div className="grid grid-cols-2 gap-2">
            <BotaoCadastrado para="/entregador" icone={<LogIn className="size-5" />} titulo="Sou cadastrado" texto="Entrar com WhatsApp e senha" />
            <BotaoCadastrado para="/contato/motoboy/status" icone={<Search className="size-5" />} titulo="Ver se fui aprovado" texto="Com o código do cadastro" />
          </div>
          <p className="pt-1 text-center text-[13px] font-semibold" style={{ color: C.suave }}>
            Ainda não é cadastrado? Preencha abaixo.
          </p>
          <CampoFoto arquivo={foto} mudar={setFoto} />
          <Campo rotulo="Nome completo *" valor={f.nome} mudar={(v) => mudar({ nome: v })} autoComplete="name" max={80} />
          <Campo rotulo="WhatsApp com DDD *" valor={f.telefone} mudar={(v) => mudar({ telefone: v })} autoComplete="tel" inputMode="tel" max={20} />
          <Campo rotulo="Bairro onde mora *" valor={f.bairro} mudar={(v) => mudar({ bairro: v })} max={60} />
          <SimNao rotulo="Tem moto própria?" valor={f.tem_moto} mudar={(v) => mudar({ tem_moto: v })} />
          <SimNao rotulo="Tem CNH (carteira de moto)?" valor={f.tem_cnh} mudar={(v) => mudar({ tem_cnh: v })} />
          {/* 0121: quem tem CNH escreve o número (só o ADM vê) */}
          {f.tem_cnh && <Campo rotulo="Número da CNH (11 números) *" valor={f.cnh_numero} mudar={(v) => mudar({ cnh_numero: v })} autoComplete="off" inputMode="numeric" max={14} />}
          <Campo rotulo="Qual a moto? (opcional)" valor={f.moto} mudar={(v) => mudar({ moto: v })} max={60} />
          <Campo rotulo="Dias e horários que pode (opcional)" valor={f.disponibilidade} mudar={(v) => mudar({ disponibilidade: v })} max={120} />
          <Campo rotulo="Observação (opcional)" valor={f.observacao} mudar={(v) => mudar({ observacao: v })} max={300} />
          {erro && <Erro>{erro}</Erro>}
          <BotaoPrincipal onClick={() => void enviar()} disabled={enviando}>
            {enviando ? <LoaderCircle className="size-5 animate-spin" /> : <Bike className="size-5" />}
            {enviando ? "Enviando…" : "Enviar cadastro"}
          </BotaoPrincipal>
        </div>
      )}
    </Moldura>
  );
}

function BotaoCadastrado({ para, icone, titulo, texto }: { para: string; icone: React.ReactNode; titulo: string; texto: string }) {
  return (
    <Link
      to={para}
      reloadDocument={abreEntregas(para)}
      className="flex flex-col items-center gap-1 rounded-2xl px-2 py-3 text-center ring-1 active:scale-[0.99]"
      style={{ background: "#fff", ["--tw-ring-color" as string]: C.linha }}
    >
      <span className="flex size-10 items-center justify-center rounded-xl" style={{ background: C.escuro, color: C.amarelo }}>
        {icone}
      </span>
      <span className="text-[14px] font-extrabold" style={{ color: C.tinta }}>
        {titulo}
      </span>
      <span className="text-[12px] leading-tight" style={{ color: C.suave }}>
        {texto}
      </span>
    </Link>
  );
}
