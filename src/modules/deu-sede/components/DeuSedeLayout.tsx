import { Link, Outlet } from "react-router-dom";
import { FlaskConical, House, LogOut, Phone } from "lucide-react";
import { Shell } from "@/components/layout/Shell";
import { TELEFONE_CONTATO, TELEFONE_LINK } from "@/config/contato";
import { AVISOS_ADM_ATIVO, DEU_SEDE_BASE, MODULES } from "@/modules/deu-sede/config/modules";
import { useSessaoDeuSede } from "@/modules/deu-sede/sessao";
import { useConsulta, useRecarregarAoVoltar } from "@/modules/deu-sede/data/cliente";
import { AreaProtegida, PessoaAtual, useSenha } from "@/modules/deu-sede/senha";
import { StatusOffline } from "@/modules/deu-sede/components/StatusOffline";
import { AlertaContas } from "@/modules/deu-sede/components/AlertaContas";
import { AlertaSemLucro } from "@/modules/deu-sede/components/AlertaSemLucro";
import { AlertaLucroCombo } from "@/modules/deu-sede/components/AlertaLucroCombo";
import { AlertaMotoboyNovo } from "@/modules/deu-sede/components/AlertaMotoboyNovo";
import { INICIO_PEDIDOS, useSoPedidos } from "@/modules/deu-sede/soPedidos";
import { textoAviso, useAvisos } from "@/modules/deu-sede/data/avisos";
import type { Acesso } from "@/modules/deu-sede/data/tipos";
import { Aviso, Carregando } from "@/modules/deu-sede/components/ui/aviso";

// Seção de compras dentro do app: mesmo esqueleto visual da área principal
// (components/layout/Shell), com o menu de compras e os atalhos de volta.
// "Início" leva à página inicial do app (promoções).
const INICIO = "/";

function AvisoModoLocal() {
  const { mode } = useSessaoDeuSede();
  if (mode !== "local") return null;
  return (
    <div className="flex items-center gap-2 border-b border-amarelo/40 bg-amarelo/15 px-4 py-2 text-xs text-marrom sm:text-sm">
      <FlaskConical className="size-4 shrink-0" />
      <span>
        <strong>Modo de teste local</strong> — sem login. O que você cadastrar fica salvo só neste navegador.
      </span>
    </div>
  );
}

// Só mostra as telas para quem tem perfil no DEU SEDE! (no modo local,
// o usuário de teste é administrador).
function ConteudoProtegido() {
  const { dados: acesso, erro, carregando } = useConsulta<Acesso | null>("meu_acesso");
  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (carregando && acesso === undefined) return <Carregando texto="Preparando o DEU SEDE!…" />;
  if (!acesso) {
    return (
      <Aviso tom="atencao">
        <strong>Seu usuário ainda não tem acesso ao DEU SEDE!.</strong> Peça ao administrador para liberar o seu perfil.
      </Aviso>
    );
  }
  return (
    <AreaProtegida area="deu-sede">
      <AlertaContas />
      <AlertaSemLucro />
      <AlertaLucroCombo />
      <AlertaMotoboyNovo />
      <Outlet />
    </AreaProtegida>
  );
}

export function DeuSedeLayout() {
  const { mode, signOut } = useSessaoDeuSede();
  useRecarregarAoVoltar();
  // login "só pedidos de compra": menu só com Pedidos, sem atalhos de volta
  const soPedidos = useSoPedidos() === true;
  const avisos = useAvisos();
  // avisos entre administradores ainda não lidos por quem está com a senha de admin
  const { autorizador } = useSenha();
  const { dados: recados } = useConsulta<{ total: number }>("recados_nao_lidos", AVISOS_ADM_ATIVO && autorizador ? { nome: autorizador.nome } : null);
  // "Documentos" só aparece para administrador (Matheus Luz e J. Heron)
  const { operador } = useSenha();
  const ehAdmin = operador?.papel === "admin" || !!autorizador;
  // "Caixinhas" e "Clientes e pesquisa" só aparecem no login do Matheus Luz
  const ehMatheus = operador?.nome === "Matheus Luz";
  const itens = (soPedidos ? MODULES.filter((m) => m.key === "pedidos") : MODULES.filter((m) => !m.oculto && (m.key !== "documentos" || ehAdmin) && ((m.key !== "caixinha" && m.key !== "clientes") || ehMatheus))).map((m) => ({
    ...m,
    alerta: m.key === "avisos" ? Number(recados?.total ?? 0) : (avisos[m.key as keyof typeof avisos] ?? 0),
    alertaTexto:
      m.key === "avisos"
        ? `${Number(recados?.total ?? 0)} ${Number(recados?.total ?? 0) === 1 ? "aviso novo" : "avisos novos"} entre administradores`
        : textoAviso(m.key, Number(avisos[m.key as keyof typeof avisos] ?? 0)),
  }));
  const sair = mode === "supabase" && (
    <button type="button" onClick={() => signOut()} className="mt-1 flex h-10 items-center gap-2 text-creme/85 hover:text-creme">
      <LogOut className="size-4" /> Sair
    </button>
  );

  return (
    <div className="deu-sede">
      <Shell
        marca={{ titulo: "DEU SEDE!", to: soPedidos ? INICIO_PEDIDOS : DEU_SEDE_BASE }}
        itens={itens}
        personalizarOrdem={!soPedidos}
        rotuloMenu="Menu DEU SEDE!"
        aviso={
          <>
            <AvisoModoLocal />
            <StatusOffline />
          </>
        }
        pessoa={soPedidos ? null : <PessoaAtual tom="verde" />}
        acaoCabecalho={
          soPedidos ? (
            <button
              type="button"
              onClick={() => signOut()}
              className="flex size-10 shrink-0 items-center justify-center rounded-xl text-creme/90 hover:bg-verde-600"
              aria-label="Sair"
            >
              <LogOut className="size-5" />
            </button>
          ) : (
          <Link
            to={INICIO}
            aria-label="Início"
            title="Início"
            className="flex size-10 shrink-0 items-center justify-center rounded-xl text-creme/90 hover:bg-verde-600"
          >
            {/* no celular, só a casinha (sobra espaço para o logo) */}
            <House className="size-5" />
          </Link>
          )
        }
        rodape={
          <>
            {!soPedidos && (
              <Link to={INICIO} className="flex h-10 items-center gap-2 font-medium text-creme/85 hover:text-creme">
                <House className="size-4" /> Início
              </Link>
            )}
            <a href={TELEFONE_LINK} className="flex h-10 items-center gap-2 text-creme/85 hover:text-creme">
              <Phone className="size-4" /> {TELEFONE_CONTATO}
            </a>
            {sair}
          </>
        }
        extrasMenuMais={
          soPedidos ? undefined : (
          <>
            <Link
              to={INICIO}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-verde text-sm font-semibold text-creme"
            >
              <House className="size-4" /> Início
            </Link>
            {mode === "supabase" && (
              <button
                type="button"
                onClick={() => signOut()}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-linha text-sm font-medium text-verde"
              >
                <LogOut className="size-4" /> Sair
              </button>
            )}
          </>
          )
        }
      >
        <ConteudoProtegido />
      </Shell>
    </div>
  );
}
