// "PERMANECER CONECTADO" no login da administração (pedido do dono, 30/12/2026).
//
// Marcado (o padrão): o login fica guardado no aparelho, como sempre foi (o
// Supabase guarda a sessão) e o usuário digitado fica lembrado para a próxima vez.
// Desmarcado (aparelho de outra pessoa): vale só enquanto o navegador está
// aberto. Um cookie de sessão (vale para todas as abas e some quando o
// navegador fecha) marca que o navegador ainda é o mesmo; ao abrir de novo
// sem ele, o app sai sozinho.

export interface Aparelho {
  ler(chave: string): string | null;
  gravar(chave: string, valor: string): void;
  apagar(chave: string): void;
  temCookie(): boolean;
  marcarCookie(): void;
}

export const CHAVE_TEMPORARIO = "deusede.login-temporario";
export const CHAVE_USUARIO = "deusede.login-usuario";
export const COOKIE_NAVEGADOR = "deusede_navegador_aberto";

/** Depois de entrar com sucesso. */
export function aoEntrar(a: Aparelho, usuario: string, permanecer: boolean) {
  if (permanecer) {
    a.apagar(CHAVE_TEMPORARIO);
    if (usuario.trim()) a.gravar(CHAVE_USUARIO, usuario.trim());
  } else {
    a.gravar(CHAVE_TEMPORARIO, "1");
    a.apagar(CHAVE_USUARIO);
    a.marcarCookie();
  }
}

/** Ao abrir o app: entrou sem "permanecer conectado" e o navegador foi fechado e aberto de novo. */
export function deveSairAoAbrir(a: Aparelho): boolean {
  return a.ler(CHAVE_TEMPORARIO) === "1" && !a.temCookie();
}

/** Ao sair (botão Sair ou saída automática). O usuário lembrado continua. */
export function aoSair(a: Aparelho) {
  a.apagar(CHAVE_TEMPORARIO);
}

export function usuarioLembrado(a: Aparelho): string {
  return a.ler(CHAVE_USUARIO) ?? "";
}

export const aparelhoDoNavegador: Aparelho = {
  ler: (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  gravar: (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* sem armazenamento */
    }
  },
  apagar: (k) => {
    try {
      localStorage.removeItem(k);
    } catch {
      /* sem armazenamento */
    }
  },
  temCookie: () => typeof document !== "undefined" && document.cookie.split(";").some((c) => c.trim().startsWith(`${COOKIE_NAVEGADOR}=`)),
  marcarCookie: () => {
    // sem "expires": cookie de sessão, some quando o navegador fecha
    document.cookie = `${COOKIE_NAVEGADOR}=1; path=/; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  },
};
