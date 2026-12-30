import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import {
  ArrowLeft,
  Bike,
  Droplet,
  Eye,
  EyeOff,
  Lock,
  ShoppingBag,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { isSupabaseConfigured } from "@/lib/supabaseClient";
import { aoEntrar, aparelhoDoNavegador, usuarioLembrado } from "@/lib/permanecerConectado";

// Tela "/login" — porta de entrada quando o Supabase está configurado.
// Tela inicial única (dez/2026): logo da DEU SEDE!, "Sou cliente" (site
// da loja) e "Sou motoboy" (entrar do motoboy, WhatsApp e senha). O login da
// administração (e-mail ou usuário e senha) fica no ícone "ADM" no topo.
// "/inicio": a mesma tela, mas aparece mesmo com a administração conectada
// neste aparelho (é para onde o "Sair" do site do cliente volta).
export function LoginPage({ inicio = false }: { inicio?: boolean }) {
  const { session, signIn } = useAuth();
  const [adm, setAdm] = useState(() =>
    new URLSearchParams(window.location.search).has("adm"),
  );
  // "Permanecer conectado" (30/12): marcado, o usuário fica lembrado aqui
  const [lembrado] = useState(() => usuarioLembrado(aparelhoDoNavegador));
  const [email, setEmail] = useState(lembrado);
  const [permanecer, setPermanecer] = useState(true);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (session && (adm || !inicio)) return <Navigate to="/" replace />;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    // "pedidos" (sem @) é o usuário do login só de pedidos de compra
    const usuario = email.trim();
    const { error } = await signIn(
      usuario.includes("@") ? usuario : `${usuario.toLowerCase()}@deusede.app`,
      password,
    );
    if (!error) aoEntrar(aparelhoDoNavegador, usuario, permanecer);
    setSubmitting(false);
    if (error) setError(error);
  }

  if (!adm)
    return (
      <div className="relative flex min-h-dvh flex-col items-center justify-center gap-8 bg-verde px-6 pt-[env(safe-area-inset-top)] pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">
        <button
          type="button"
          onClick={() => setAdm(true)}
          aria-label="Área administrativa"
          className="absolute top-[calc(env(safe-area-inset-top)+0.75rem)] right-3 flex flex-col items-center gap-0.5 rounded-xl px-2.5 py-1.5 text-[11px] font-bold tracking-wider text-white/80 hover:bg-white/10"
        >
          <span>ADM</span>
          <Lock className="size-5" />
        </button>
        <img
          src="/logo-deu-sede.webp"
          alt="DEU SEDE!"
          className="h-36 w-auto max-w-[80vw] object-contain"
        />
        <div className="flex w-full max-w-sm flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <Link
              to="/contato"
              className="flex h-16 items-center justify-center gap-3 rounded-2xl bg-[#ffffff] text-lg font-extrabold text-[#001f07] shadow active:scale-[0.99]"
            >
              <ShoppingBag className="size-6" /> Sou cliente
            </Link>
            <p className="text-center text-sm font-semibold text-white/85">
              Que bom ter você aqui na Deu Sede!
            </p>
            <Link
              to="/contato/cadastro"
              className="flex min-h-11 items-center justify-center text-[15px] font-bold text-white underline underline-offset-4"
            >
              Ainda não sou cliente
            </Link>
            {/* pedido do dono (30/12): comprar sem se cadastrar */}
            <Link
              to="/contato"
              className="flex min-h-11 items-center justify-center text-[15px] font-bold text-white underline underline-offset-4"
            >
              Fazer pedido avulso, sem cadastro
            </Link>
          </div>
          <div className="flex flex-col gap-1.5">
            {/* /entregador tem a própria página (manifesto das entregas): recarrega */}
            <a
              href="/entregador"
              className="flex h-16 items-center justify-center gap-3 rounded-2xl bg-[#ffd23f] text-lg font-extrabold text-[#001f07] shadow active:scale-[0.99]"
            >
              <Bike className="size-6" /> Sou motoboy
            </a>
            <Link
              to="/contato/motoboy"
              className="flex min-h-11 items-center justify-center text-[15px] font-bold text-white underline underline-offset-4"
            >
              Ainda não sou motoboy: fazer cadastro
            </Link>
            <p className="text-center text-sm font-semibold text-white/85">
              Faça parte do nosso time
            </p>
          </div>
        </div>
      </div>
    );

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-verde px-4">
      <button
        type="button"
        onClick={() => setAdm(false)}
        className="flex items-center gap-1.5 self-center text-sm font-semibold text-white/80 hover:text-white"
      >
        <ArrowLeft className="size-4" /> Voltar para o início
      </button>
      <Card className="w-full max-w-sm">
        <CardHeader className="items-center text-center">
          <div className="mb-2 flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Droplet className="size-5" />
          </div>
          <CardTitle>Área administrativa</CardTitle>
          <CardDescription>
            Acesse o sistema da Distribuidora DEU SEDE!
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {!isSupabaseConfigured && (
              <p className="text-sm text-destructive">
                O login seguro ainda não está configurado. Defina as variáveis
                do Supabase para habilitá-lo.
              </p>
            )}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="login-email">E-mail ou usuário</Label>
              <Input
                id="login-email"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoFocus={!lembrado}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="login-password">Senha</Label>
              <div className="relative">
                <Input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  autoFocus={Boolean(lembrado)}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((current) => !current)}
                  aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? (
                    <EyeOff className="size-4" />
                  ) : (
                    <Eye className="size-4" />
                  )}
                </button>
              </div>
            </div>
            {/* marcado: continua conectado mesmo fechando o navegador (como sempre foi) */}
            <label className="flex cursor-pointer items-start gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={permanecer}
                onChange={(e) => setPermanecer(e.target.checked)}
                className="mt-0.5 size-4 shrink-0 accent-primary"
              />
              <span>
                <span className="font-medium">Permanecer conectado</span>
                <span className="block text-xs text-muted-foreground">
                  Desmarque em aparelho de outra pessoa: ao fechar o navegador,
                  sai sozinho.
                </span>
              </span>
            </label>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button
              type="submit"
              disabled={submitting || !isSupabaseConfigured}
              className="mt-1"
            >
              {submitting ? "Entrando..." : "Entrar"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
