import { useState } from "react";
import { BadgeCheck, Clock, KeyRound, LoaderCircle, MessageCircle, RefreshCw, Search, XCircle } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "@/lib/supabaseClient";
import { codigoCompleto, erroSenhaNova, formatarCodigo, linkPedirCodigo, TEXTO_SITUACAO, type ConsultaMotoboy } from "@/modules/deu-sede/domain/motoboyAcesso";
import { C } from "@/pages/contato/cores";
import { enviarFotoMotoboy, guardarAcesso, guardarCodigo, lerCodigoGuardado, mensagemErro } from "@/pages/motoboy/sessao";
import { Aviso, AvisoAppNovo, BotaoPrincipal, Campo, CampoFoto, CampoSenha, Erro, LinkEscuro, Moldura } from "@/pages/motoboy/ui";
import { useTelaClara } from "@/pages/motoboy/telaClara";

// CONSULTA DO MOTOBOY (0096): /contato/motoboy/status. Com o código do
// cadastro ele vê "esperando aprovação" ou "aprovado". Aprovado: cria a
// senha aqui e já entra na tela de entregas (/entregador).

const COR = {
  esperando: { fundo: "#fff4d6", cor: C.dourado, icone: Clock },
  aprovado: { fundo: "#e8f6ec", cor: "#0f6b34", icone: BadgeCheck },
  recusado: { fundo: "#fde7e5", cor: C.erro, icone: XCircle },
  desativado: { fundo: "#fde7e5", cor: C.erro, icone: XCircle },
} as const;

export function MotoboyStatusPage() {
  useTelaClara("Ver aprovação · Motoboy · DEU SEDE!");
  const navegar = useNavigate();
  const [codigo, setCodigo] = useState(() => formatarCodigo(lerCodigoGuardado() ?? ""));
  const [consulta, setConsulta] = useState<ConsultaMotoboy | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function consultar() {
    setErro(null);
    if (!codigoCompleto(codigo)) return setErro("O código tem 8 letras e números (ex.: K7QM-2XPA).");
    if (!supabase) return setErro("Sem conexão agora. Tente mais tarde.");
    setOcupado(true);
    try {
      const { data, error } = await supabase.rpc("deusede_motoboy_consultar", {
        p_codigo: codigo,
      });
      if (error) throw new Error(error.message);
      guardarCodigo(codigo);
      setConsulta(data as ConsultaMotoboy);
    } catch (e) {
      setConsulta(null);
      setErro(mensagemErro(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Moldura titulo="Ver se fui aprovado" icone={<Search className="size-7" style={{ color: C.ouro }} />} subtitulo="Coloque o código que apareceu no fim do seu cadastro." voltar="/entregador">
      <div className="flex flex-col gap-3 p-4 pb-10">
        <AvisoAppNovo />
        <Campo rotulo="Código do cadastro" valor={codigo} mudar={(v) => setCodigo(formatarCodigo(v))} max={9} autoComplete="off" maiusculas />
        {erro && <Erro>{erro}</Erro>}
        <BotaoPrincipal onClick={() => void consultar()} disabled={ocupado}>
          {ocupado ? <LoaderCircle className="size-5 animate-spin" /> : consulta ? <RefreshCw className="size-5" /> : <Search className="size-5" />}
          {ocupado ? "Consultando…" : consulta ? "Atualizar" : "Consultar"}
        </BotaoPrincipal>

        {consulta && <Resultado consulta={consulta} codigo={codigo} aoMudar={() => void consultar()} aoEntrar={() => navegar("/entregador")} />}

        <EsqueciCodigo />

        <Link to="/entregador" className="mt-2 text-center text-[14px] font-semibold underline" style={{ color: C.suave }}>
          Já tenho senha: entrar nas entregas
        </Link>
      </div>
    </Moldura>
  );
}

function Resultado({ consulta, codigo, aoMudar, aoEntrar }: { consulta: ConsultaMotoboy; codigo: string; aoMudar: () => void; aoEntrar: () => void }) {
  const s = consulta.situacao;
  const cor = COR[s];
  const Icone = cor.icone;
  const texto = TEXTO_SITUACAO[s];
  return (
    <section className="flex flex-col gap-3" aria-live="polite">
      <div className="flex items-start gap-3 rounded-2xl p-4" style={{ background: cor.fundo, color: cor.cor }}>
        <Icone className="mt-0.5 size-7 shrink-0" />
        <div>
          <p className="text-xl font-black">
            {consulta.nome ? `${consulta.nome}, ` : ""}
            {texto.titulo.toLowerCase()}
          </p>
          <p className="text-[14px] font-semibold">{s === "aprovado" && consulta.tem_senha ? "Você já criou sua senha. Entre com seu WhatsApp e a senha." : texto.texto}</p>
        </div>
      </div>
      {s === "esperando" && !consulta.tem_foto && <EnviarFoto codigo={codigo} aoEnviar={aoMudar} />}
      {s === "aprovado" && !consulta.tem_senha && <CriarSenha codigo={codigo} aoEntrar={aoEntrar} />}
      {s === "aprovado" && consulta.tem_senha && <LinkEscuro para="/entregador">Entrar nas entregas</LinkEscuro>}
    </section>
  );
}

function EnviarFoto({ codigo, aoEnviar }: { codigo: string; aoEnviar: () => void }) {
  const [foto, setFoto] = useState<File | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  async function enviar() {
    setErro(null);
    if (!foto) return setErro("Escolha uma foto sua.");
    if (!supabase) return setErro("Sem conexão agora. Tente mais tarde.");
    setEnviando(true);
    try {
      const { data, error } = await supabase.rpc("deusede_motoboy_foto_vaga", {
        p_codigo: codigo,
      });
      if (error) throw new Error(error.message);
      await enviarFotoMotoboy(codigo, (data as { foto_caminho: string }).foto_caminho, foto);
      aoEnviar();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setEnviando(false);
    }
  }
  return (
    <div className="flex flex-col gap-3 rounded-2xl p-4 ring-1" style={{ background: "#fff", ["--tw-ring-color" as string]: C.linha }}>
      <Aviso>Falta a sua foto no cadastro. Envie para a loja poder aprovar.</Aviso>
      <CampoFoto arquivo={foto} mudar={setFoto} />
      {erro && <Erro>{erro}</Erro>}
      <BotaoPrincipal onClick={() => void enviar()} disabled={enviando}>
        {enviando ? <LoaderCircle className="size-5 animate-spin" /> : null}
        {enviando ? "Enviando…" : "Enviar foto"}
      </BotaoPrincipal>
    </div>
  );
}

function CriarSenha({ codigo, aoEntrar }: { codigo: string; aoEntrar: () => void }) {
  const [senha, setSenha] = useState("");
  const [repetida, setRepetida] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  async function criar() {
    setErro(null);
    const problema = erroSenhaNova(senha, repetida);
    if (problema) return setErro(problema);
    if (!supabase) return setErro("Sem conexão agora. Tente mais tarde.");
    setGravando(true);
    try {
      const { data, error } = await supabase.rpc("deusede_motoboy_criar_senha", { p_codigo: codigo, p_senha: senha });
      if (error) throw new Error(error.message);
      guardarAcesso((data as { acesso: string }).acesso);
      aoEntrar();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setGravando(false);
    }
  }
  return (
    <div className="flex flex-col gap-3 rounded-2xl p-4 ring-1" style={{ background: "#fff", ["--tw-ring-color" as string]: C.linha }}>
      <p className="flex items-center gap-2 text-lg font-black">
        <KeyRound className="size-5" style={{ color: C.dourado }} /> Crie sua senha de acesso
      </p>
      <p className="text-[13px]" style={{ color: C.suave }}>
        Pelo menos 6 letras ou números. Nas próximas vezes você entra com seu WhatsApp e esta senha.
      </p>
      <CampoSenha rotulo="Senha nova" valor={senha} mudar={setSenha} autoComplete="new-password" />
      <CampoSenha rotulo="Repita a senha" valor={repetida} mudar={setRepetida} autoComplete="new-password" />
      {erro && <Erro>{erro}</Erro>}
      <BotaoPrincipal onClick={() => void criar()} disabled={gravando}>
        {gravando ? <LoaderCircle className="size-5 animate-spin" /> : <KeyRound className="size-5" />}
        {gravando ? "Criando…" : "Criar senha e entrar"}
      </BotaoPrincipal>
    </div>
  );
}

// 0118: "ESQUECI MEU CÓDIGO": nome completo + WhatsApp do cadastro mostram a
// situação. Não mostra o código nem cria senha (o código fica guardado
// embaralhado); aprovado sem senha pede um código novo à loja.
function EsqueciCodigo() {
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [consulta, setConsulta] = useState<ConsultaMotoboy | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  async function ver() {
    setErro(null);
    setConsulta(null);
    if (nome.trim().length < 3) return setErro("Escreva seu nome completo, igual ao do cadastro.");
    if (telefone.replace(/\D/g, "").length < 10) return setErro("Escreva seu WhatsApp com DDD.");
    if (!supabase) return setErro("Sem conexão agora. Tente mais tarde.");
    setOcupado(true);
    try {
      const { data, error } = await supabase.rpc("deusede_motoboy_situacao_por_dados", { p_nome: nome, p_telefone: telefone });
      if (error) throw new Error(error.message);
      setConsulta(data as ConsultaMotoboy);
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setOcupado(false);
    }
  }
  if (!aberto)
    return (
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="rounded-xl px-3.5 py-3 text-center text-[14px] font-bold ring-1"
        style={{ background: "#fff", color: C.dourado, ["--tw-ring-color" as string]: C.linha }}
      >
        Esqueci meu código
      </button>
    );
  const s = consulta?.situacao;
  return (
    <div className="flex flex-col gap-3 rounded-2xl p-4 ring-1" style={{ background: "#fff", ["--tw-ring-color" as string]: C.linha }}>
      <p className="text-lg font-black">Esqueci meu código</p>
      <p className="text-[13px]" style={{ color: C.suave }}>
        Coloque o nome completo e o WhatsApp que você usou no cadastro.
      </p>
      <Campo rotulo="Nome completo" valor={nome} mudar={setNome} autoComplete="name" max={80} />
      <Campo rotulo="WhatsApp com DDD" valor={telefone} mudar={setTelefone} autoComplete="tel" inputMode="tel" max={20} tipo="tel" />
      {erro && <Erro>{erro}</Erro>}
      <BotaoPrincipal onClick={() => void ver()} disabled={ocupado}>
        {ocupado ? <LoaderCircle className="size-5 animate-spin" /> : <Search className="size-5" />}
        {ocupado ? "Consultando…" : "Ver minha situação"}
      </BotaoPrincipal>
      {consulta && s && (
        <section className="flex flex-col gap-3" aria-live="polite">
          <div className="flex items-start gap-3 rounded-2xl p-4" style={{ background: COR[s].fundo, color: COR[s].cor }}>
            {(() => {
              const Icone = COR[s].icone;
              return <Icone className="mt-0.5 size-7 shrink-0" />;
            })()}
            <div>
              <p className="text-xl font-black">
                {consulta.nome ? `${consulta.nome}, ` : ""}
                {TEXTO_SITUACAO[s].titulo.toLowerCase()}
              </p>
              <p className="text-[14px] font-semibold">
                {s === "aprovado"
                  ? consulta.tem_senha
                    ? "Você já criou sua senha. Entre com seu WhatsApp e a senha."
                    : "Para criar sua senha, peça um código novo à loja."
                  : s === "esperando"
                    ? "A loja ainda vai olhar o seu cadastro. Volte aqui mais tarde."
                    : TEXTO_SITUACAO[s].texto}
              </p>
            </div>
          </div>
          {s === "aprovado" && consulta.tem_senha && <LinkEscuro para="/entregador">Entrar nas entregas</LinkEscuro>}
          {s === "aprovado" && !consulta.tem_senha && (
            <a
              href={linkPedirCodigo(consulta.nome)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-12 w-full items-center justify-center gap-2 rounded-full text-[15px] font-extrabold"
              style={{ background: "#1f9d55", color: "#fff" }}
            >
              <MessageCircle className="size-5" /> Pedir código novo à loja
            </a>
          )}
        </section>
      )}
    </div>
  );
}
