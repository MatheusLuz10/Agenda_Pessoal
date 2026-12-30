import { Navigate, Route } from "react-router-dom";
import { DeuSedeLayout } from "@/modules/deu-sede/components/DeuSedeLayout";
import { ComprasLayout } from "@/modules/deu-sede/components/ComprasLayout";
import { AVISOS_ADM_ATIVO, DEU_SEDE_BASE, rota } from "@/modules/deu-sede/config/modules";
import { telaSobDemanda } from "@/lib/telaSobDemanda";

// Cada tela é baixada só quando é aberta (ver src/lib/telaSobDemanda.tsx).
const DashboardPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/DashboardPage"), "DashboardPage");
const NotFoundPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/NotFoundPage"), "NotFoundPage");
const SettingsPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/SettingsPage"), "SettingsPage");
const ProdutosPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/produtos/ProdutosPage"), "ProdutosPage");
const ProdutoFormPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/produtos/ProdutoFormPage"), "ProdutoFormPage");
const ProdutoDetalhePage = telaSobDemanda(() => import("@/modules/deu-sede/pages/produtos/ProdutoDetalhePage"), "ProdutoDetalhePage");
const FornecedoresPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/fornecedores/FornecedoresPage"), "FornecedoresPage");
const FornecedorFormPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/fornecedores/FornecedorFormPage"), "FornecedorFormPage");
const FornecedorDetalhePage = telaSobDemanda(() => import("@/modules/deu-sede/pages/fornecedores/FornecedorDetalhePage"), "FornecedorDetalhePage");
const PedidosPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/pedidos/PedidosPage"), "PedidosPage");
const PedidoSimplesPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/pedidos/PedidoSimplesPage"), "PedidoSimplesPage");
const PedidoDetalhePage = telaSobDemanda(() => import("@/modules/deu-sede/pages/pedidos/PedidoDetalhePage"), "PedidoDetalhePage");
const PedidoEditarPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/pedidos/PedidoEditarPage"), "PedidoEditarPage");
const RecebimentosPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/recebimentos/RecebimentosPage"), "RecebimentosPage");
const RegistrarRecebimentoPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/recebimentos/RegistrarRecebimentoPage"), "RegistrarRecebimentoPage");
const EstoquePage = telaSobDemanda(() => import("@/modules/deu-sede/pages/estoque/EstoquePage"), "EstoquePage");
const EntradaNotaPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/estoque/EntradaNotaPage"), "EntradaNotaPage");
const GestaoVendasPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/GestaoVendasPage"), "GestaoVendasPage");
const RelatoriosPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/RelatoriosPage"), "RelatoriosPage");
const CompararPrecosPage = telaSobDemanda(() => import("@/modules/comparar/CompararPrecosPage"), "CompararPrecosPage");
const DocumentosPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/DocumentosPage"), "DocumentosPage");
const AvisosAdmPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/AvisosAdmPage"), "AvisosAdmPage");
const SaudeFinanceiraPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/SaudeFinanceiraPage"), "SaudeFinanceiraPage");
const RotinasPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/RotinasPage"), "RotinasPage");
const ClientesPesquisaPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/ClientesPesquisaPage"), "ClientesPesquisaPage");
const CaixaPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/CaixaPage"), "CaixaPage");
const CaixinhaPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/CaixinhaPage"), "CaixinhaPage");
const MotoboysPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/MotoboysPage"), "MotoboysPage");
const TvPlayPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/TvPlayPage"), "TvPlayPage");
const SitePage = telaSobDemanda(() => import("@/modules/deu-sede/pages/site/SitePage"), "SitePage");
const ContasPagarPage = telaSobDemanda(() => import("@/modules/deu-sede/pages/financeiro/ContasPagarPage"), "ContasPagarPage");

// Rotas da seção DEU SEDE!. Entram no App.tsx dentro do
// <RequireAuth />, então valem as mesmas regras de login do app
// (sem .env.local = modo de teste local, sem login).
export const deuSedeRoutes = (
  <Route path={DEU_SEDE_BASE} element={<DeuSedeLayout />}>
    <Route index element={<DashboardPage />} />
    <Route path="produtos" element={<ProdutosPage />} />
    <Route path="produtos/novo" element={<ProdutoFormPage />} />
    <Route path="produtos/:id" element={<ProdutoDetalhePage />} />
    <Route path="produtos/:id/editar" element={<ProdutoFormPage />} />
    <Route path="fornecedores" element={<FornecedoresPage />} />
    <Route path="fornecedores/novo" element={<FornecedorFormPage />} />
    <Route path="fornecedores/:id" element={<FornecedorDetalhePage />} />
    <Route path="fornecedores/:id/editar" element={<FornecedorFormPage />} />
    {/* Cotações e Comparação de preços saíram do app (migração 0020): links antigos vão para o Montar pedido */}
    <Route path="cotacoes/*" element={<Navigate to={rota("pedidos", "montar")} replace />} />
    <Route path="comparacao" element={<Navigate to={rota("pedidos", "montar")} replace />} />
    <Route element={<ComprasLayout />}>
      <Route path="pedidos" element={<PedidosPage />} />
      <Route path="pedidos/montar" element={<PedidoSimplesPage />} />
      <Route path="pedidos/montar-comparacao" element={<Navigate to={rota("pedidos", "montar")} replace />} />
      <Route path="pedidos/:id" element={<PedidoDetalhePage />} />
      <Route path="pedidos/:id/editar" element={<PedidoEditarPage />} />
      <Route path="recebimentos" element={<RecebimentosPage />} />
      <Route path="recebimentos/novo/:pedidoId" element={<RegistrarRecebimentoPage />} />
    </Route>
    <Route path="pdv" element={<Navigate to="/pdv" replace />} />
    <Route path="estoque" element={<EstoquePage />} />
    <Route path="estoque/entrada" element={<EntradaNotaPage />} />
    {/* "Sistema de risco" saiu do menu (o arquivo continua em pages/RiscoPage.tsx) */}
    <Route path="risco" element={<Navigate to={rota()} replace />} />
    <Route path="contas" element={<ContasPagarPage />} />
    <Route path="saude-financeira" element={<SaudeFinanceiraPage />} />
    <Route path="rotinas" element={<RotinasPage />} />
    <Route path="caixa" element={<CaixaPage />} />
    <Route path="caixinha" element={<CaixinhaPage />} />
    <Route path="clientes" element={<ClientesPesquisaPage />} />
    <Route path="relatorios" element={<RelatoriosPage />} />
    <Route path="vendas" element={<GestaoVendasPage />} />
    <Route path="comparar-precos" element={<CompararPrecosPage />} />
    {/* contas pessoais agora ficam dentro de Contas a pagar (só para o Matheus) */}
    <Route path="contas-pessoais" element={<Navigate to={`${rota("contas")}?parte=pessoais`} replace />} />
    <Route path="documentos" element={<DocumentosPage />} />
    {/* "Guardar nota" agora fica dentro de Documentos */}
    <Route path="fotos-notas" element={<Navigate to={`${rota("documentos")}?aba=notas`} replace />} />
    {/* "Avisos ADM" em standby: liga/desliga em config/modules.ts (AVISOS_ADM_ATIVO) */}
    <Route path="avisos" element={AVISOS_ADM_ATIVO ? <AvisosAdmPage /> : <Navigate to={rota()} replace />} />
    <Route path="site" element={<SitePage />} />
    {/* aba Play: cervejas com preço em tela cheia para a TV da loja */}
    <Route path="tv" element={<TvPlayPage />} />
    <Route path="motoboys" element={<MotoboysPage />} />
    {/* Registros agora ficam dentro de Configurações */}
    <Route path="registros" element={<Navigate to={`${rota("configuracoes")}?aba=registros`} replace />} />
    <Route path="configuracoes" element={<SettingsPage />} />
    <Route path="*" element={<NotFoundPage />} />
  </Route>
);
