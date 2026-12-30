import { describe, expect, it } from "vitest";
import { aoEntrar, aoSair, CHAVE_TEMPORARIO, deveSairAoAbrir, usuarioLembrado, type Aparelho } from "@/lib/permanecerConectado";

// aparelho de mentira: "fecharNavegador" apaga o cookie de sessão (o localStorage fica)
function aparelho() {
  const dados = new Map<string, string>();
  let cookie = false;
  const a: Aparelho & { fecharNavegador(): void; dados: Map<string, string> } = {
    dados,
    ler: (k) => dados.get(k) ?? null,
    gravar: (k, v) => void dados.set(k, v),
    apagar: (k) => void dados.delete(k),
    temCookie: () => cookie,
    marcarCookie: () => void (cookie = true),
    fecharNavegador: () => void (cookie = false),
  };
  return a;
}

describe("permanecer conectado", () => {
  it("marcado: continua conectado depois de fechar o navegador e lembra o usuário", () => {
    const a = aparelho();
    aoEntrar(a, "  matheus ", true);
    a.fecharNavegador();
    expect(deveSairAoAbrir(a)).toBe(false);
    expect(usuarioLembrado(a)).toBe("matheus");
  });

  it("desmarcado: enquanto o navegador está aberto continua; fechou e abriu, sai", () => {
    const a = aparelho();
    aoEntrar(a, "pedidos", false);
    expect(deveSairAoAbrir(a)).toBe(false);
    expect(usuarioLembrado(a)).toBe("");
    a.fecharNavegador();
    expect(deveSairAoAbrir(a)).toBe(true);
    aoSair(a);
    expect(deveSairAoAbrir(a)).toBe(false);
  });

  it("entrar de novo marcando desfaz o login temporário", () => {
    const a = aparelho();
    aoEntrar(a, "pedidos", false);
    aoEntrar(a, "pedidos", true);
    a.fecharNavegador();
    expect(a.ler(CHAVE_TEMPORARIO)).toBeNull();
    expect(deveSairAoAbrir(a)).toBe(false);
  });

  it("quem nunca usou a opção (login antigo) continua conectado", () => {
    const a = aparelho();
    expect(deveSairAoAbrir(a)).toBe(false);
    expect(usuarioLembrado(a)).toBe("");
  });

  it("sair não esquece o usuário lembrado", () => {
    const a = aparelho();
    aoEntrar(a, "matheus", true);
    aoSair(a);
    expect(usuarioLembrado(a)).toBe("matheus");
  });
});
