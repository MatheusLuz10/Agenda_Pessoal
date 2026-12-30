import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom";
import { AberturaAnoNovo } from "@/components/AberturaAnoNovo";
import { AppLayout } from "@/components/layout/AppLayout";
import { RequireAuth } from "@/components/layout/RequireAuth";
import { AuthProvider } from "@/contexts/AuthContext";
import { LoginPage } from "@/pages/LoginPage";
import { deuSedeRoutes } from "@/modules/deu-sede/routes";
import { PortaPessoa, SenhaProvider } from "@/modules/deu-sede/senha";
import { TravaSoPedidos } from "@/modules/deu-sede/acessoPedidos";
import { TravaAtendente } from "@/modules/deu-sede/acessoAtendente";
import { ThemeProvider } from "@/contexts/ThemeProvider";
import { telaSobDemanda } from "@/lib/telaSobDemanda";
import { BRASEIRO_OCULTO } from "@/modules/deu-sede/acessoBraseiro";

// Telas baixadas só quando são abertas (ver src/lib/telaSobDemanda.tsx).
const InicioPage = telaSobDemanda(() => import("@/modules/promocoes/InicioPage"), "InicioPage");
const PdvPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/PdvPage"), "PdvPage");
const BraseiroPage = telaSobDemanda(() => import("@/modules/braseiro/BraseiroPage"), "BraseiroPage");
// site para os clientes (0086): público, sem login
const ContatoPage = telaSobDemanda(() => import("@/pages/ContatoPage"), "ContatoPage");
const RastrearPedidoPage = telaSobDemanda(() => import("@/pages/RastrearPedidoPage"), "RastrearPedidoPage");
const MeusPedidosPage = telaSobDemanda(() => import("@/pages/MeusPedidosPage"), "MeusPedidosPage");
const ClienteEntrarPage = telaSobDemanda(() => import("@/pages/ClienteEntrarPage"), "ClienteEntrarPage");
const ClienteCadastroPage = telaSobDemanda(() => import("@/pages/ClienteCadastroPage"), "ClienteCadastroPage");
const MotoboyCadastroPage = telaSobDemanda(() => import("@/pages/MotoboyCadastroPage"), "MotoboyCadastroPage");
const MotoboyStatusPage = telaSobDemanda(() => import("@/pages/MotoboyStatusPage"), "MotoboyStatusPage");
const EntregadorPage = telaSobDemanda(() => import("@/pages/EntregadorPage"), "EntregadorPage");

// Abas do app: Início (promoções do BRASEIRO e da DEU SEDE!), ADM - DEU
// SEDE! (compras, estoque, financeiro...), PDV e BRASEIRO.
//
// O Calendário (com o assistente de tarefas) saiu do app: os arquivos
// continuam em src/pages, src/components e src/contexts, sem uso.
//
// "Meu trabalho" (com TTK e relatórios), "Conecta Rede" (com a página
// pública /solicitar-servico), "Gestão de tempo", "Finanças", "Documentos"
// e as Configurações da Agenda saíram do app. Os arquivos continuam em src/pages e src/contexts, sem uso — para
// voltar com alguma, basta recolocar a rota e o provider aqui.
// Senhas por pessoa (0035): uma só para o app todo; antes de qualquer tela,
// "Quem está usando?".
function ComSenha() {
  return (
    <SenhaProvider>
      <PortaPessoa>
        <Outlet />
      </PortaPessoa>
    </SenhaProvider>
  );
}

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <AberturaAnoNovo />
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            {/* tela inicial única, sem pular para o painel se já houver login */}
            <Route path="/inicio" element={<LoginPage inicio />} />
            {/* site para os clientes (página de contato): aberto, sem login */}
            <Route path="/contato" element={<ContatoPage />} />
            {/* 0124: "Sou cliente" (WhatsApp e senha); 0123: cadastro do cliente */}
            {/* 0126: andamento pelo código (sem cadastro) e histórico (quem entrou) */}
            <Route path="/contato/pedido" element={<RastrearPedidoPage />} />
            <Route path="/contato/pedido/:codigo" element={<RastrearPedidoPage />} />
            <Route path="/contato/pedidos" element={<MeusPedidosPage />} />
            <Route path="/contato/entrar" element={<ClienteEntrarPage />} />
            <Route path="/contato/cadastro" element={<ClienteCadastroPage />} />
            {/* 0092: "Seja nosso motoboy" e a tela do motoboy (link pessoal): abertos, sem login */}
            <Route path="/contato/motoboy" element={<MotoboyCadastroPage />} />
            {/* 0096: consulta da aprovação pelo código e criação da senha */}
            <Route path="/contato/motoboy/status" element={<MotoboyStatusPage />} />
            <Route path="/entregador" element={<EntregadorPage />} />
            {/* o Braseiro não tem mais cardápio para o cliente: o link antigo volta ao início */}
            <Route path="/cardapio" element={<Navigate to="/" replace />} />
            {/* as entregas do Braseiro (0074) saíram do app: os links antigos voltam ao início */}
            <Route path="/pedir" element={<Navigate to="/" replace />} />

            <Route element={<RequireAuth />}>
            {/* login "só pedidos de compra": fica preso em /deu-sede/pedidos */}
            <Route element={<ComSenha />}>
            <Route element={<TravaSoPedidos />}>
            {/* atendente: só a venda do PDV (ver modules/deu-sede/acessoAtendente) */}
            <Route element={<TravaAtendente />}>
            {/* DEU SEDE! (gestão de compras): menu próprio, mesmo visual —
                ver src/modules/deu-sede. */}
            {deuSedeRoutes}

            {/* BRASEIRO: aba com visual próprio (tela inteira); o Gerenciar
                pede a senha do ADM */}
            <Route
              path="/braseiro"
              element={BRASEIRO_OCULTO ? <Navigate to="/" replace /> : <BraseiroPage />}
            />

            <Route element={<AppLayout />}>
              <Route index element={<InicioPage />} />
              <Route
                path="/pdv"
                element={<PdvPage />}
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
            </Route>
            </Route>
            </Route>
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
