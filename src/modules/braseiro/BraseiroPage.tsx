import { Link } from "react-router-dom";
import { ArrowLeft, Lock } from "lucide-react";
import { IconeChama } from "@/modules/braseiro/ilustracoes";
import { VendasBraseiro } from "@/modules/braseiro/VendasBraseiro";
import { Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { PessoaAtual, useSenha } from "@/modules/deu-sede/senha";
import { veBraseiro } from "@/modules/deu-sede/acessoBraseiro";
import "@/modules/braseiro/braseiro.css";

// BRASEIRO — visual próprio (preto e vermelho). Só "Vendas Braseiro"
// (0077): quantos churrasquinhos foram vendidos no PDV. O churrasquinho é
// um produto especial da DEU SEDE! (Produtos → Churrasquinho), sem estoque.
// As outras partes antigas (preparo, receitas, controle, entregas...) saíram
// da tela; os dados antigos continuam guardados no banco.

function BraseiroFechado({ pedirSenha }: { pedirSenha: () => void }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-fundo p-6 text-center">
      <p className="text-lg font-semibold text-verde">O BRASEIRO é só dos administradores.</p>
      {/* administrador 20 min sem usar: o app volta para a atendente; a senha de um administrador abre de novo */}
      <p className="max-w-sm text-sm text-texto-suave">Se você é administrador (ou ficou um tempo sem usar o app), digite a sua senha.</p>
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" onClick={pedirSenha} className="rounded-xl border border-linha bg-superficie px-4 py-2 font-semibold text-verde">
          Digitar a senha
        </button>
        <Link to="/" className="rounded-xl bg-amarelo px-4 py-2 font-semibold text-verde">
          Voltar ao início
        </Link>
      </div>
    </div>
  );
}

export function BraseiroPage() {
  const { pedirSenha, liberada, operador, autorizador, config, erroConfig } = useSenha();
  // ainda sabendo quem está usando (ao abrir/recarregar): sem o aviso de "fechado" piscando
  if (config === undefined && !erroConfig) return <Carregando />;
  // o BRASEIRO inteiro é só dos administradores
  if (!veBraseiro(operador, autorizador)) return <BraseiroFechado pedirSenha={() => void pedirSenha("braseiro")} />;

  return (
    <div className="braseiro">
      {/* cabeçalho */}
      <header className="sticky top-0 z-30 border-b border-[var(--brs-linha)] bg-[var(--brs-preto)]/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3">
          <Link to="/" aria-label="Voltar" className="flex size-10 shrink-0 items-center justify-center rounded-xl text-[var(--brs-suave)] hover:bg-[var(--brs-carvao-2)] hover:text-white">
            <ArrowLeft className="size-5" />
          </Link>
          <IconeChama className="h-9 w-8 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-2xl leading-none font-black tracking-[0.2em] text-[var(--brs-vermelho)] sm:text-3xl">BRASEIRO</p>
            <p className="mt-1 text-xs tracking-wide text-[var(--brs-suave)] uppercase">Vendas Braseiro</p>
          </div>
          <PessoaAtual tom="escuro" />
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 pt-4 pb-28">
        {liberada("braseiro") ? (
          <VendasBraseiro />
        ) : (
          <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border border-[var(--brs-linha)] px-6 py-12 text-center">
            <Lock className="size-8 text-[var(--brs-chama)]" />
            <p className="text-white">As Vendas Braseiro pedem a senha do ADM.</p>
            <button type="button" onClick={() => void pedirSenha("braseiro")} className="rounded-xl bg-[var(--brs-vermelho)] px-5 py-2.5 text-sm font-bold text-white">
              Digitar a senha
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
