import { useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useTituloDaTela } from "@/components/layout/tituloTela";
import { ArrowDown, ArrowLeft, ArrowUp, Menu, RotateCcw, X, type LucideIcon } from "lucide-react";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { cn } from "@/lib/utils";

// Estrutura visual comum a todo o app (identidade DEU SEDE!):
//   computador -> menu lateral verde fixo;
//   celular    -> cabeçalho verde + barra inferior (com "Mais" quando
//                 há itens demais para a barra).
// A Agenda (AppLayout) e o DEU SEDE! (DeuSedeLayout) usam este mesmo
// esqueleto, cada um com seus itens de menu.

export interface ItemMenu {
  key: string;
  to: string;
  label: string;
  /** rótulo curto para a barra inferior do celular */
  shortLabel: string;
  icon: LucideIcon;
  /** aparece direto na barra inferior do celular */
  noCelular?: boolean;
  /** destaque só na página exata (padrão: só para o item inicial da marca) */
  end?: boolean;
  activePaths?: string[];
  /** quantos avisos a aba tem: mostra a bolinha vermelha */
  alerta?: number;
  /** o que a bolinha está avisando (aparece ao passar o mouse e para leitores de tela) */
  alertaTexto?: string;
}

function Bolinha({ n, className, texto }: { n?: number; className?: string; texto?: string }) {
  if (!n) return null;
  const t = texto ?? `${n} ${n === 1 ? "aviso" : "avisos"}`;
  return (
    <span className={cn("size-2.5 shrink-0 rounded-full bg-red-500 ring-2 ring-red-500/25", className)} title={t}>
      <span className="sr-only">({t})</span>
    </span>
  );
}

function itemEstaAtivo(pathname: string, item: ItemMenu, ativoPeloLink: boolean): boolean {
  return ativoPeloLink || Boolean(item.activePaths?.some((path) => pathname === path || pathname.startsWith(`${path}/`)));
}

interface Marca {
  titulo: string;
  to: string;
}

/** Posição na história do navegador dentro do app (o React Router guarda). */
function posicaoNaHistoria(): number {
  const estado = window.history.state as { idx?: unknown } | null;
  return typeof estado?.idx === "number" ? estado.idx : 0;
}

/**
 * Para onde o "Voltar" leva quando não há página anterior no app (a tela
 * foi aberta direto, por link ou favorito): para a aba da tela; já na aba,
 * para o início. No início, não há para onde voltar.
 */
function destinoAcima(pathname: string, itens: ItemMenu[], inicio: string): string | null {
  const caminho = pathname.replace(/\/+$/, "") || "/";
  if (caminho === inicio) return null;
  const aba = itens
    .filter((i) => caminho === i.to || caminho.startsWith(`${i.to}/`))
    .sort((a, b) => b.to.length - a.to.length)[0];
  return aba && aba.to !== caminho ? aba.to : inicio;
}

// Logo recortada do banner da distribuidora (fundo transparente):
//   empilhada  -> menu lateral do computador;
//   horizontal -> cabeçalho do celular (canecas ao lado do nome).
function LogoMarca({ marca, horizontal = false }: { marca: Marca; horizontal?: boolean }) {
  return (
    <Link
      to={marca.to}
      className={cn("flex min-w-0 items-center", !horizontal && "justify-center")}
      aria-label={`${marca.titulo} — início`}
    >
      {horizontal ? (
        <img
          src="/logo-deu-sede-horizontal.webp"
          alt="Distribuidora DEU SEDE!"
          width={720}
          height={155}
          className="h-12 w-auto min-w-0 max-w-full object-contain object-left"
        />
      ) : (
        <img
          src="/logo-deu-sede.webp"
          alt="Distribuidora DEU SEDE!"
          width={560}
          height={385}
          className="h-auto w-full max-w-52"
        />
      )}
    </Link>
  );
}

export function Shell({
  marca,
  itens,
  rotuloMenu,
  rodape,
  acaoCabecalho,
  pessoa,
  extrasMenuMais,
  personalizarOrdem = false,
  aviso,
  telaCheia = false,
  children,
}: {
  marca: Marca;
  itens: ItemMenu[];
  rotuloMenu: string;
  /** rodapé do menu lateral (computador) */
  rodape?: ReactNode;
  /** canto direito do cabeçalho (celular) */
  acaoCabecalho?: ReactNode;
  /** crachá de quem está usando (senhas por pessoa) */
  pessoa?: ReactNode;
  /** itens extras no fim do menu "Mais" (celular) */
  extrasMenuMais?: ReactNode;
  /** Permite reorganizar e salvar a ordem do menu neste aparelho. */
  personalizarOrdem?: boolean;
  /** faixa de aviso logo abaixo do cabeçalho */
  aviso?: ReactNode;
  /** oculta a navegação global e usa toda a janela para fluxos imersivos */
  telaCheia?: boolean;
  children: ReactNode;
}) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  // celular: a barra de cima mostra o nome da tela (como um aplicativo)
  const tituloTela = useTituloDaTela();
  // "Voltar" em todas as telas: volta para a página anterior do app; sem
  // página anterior (abriu direto), sobe para a aba ou para o início.
  const acima = destinoAcima(pathname, itens, marca.to);
  const podeVoltar = posicaoNaHistoria() > 0 || acima !== null;
  const voltar = () => {
    if (posicaoNaHistoria() > 0) navigate(-1);
    else if (acima) navigate(acima);
  };
  // Guarda em qual tela o menu "Mais" foi aberto: ao trocar de tela
  // (inclusive pelo botão voltar) ele fecha sozinho.
  const [maisAbertoEm, setMaisAbertoEm] = useState<string | null>(null);
  const storageKey = `menu-ordem:${rotuloMenu}`;
  const [ordem, setOrdem] = useState<string[]>(() => {
    try {
      const salva = localStorage.getItem(storageKey);
      const valor: unknown = salva ? JSON.parse(salva) : [];
      return Array.isArray(valor) && valor.every((item) => typeof item === "string") ? valor : [];
    } catch { return []; }
  });
  const [editandoOrdem, setEditandoOrdem] = useState(false);
  const maisAberto = maisAbertoEm === pathname;
  const setMaisAberto = (aberto: boolean) => setMaisAbertoEm(aberto ? pathname : null);

  const itensOrdenados = [...itens].sort((a, b) => {
    const ia = ordem.indexOf(a.key), ib = ordem.indexOf(b.key);
    if (ia < 0 && ib < 0) return itens.indexOf(a) - itens.indexOf(b);
    if (ia < 0) return 1;
    if (ib < 0) return -1;
    return ia - ib;
  });
  const naBarra = itensOrdenados.length <= 5 ? itensOrdenados : itensOrdenados.filter((i) => i.noCelular).slice(0, 3);
  const temMais = naBarra.length < itensOrdenados.length || !!extrasMenuMais;
  // avisos das abas que só aparecem no "Mais"
  const alertaMais = itens.filter((i) => !naBarra.includes(i)).reduce((s, i) => s + (i.alerta ?? 0), 0);
  const colunas = naBarra.length + (temMais ? 1 : 0);
  const moverItem = (indice: number, delta: number) => {
    const proximo = [...itensOrdenados];
    const destino = indice + delta;
    if (destino < 0 || destino >= proximo.length) return;
    [proximo[indice], proximo[destino]] = [proximo[destino], proximo[indice]];
    const chaves = proximo.map((item) => item.key);
    setOrdem(chaves);
    try { localStorage.setItem(storageKey, JSON.stringify(chaves)); } catch { /* armazenamento indisponível */ }
  };
  const restaurarOrdem = () => {
    setOrdem([]);
    try { localStorage.removeItem(storageKey); } catch { /* armazenamento indisponível */ }
  };

  return (
    <div className={cn("min-h-dvh bg-fundo text-texto lg:pl-64", telaCheia && "h-dvh overflow-hidden lg:pl-0")}>
      {/* ---------- Computador: menu lateral ---------- */}
      {!telaCheia && <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-verde px-3 py-5 lg:flex">
        <div className="px-2 pb-6">
          <LogoMarca marca={marca} />
        </div>
        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto" aria-label={rotuloMenu}>
          {itens.map((m) => {
            const Icon = m.icon;
            return (
              <NavLink
                key={m.key}
                to={m.to}
                end={m.end ?? m.to === marca.to}
                className={({ isActive }) =>
                  cn(
                    "flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors",
                    itemEstaAtivo(pathname, m, isActive) ? "bg-amarelo text-verde" : "text-creme/85 hover:bg-verde-600 hover:text-creme",
                  )
                }
              >
                <Icon className="size-5 shrink-0" />
                <span className="min-w-0 flex-1">{m.label}</span>
                <Bolinha n={m.alerta} texto={m.alertaTexto} />
              </NavLink>
            );
          })}
        </nav>
        <div className="mt-4 border-t border-verde-600 px-2 pt-4 text-sm">
          {rodape}
        </div>
      </aside>}

      {/* ---------- Celular: cabeçalho ---------- */}
      {!telaCheia && <header className="sticky top-0 z-20 flex h-[calc(3.5rem+env(safe-area-inset-top))] items-center justify-between gap-3 bg-verde px-4 pt-[env(safe-area-inset-top)] lg:hidden">
        <div className="flex min-w-0 items-center gap-1">
          {podeVoltar && (
            <button
              type="button"
              onClick={voltar}
              className="-ml-2 flex size-10 shrink-0 items-center justify-center rounded-xl text-creme hover:bg-verde-600"
              aria-label="Voltar"
              title="Voltar"
            >
              <ArrowLeft className="size-5" />
            </button>
          )}
          {tituloTela ? (
            <h1 className="truncate text-lg font-bold text-creme">{tituloTela}</h1>
          ) : (
            <LogoMarca marca={marca} horizontal />
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {pessoa}
          {acaoCabecalho}
          <ThemeToggle />
        </div>
      </header>}

      {/* Computador: "Voltar" à esquerda e tema claro/escuro (só o ícone) à
          direita, alinhados com o conteúdo */}
      {!telaCheia && (
        <div className="mx-auto hidden w-full max-w-6xl items-center justify-between gap-3 px-8 pt-3 lg:flex">
          {podeVoltar ? (
            <button
              type="button"
              onClick={voltar}
              className="-ml-3 flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-verde hover:bg-offwhite"
            >
              <ArrowLeft className="size-4" /> Voltar
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2 [&_button]:border-linha [&_button]:text-texto">
            {pessoa}
            <ThemeToggle variante="pagina" />
          </div>
        </div>
      )}

      {!telaCheia && aviso}

      <main className={cn(
        "mx-auto w-full max-w-6xl px-4 pt-3 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-6 lg:px-8 lg:pt-3 lg:pb-10",
        // PDV em tela cheia: fica acima da barrinha do iPhone (app instalado)
        telaCheia && "h-dvh max-w-none overflow-hidden p-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:px-0 lg:px-0 lg:pt-[env(safe-area-inset-top)] lg:pb-[env(safe-area-inset-bottom)]",
      )}>{children}</main>

      {/* ---------- Celular: barra inferior ---------- */}
      {!telaCheia && <nav
        aria-label={rotuloMenu}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-linha bg-superficie pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <ul className="grid" style={{ gridTemplateColumns: `repeat(${colunas}, minmax(0, 1fr))` }}>
          {naBarra.map((m) => {
            const Icon = m.icon;
            return (
              <li key={m.key}>
                <NavLink
                  to={m.to}
                  end={m.end ?? m.to === marca.to}
                  className={({ isActive }) =>
                    cn(
                      "flex h-16 flex-col items-center justify-center gap-1 px-1 text-center text-[11px] leading-tight font-medium",
                      itemEstaAtivo(pathname, m, isActive) ? "text-verde" : "text-texto-suave",
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span className={cn("relative flex h-7 w-12 items-center justify-center rounded-full", isActive && "bg-amarelo")}>
                        <Icon className="size-5" />
                        <Bolinha n={m.alerta} texto={m.alertaTexto} className="absolute top-0 right-2" />
                      </span>
                      {m.shortLabel}
                    </>
                  )}
                </NavLink>
              </li>
            );
          })}
          {temMais && (
            <li>
              <button
                type="button"
                onClick={() => setMaisAberto(true)}
                className="flex h-16 w-full flex-col items-center justify-center gap-1 text-[11px] font-medium text-texto-suave"
                aria-haspopup="dialog"
                aria-expanded={maisAberto}
              >
                <span className="relative flex h-7 w-12 items-center justify-center rounded-full">
                  <Menu className="size-5" />
                  <Bolinha n={alertaMais} className="absolute top-0 right-2" />
                </span>
                Mais
              </button>
            </li>
          )}
        </ul>
      </nav>}

      {/* ---------- Celular: menu "Mais" ---------- */}
      {maisAberto && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu completo">
          <button type="button" className="absolute inset-0 bg-verde/50" aria-label="Fechar menu" onClick={() => setMaisAberto(false)} />
          <div className="absolute inset-x-0 bottom-0 max-h-[90dvh] overflow-y-auto rounded-t-2xl bg-superficie px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-base font-semibold text-verde">Menu</p>
              <button
                type="button"
                onClick={() => setMaisAberto(false)}
                className="flex size-11 items-center justify-center rounded-xl text-verde hover:bg-offwhite"
                aria-label="Fechar"
              >
                <X className="size-5" />
              </button>
            </div>
            <ul className="grid grid-cols-3 gap-2">
              {itensOrdenados.map((m) => {
                const Icon = m.icon;
                return (
                  <li key={m.key}>
                    <NavLink
                      to={m.to}
                      end={m.end ?? m.to === marca.to}
                      onClick={() => setMaisAberto(false)}
                      className={({ isActive }) =>
                        cn(
                          "flex h-20 flex-col items-center justify-center gap-1.5 rounded-xl border px-1 text-center text-xs font-medium",
                          itemEstaAtivo(pathname, m, isActive) ? "border-amarelo bg-amarelo/15 text-verde" : "border-linha text-verde",
                        )
                      }
                    >
                      <span className="relative">
                        <Icon className="size-5" />
                        <Bolinha n={m.alerta} texto={m.alertaTexto} className="absolute -top-1 -right-2" />
                      </span>
                      {m.label}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
            {personalizarOrdem && (
              <div className="mt-3 border-t border-linha pt-3">
                {!editandoOrdem ? (
                  <button type="button" onClick={() => setEditandoOrdem(true)} className="w-full rounded-xl border border-linha px-3 py-2.5 text-sm font-medium text-verde">
                    Personalizar ordem das abas
                  </button>
                ) : (
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <p className="text-sm font-semibold text-verde">Ordem das abas</p>
                      <button type="button" onClick={restaurarOrdem} className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-texto-suave"><RotateCcw className="size-3.5" /> Padrão</button>
                    </div>
                    <ol className="max-h-52 space-y-1 overflow-y-auto">
                      {itensOrdenados.map((item, indice) => (
                        <li key={item.key} className="flex items-center justify-between rounded-lg bg-offwhite px-3 py-1.5 text-sm text-verde">
                          <span>{item.label}</span>
                          <span className="flex gap-1">
                            <button type="button" disabled={indice === 0} onClick={() => moverItem(indice, -1)} aria-label={`Mover ${item.label} para cima`} className="flex size-8 items-center justify-center rounded-md disabled:opacity-30"><ArrowUp className="size-4" /></button>
                            <button type="button" disabled={indice === itensOrdenados.length - 1} onClick={() => moverItem(indice, 1)} aria-label={`Mover ${item.label} para baixo`} className="flex size-8 items-center justify-center rounded-md disabled:opacity-30"><ArrowDown className="size-4" /></button>
                          </span>
                        </li>
                      ))}
                    </ol>
                    <button type="button" onClick={() => setEditandoOrdem(false)} className="mt-2 w-full rounded-xl bg-verde px-3 py-2.5 text-sm font-semibold text-creme">Concluir</button>
                  </div>
                )}
              </div>
            )}
            {extrasMenuMais && <div className="mt-3 flex flex-col gap-2">{extrasMenuMais}</div>}
          </div>
        </div>
      )}
    </div>
  );
}
