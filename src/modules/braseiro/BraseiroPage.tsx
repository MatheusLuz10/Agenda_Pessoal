import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Flame, Lock } from "lucide-react";
import { IconeChama } from "@/modules/braseiro/ilustracoes";
import type { ItemCardapio } from "@/modules/braseiro/cardapio";
import { BraseiroPdv, type VendaFeita } from "@/modules/braseiro/BraseiroPdv";
import { BraseiroGerenciar } from "@/modules/braseiro/BraseiroGerenciar";
import { BraseiroCardapio } from "@/modules/braseiro/BraseiroCardapio";
import { useConsulta } from "@/modules/deu-sede/data/cliente";
import { Carregando } from "@/modules/deu-sede/components/ui/aviso";
import { PessoaAtual, useSenha } from "@/modules/deu-sede/senha";
import { veBraseiro } from "@/modules/deu-sede/soMatheus";
import "@/modules/braseiro/braseiro.css";

// BRASEIRO — aba com visual próprio (preto e vermelho).
// PDV: venda do churrasquinho (igual ao PDV da DEU SEDE!); as bebidas vêm do
// estoque da DEU SEDE! e o valor delas vai para lá (migração 0031).
// Gerenciar (senha do ADM): preparo do dia, receitas e preços, histórico,
// cardápio e controle (migração 0032).

type Aba = "pdv" | "gerenciar" | "cardapio";

function BraseiroFechado({ pedirSenha }: { pedirSenha: () => void }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-fundo p-6 text-center">
      <p className="text-lg font-semibold text-verde">O BRASEIRO é só do Matheus Luz.</p>
      {/* administrador 10 min sem usar: o app volta para a atendente; a senha do Matheus abre de novo */}
      <p className="max-w-sm text-sm text-texto-suave">Se você é o Matheus e ficou um tempo sem usar o app, digite a sua senha de novo.</p>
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
  const [aba, setAba] = useState<Aba>("pdv");
  const [aviso, setAviso] = useState<string | null>(null);
  const { dados: dadosCardapio, erro: erroCardapio } = useConsulta<ItemCardapio[]>("braseiro_cardapio");
  const cardapio = useMemo(() => (dadosCardapio ?? []).map((i) => ({ ...i, preco: Number(i.preco) })), [dadosCardapio]);
  const { pedirSenha, liberada, operador, config, erroConfig } = useSenha();
  // aba "Cardápio" (QR code e impressão): só o Matheus Luz
  const ehMatheus = operador?.nome === "Matheus Luz";
  // ainda sabendo quem está usando (ao abrir/recarregar): sem o aviso de "fechado" piscando
  if (config === undefined && !erroConfig) return <Carregando />;
  // o BRASEIRO inteiro é só do Matheus Luz
  if (!veBraseiro(operador?.nome)) return <BraseiroFechado pedirSenha={() => void pedirSenha("braseiro")} />;

  function aoVender(v: VendaFeita) {
    setAviso(v.numero !== null ? `Venda #${String(v.numero).padStart(3, "0")} registrada!` : "Venda guardada (sem internet: o número sai quando enviar).");
    setTimeout(() => setAviso(null), 4000);
  }
  async function abrirGerenciar() {
    if (await pedirSenha("braseiro")) setAba("gerenciar");
  }

  return (
    <div className={`braseiro ${aba === "pdv" ? "braseiro-pdv-shell" : ""}`}>
      {/* cabeçalho */}
      <header className="sticky top-0 z-30 border-b border-[var(--brs-linha)] bg-[var(--brs-preto)]/95 backdrop-blur">
        <div className={`mx-auto flex items-center gap-3 px-4 py-3 ${aba === "pdv" ? "w-full max-w-none" : "max-w-7xl"}`}>
          <Link to="/" aria-label="Voltar" className="flex size-10 shrink-0 items-center justify-center rounded-xl text-[var(--brs-suave)] hover:bg-[var(--brs-carvao-2)] hover:text-white">
            <ArrowLeft className="size-5" />
          </Link>
          <IconeChama className="h-9 w-8 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-2xl leading-none font-black tracking-[0.2em] text-[var(--brs-vermelho)] sm:text-3xl">BRASEIRO</p>
            <p className="mt-1 text-xs tracking-wide text-[var(--brs-suave)] uppercase">Espetinhos na brasa</p>
          </div>
          <PessoaAtual tom="escuro" />
        </div>
        <nav className={`mx-auto flex gap-1 overflow-x-auto px-4 pb-2 ${aba === "pdv" ? "w-full max-w-none" : "max-w-7xl"}`} aria-label="Seções do BRASEIRO">
          {(
            [
              ["pdv", "PDV"],
              ["gerenciar", "Gerenciar"],
              ...(ehMatheus ? ([["cardapio", "Cardápio"]] as [Aba, string][]) : []),
            ] as [Aba, string][]
          ).map(([v, rotulo]) => (
            <button
              key={v}
              type="button"
              onClick={() => (v === "gerenciar" ? void abrirGerenciar() : setAba(v))}
              aria-pressed={aba === v}
              className={`flex h-10 shrink-0 items-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors ${
                aba === v ? "bg-[var(--brs-vermelho)] text-white" : "text-[var(--brs-suave)] hover:bg-[var(--brs-carvao-2)] hover:text-white"
              }`}
            >
              {v === "gerenciar" && <Lock className="size-3.5" />}
              {rotulo}
            </button>
          ))}
        </nav>
      </header>

      <main className={`mx-auto px-4 pt-4 ${aba === "pdv" ? "braseiro-pdv-main w-full max-w-none" : "max-w-7xl pb-28"}`}>
        {aviso && (
          <div role="status" className={`${aba === "pdv" ? "absolute top-2 right-4 left-4 z-20" : "mb-4"} flex items-center gap-2 rounded-xl border border-[var(--brs-brasa)]/50 bg-[var(--brs-brasa)]/10 px-4 py-3 text-sm font-semibold text-[var(--brs-chama)]`}>
            <Flame className="size-4" /> {aviso}
          </div>
        )}

        {aba === "pdv" &&
          (erroCardapio ? (
            <p role="alert" className="mb-3 rounded-xl border border-[var(--brs-vermelho)]/60 bg-[var(--brs-vermelho)]/10 px-4 py-3 text-sm font-semibold text-white">{erroCardapio}</p>
          ) : !dadosCardapio ? (
            <p className="py-8 text-center text-[var(--brs-suave)]">Carregando o PDV…</p>
          ) : (
            <BraseiroPdv cardapio={cardapio} aoVender={aoVender} />
          ))}

        {aba === "cardapio" &&
          (ehMatheus ? (
            <BraseiroCardapio itens={cardapio} />
          ) : (
            <p className="mx-auto max-w-md rounded-2xl border border-[var(--brs-linha)] px-6 py-10 text-center text-white">A aba Cardápio é só do Matheus Luz.</p>
          ))}

        {aba === "gerenciar" &&
          (liberada("braseiro") ? (
            <BraseiroGerenciar itens={cardapio} />
          ) : (
            <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border border-[var(--brs-linha)] px-6 py-12 text-center">
              <Lock className="size-8 text-[var(--brs-chama)]" />
              <p className="text-white">O Gerenciar do Braseiro pede a senha do ADM.</p>
              <button type="button" onClick={() => void abrirGerenciar()} className="rounded-xl bg-[var(--brs-vermelho)] px-5 py-2.5 text-sm font-bold text-white">
                Digitar a senha
              </button>
            </div>
          ))}
      </main>

    </div>
  );
}
