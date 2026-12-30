import * as React from "react";
import { createContext, useContext, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase, isSupabaseConfigured } from "@/lib/supabaseClient";
import { aoSair, aparelhoDoNavegador, deveSairAoAbrir } from "@/lib/permanecerConectado";

const LEGACY_LOCAL_AUTH_KEYS = ["agenda-admin-password", "agenda-admin-session"];

interface AuthContextValue {
  session: Session | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Sessão salva pelo Supabase neste aparelho (usada só sem internet). */
function sessaoOffline(): Session | null {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) ?? "";
      if (/^sb-.+-auth-token$/.test(k)) {
        const s = JSON.parse(localStorage.getItem(k) ?? "null");
        if (s?.user?.id && s?.refresh_token) return s as Session;
      }
    }
  } catch {
    /* sem localStorage */
  }
  return null;
}

// Controla a sessão de login do Supabase Auth. Quando o Supabase não está
// configurado (modo mock local), este provider não faz nada de especial:
// considera que "não há sessão para checar" e libera o app direto — a
// tela de login só entra em cena quando há um banco real para proteger.
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);

  useEffect(() => {
    LEGACY_LOCAL_AUTH_KEYS.forEach((key) => localStorage.removeItem(key));
    if (!isSupabaseConfigured) return;

    const iniciar = async () => {
      // Entrou SEM "permanecer conectado" e o navegador foi fechado e aberto
      // de novo: sai sozinho (só neste aparelho; funciona sem internet).
      if (deveSairAoAbrir(aparelhoDoNavegador)) {
        aoSair(aparelhoDoNavegador);
        await import("@/modules/deu-sede/data/cliente").then((m) => m.limparDadosDoAparelho()).catch(() => undefined);
        await supabase!.auth.signOut({ scope: "local" }).catch(() => undefined);
      }
      // Recupera a sessão atual (se o usuário já tinha logado antes e o
      // token ainda é válido, ficou salvo no localStorage pelo supabase-js).
      const { data } = await supabase!.auth.getSession();
      // Sem internet, o login antigo pode não conseguir se renovar: vale a
      // sessão guardada no aparelho até a internet voltar (aí o Supabase
      // renova sozinho). Os dados vêm do modo offline do DEU SEDE!.
      setSession(data.session ?? (navigator.onLine ? null : sessaoOffline()));
      setLoading(false);
    };
    void iniciar();

    // Reage a login/logout/expiração de token em tempo real, em qualquer
    // aba aberta — assim a UI nunca fica com um estado de sessão velho.
    const { data: listener } = supabase!.auth.onAuthStateChange((event, newSession) => {
      // sem internet, uma renovação que falhou não desloga quem já estava logado
      if (!newSession && event !== "SIGNED_OUT" && !navigator.onLine) return;
      setSession(newSession);
    });

    return () => listener.subscription.unsubscribe();
  }, []);

  // Tenta logar com e-mail/senha. Retorna uma mensagem de erro em
  // português (ou null em caso de sucesso) para a LoginPage exibir.
  const signIn: AuthContextValue["signIn"] = async (email, password) => {
    if (!supabase) return { error: "Configure o Supabase para habilitar o login seguro." };
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { error: "E-mail ou senha inválidos." };
    return { error: null };
  };

  const signOut = async () => {
    // segurança: ao sair, os dados guardados no aparelho são apagados
    // (os envios que ainda esperam internet continuam guardados)
    await import("@/modules/deu-sede/data/cliente").then((m) => m.limparDadosDoAparelho()).catch(() => undefined);
    aoSair(aparelhoDoNavegador);
    if (supabase) await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider value={{ session, loading, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth deve ser usado dentro de AuthProvider");
  return ctx;
}
