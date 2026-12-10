// frontend/src/App.jsx
import React, { Suspense, lazy } from "react";
import {
  BrowserRouter as Router,
  Routes,
  Route,
  useLocation,
  Navigate,
} from "react-router-dom";
import Navbar from "./components/Navbar.jsx";
import ErrorBoundary from "./components/ErrorBoundary.jsx";
import { ProtectedRoute } from "./components/ProtectedRoute.jsx";
import { FeatureRoute } from "./components/FeatureRoute.jsx";
import { PermissionRoute } from "./components/PermissionRoute.jsx";
import { BillingGate } from "./components/BillingGate.jsx";
import { LoadingSpinner } from "./components/ui";
import AppUpdateBanner from "./components/AppUpdateBanner.jsx";
import { PERMISSIONS } from "./utils/permissions.js";
import { useAuth } from "./context/AuthContext.jsx";

const Home = lazy(() => import("./Pages/Home.jsx"));
const Login = lazy(() => import("./Pages/Login.jsx"));
const Register = lazy(() => import("./Pages/Register.jsx"));
const ForgotPassword = lazy(() => import("./Pages/ForgotPassword.jsx"));
const ResetPassword = lazy(() => import("./Pages/ResetPassword.jsx"));
const AcceptInvite = lazy(() => import("./Pages/AcceptInvite.jsx"));
const Termos = lazy(() => import("./Pages/Termos.jsx"));
const Privacidade = lazy(() => import("./Pages/Privacidade.jsx"));
const Conta = lazy(() => import("./Pages/Conta.jsx"));
const Frota = lazy(() => import("./Pages/Frota.jsx"));
const CadastroCaminhao = lazy(() => import("./Pages/CadastroCaminhao.jsx"));
const CaminhaoDetail = lazy(() => import("./Pages/CaminhaoDetail.jsx"));
const Pneus = lazy(() => import("./Pages/Pneus.jsx"));
const PneusEstoque = lazy(() => import("./Pages/PneusEstoque.jsx"));
const PneuAtribuir = lazy(() => import("./Pages/PneuAtribuir.jsx"));
const EditCaminhao = lazy(() => import("./Pages/EditCaminhao.jsx"));
const EditPneu = lazy(() => import("./Pages/EditPneu.jsx"));
const ManutencaoGastos = lazy(() => import("./Pages/ManutencaoGastos.jsx"));
const Relatorios = lazy(() => import("./Pages/Relatorios.jsx"));
const OrdensColeta = lazy(() => import("./Pages/OrdensColeta.jsx"));
const NotasEstoque = lazy(() => import("./Pages/NotasEstoque.jsx"));
const FiscalCte = lazy(() => import("./Pages/FiscalCte.jsx"));
const FiscalMdfe = lazy(() => import("./Pages/FiscalMdfe.jsx"));
const FiscalCiot = lazy(() => import("./Pages/FiscalCiot.jsx"));
const FiscalEmpresas = lazy(() => import("./Pages/FiscalEmpresas.jsx"));
const FiscalSeguro = lazy(() => import("./Pages/FiscalSeguro.jsx"));
const Usuarios = lazy(() => import("./Pages/Usuarios.jsx"));
const Assinatura = lazy(() => import("./Pages/Assinatura.jsx"));
const Empresa = lazy(() => import("./Pages/Empresa.jsx"));
const Motoristas = lazy(() => import("./Pages/Motoristas.jsx"));
const Viagens = lazy(() => import("./Pages/viagens/Viagens.jsx"));
const ViagemDetail = lazy(() => import("./Pages/viagens/ViagemDetail.jsx"));
const FretesReceber = lazy(() => import("./Pages/viagens/FretesReceber.jsx"));
const Clientes = lazy(() => import("./Pages/clientes/Clientes.jsx"));
const ContasPagar = lazy(() => import("./Pages/financeiro/ContasPagar.jsx"));
const ClienteDetalhe = lazy(() => import("./Pages/clientes/ClienteDetalhe.jsx"));
const Documentos = lazy(() => import("./Pages/Documentos.jsx"));
const Auditoria = lazy(() => import("./Pages/Auditoria.jsx"));
const TelemetriaMonitoramento = lazy(
  () => import("./Pages/telemetria/TelemetriaMonitoramento.jsx"),
);
const TelemetriaDispositivos = lazy(
  () => import("./Pages/telemetria/TelemetriaDispositivos.jsx"),
);
const TelemetriaHistorico = lazy(
  () => import("./Pages/telemetria/TelemetriaHistorico.jsx"),
);
const TelemetriaConducao = lazy(
  () => import("./Pages/telemetria/TelemetriaConducao.jsx"),
);
const TelemetriaRanking = lazy(
  () => import("./Pages/telemetria/TelemetriaRanking.jsx"),
);
const TelemetriaGeocercas = lazy(
  () => import("./Pages/telemetria/TelemetriaGeocercas.jsx"),
);
const TelemetriaConfig = lazy(
  () => import("./Pages/telemetria/TelemetriaConfig.jsx"),
);
const Landing = lazy(() => import("./Pages/Landing.jsx"));
const Planos = lazy(() => import("./Pages/Planos.jsx"));
const NotFound = lazy(() => import("./Pages/NotFound.jsx"));

function GuardedRoute({
  permission,
  anyPermission,
  feature,
  billing = true,
  children,
}) {
  let node = children;
  if (anyPermission) {
    node = (
      <PermissionRoute anyPermission={anyPermission}>{node}</PermissionRoute>
    );
  } else if (permission) {
    node = <PermissionRoute permission={permission}>{node}</PermissionRoute>;
  }
  if (feature) {
    node = <FeatureRoute feature={feature}>{node}</FeatureRoute>;
  }
  if (billing) {
    node = <BillingGate>{node}</BillingGate>;
  }
  return <ProtectedRoute>{node}</ProtectedRoute>;
}

function HomeOrLanding() {
  const { isAuthenticated } = useAuth();
  const authRequired = import.meta.env.VITE_AUTH_REQUIRED !== "false";
  if (!authRequired || isAuthenticated) {
    return (
      <GuardedRoute>
        <Home />
      </GuardedRoute>
    );
  }
  return <Landing />;
}

function AppRoutes() {
  const location = useLocation();
  const { isAuthenticated } = useAuth();
  const authRequired = import.meta.env.VITE_AUTH_REQUIRED !== "false";
  const isPublicHome =
    location.pathname === "/" && authRequired && !isAuthenticated;
  const hideChrome =
    isPublicHome ||
    location.pathname.startsWith("/planos") ||
    [
      "/login",
      "/register",
      "/forgot-password",
      "/reset-senha",
      "/convite",
      "/termos",
      "/privacidade",
    ].includes(location.pathname);

  const routes = (
    <Suspense
      fallback={
        <div className="flex min-h-[60vh] flex-1 items-center justify-center">
          <LoadingSpinner size="md" />
        </div>
      }
    >
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-senha" element={<ResetPassword />} />
        <Route path="/convite" element={<AcceptInvite />} />
        <Route path="/termos" element={<Termos />} />
        <Route path="/privacidade" element={<Privacidade />} />
        <Route path="/precos" element={<Navigate to="/planos" replace />} />
        <Route path="/planos" element={<Planos />} />
        <Route path="/planos/:lid" element={<Planos />} />
        <Route path="/" element={<HomeOrLanding />} />
        <Route
          path="/conta"
          element={
            <GuardedRoute billing={false}>
              <Conta />
            </GuardedRoute>
          }
        />
        <Route
          path="/assinatura"
          element={
            <GuardedRoute billing={false}>
              <Assinatura />
            </GuardedRoute>
          }
        />
        <Route
          path="/empresa"
          element={
            <GuardedRoute
              billing={false}
              permission={PERMISSIONS.SETTINGS_WRITE}
            >
              <Empresa />
            </GuardedRoute>
          }
        />
        <Route
          path="/viagens"
          element={
            <GuardedRoute permission={PERMISSIONS.VIAGENS_READ}>
              <Viagens />
            </GuardedRoute>
          }
        />
        <Route
          path="/clientes"
          element={
            <GuardedRoute permission={PERMISSIONS.CLIENTES_READ}>
              <Clientes />
            </GuardedRoute>
          }
        />
        <Route
          path="/clientes/:id"
          element={
            <GuardedRoute permission={PERMISSIONS.CLIENTES_READ}>
              <ClienteDetalhe />
            </GuardedRoute>
          }
        />
        <Route
          path="/contas-a-pagar"
          element={
            <FeatureRoute feature="contas_pagar">
              <GuardedRoute permission={PERMISSIONS.GASTOS_READ}>
                <ContasPagar />
              </GuardedRoute>
            </FeatureRoute>
          }
        />
        <Route
          path="/fretes-a-receber"
          element={
            <FeatureRoute feature="fretes_receber">
              <GuardedRoute permission={PERMISSIONS.VIAGENS_FINANCEIRO}>
                <FretesReceber />
              </GuardedRoute>
            </FeatureRoute>
          }
        />
        <Route
          path="/viagens/:id"
          element={
            <GuardedRoute permission={PERMISSIONS.VIAGENS_READ}>
              <ViagemDetail />
            </GuardedRoute>
          }
        />
        <Route
          path="/motoristas"
          element={
            <GuardedRoute permission={PERMISSIONS.MOTORISTAS_READ}>
              <Motoristas />
            </GuardedRoute>
          }
        />
        <Route
          path="/documentos"
          element={
            <GuardedRoute permission={PERMISSIONS.DOCS_READ}>
              <Documentos />
            </GuardedRoute>
          }
        />
        <Route path="/alertas" element={<Navigate to="/" replace />} />
        <Route
          path="/telemetria"
          element={
            <GuardedRoute
              feature="telemetria"
              permission={PERMISSIONS.TELEMETRY_READ}
            >
              <TelemetriaMonitoramento />
            </GuardedRoute>
          }
        />
        <Route
          path="/telemetria/mapa"
          element={<Navigate to="/telemetria" replace />}
        />
        <Route
          path="/telemetria/dispositivos"
          element={
            <GuardedRoute
              feature="telemetria"
              permission={PERMISSIONS.TELEMETRY_READ}
            >
              <TelemetriaDispositivos />
            </GuardedRoute>
          }
        />
        <Route
          path="/telemetria/historico"
          element={
            <GuardedRoute
              feature="telemetria"
              permission={PERMISSIONS.TELEMETRY_READ}
            >
              <TelemetriaHistorico />
            </GuardedRoute>
          }
        />
        <Route
          path="/telemetria/conducao"
          element={
            <GuardedRoute
              feature="telemetria"
              permission={PERMISSIONS.TELEMETRY_READ}
            >
              <TelemetriaConducao />
            </GuardedRoute>
          }
        />
        <Route
          path="/telemetria/ranking"
          element={
            <GuardedRoute
              feature="telemetria"
              permission={PERMISSIONS.TELEMETRY_READ}
            >
              <FeatureRoute feature="ranking_motoristas">
                <TelemetriaRanking />
              </FeatureRoute>
            </GuardedRoute>
          }
        />
        <Route
          path="/telemetria/geocercas"
          element={
            <GuardedRoute
              feature="telemetria"
              permission={PERMISSIONS.TELEMETRY_READ}
            >
              <TelemetriaGeocercas />
            </GuardedRoute>
          }
        />
        <Route
          path="/telemetria/alertas"
          element={<Navigate to="/telemetria" replace />}
        />
        <Route
          path="/telemetria/config"
          element={
            <GuardedRoute
              feature="telemetria"
              permission={PERMISSIONS.TELEMETRY_READ}
            >
              <TelemetriaConfig />
            </GuardedRoute>
          }
        />
        <Route
          path="/auditoria"
          element={
            <GuardedRoute permission={PERMISSIONS.AUDIT_READ}>
              <Auditoria />
            </GuardedRoute>
          }
        />
        <Route
          path="/frota"
          element={
            <GuardedRoute>
              <Frota />
            </GuardedRoute>
          }
        />
        <Route
          path="/cadastro-caminhao"
          element={
            <GuardedRoute permission={PERMISSIONS.FROTA_WRITE}>
              <CadastroCaminhao />
            </GuardedRoute>
          }
        />
        <Route
          path="/pneus"
          element={
            <GuardedRoute>
              <Pneus />
            </GuardedRoute>
          }
        />
        <Route
          path="/pneus/estoque"
          element={
            <GuardedRoute>
              <PneusEstoque />
            </GuardedRoute>
          }
        />
        <Route
          path="/pneus/atribuir"
          element={
            <GuardedRoute permission={PERMISSIONS.PNEUS_WRITE}>
              <PneuAtribuir />
            </GuardedRoute>
          }
        />
        <Route
          path="/caminhao/:placa"
          element={
            <GuardedRoute>
              <CaminhaoDetail />
            </GuardedRoute>
          }
        />
        <Route
          path="/caminhao/editar/:placa"
          element={
            <GuardedRoute permission={PERMISSIONS.FROTA_WRITE}>
              <EditCaminhao />
            </GuardedRoute>
          }
        />
        <Route
          path="/pneu/editar/:id"
          element={
            <GuardedRoute permission={PERMISSIONS.PNEUS_WRITE}>
              <EditPneu />
            </GuardedRoute>
          }
        />
        <Route
          path="/manutencao-gastos"
          element={
            <GuardedRoute permission={PERMISSIONS.GASTOS_READ}>
              <ManutencaoGastos />
            </GuardedRoute>
          }
        />
        <Route
          path="/relatorios"
          element={
            <GuardedRoute permission={PERMISSIONS.REPORTS_READ}>
              <Relatorios />
            </GuardedRoute>
          }
        />
        <Route
          path="/ordem-coleta"
          element={
            <GuardedRoute
              feature="ordem_coleta"
              permission={PERMISSIONS.ORDEM_SEND}
            >
              <OrdensColeta />
            </GuardedRoute>
          }
        />
        <Route
          path="/notas-estoque"
          element={
            <GuardedRoute
              feature="notas_estoque"
              permission={PERMISSIONS.NOTAS_READ}
            >
              <NotasEstoque />
            </GuardedRoute>
          }
        />
        <Route
          path="/fiscal/empresas"
          element={
            <GuardedRoute
              feature="transporte_fiscal"
              anyPermission={[
                PERMISSIONS.CTE_WRITE,
                PERMISSIONS.MDFE_WRITE,
                PERMISSIONS.CIOT_WRITE,
              ]}
            >
              <FiscalEmpresas />
            </GuardedRoute>
          }
        />
        <Route
          path="/fiscal/seguro"
          element={
            <GuardedRoute
              feature="transporte_fiscal"
              anyPermission={[
                PERMISSIONS.CTE_WRITE,
                PERMISSIONS.MDFE_WRITE,
                PERMISSIONS.CIOT_WRITE,
              ]}
            >
              <FiscalSeguro />
            </GuardedRoute>
          }
        />
        <Route
          path="/fiscal/cte"
          element={
            <GuardedRoute
              feature="transporte_fiscal"
              permission={PERMISSIONS.CTE_READ}
            >
              <FiscalCte />
            </GuardedRoute>
          }
        />
        <Route
          path="/fiscal/mdfe"
          element={
            <GuardedRoute
              feature="transporte_fiscal"
              permission={PERMISSIONS.MDFE_READ}
            >
              <FiscalMdfe />
            </GuardedRoute>
          }
        />
        <Route
          path="/fiscal/contratos-frete"
          element={
            <GuardedRoute
              feature="transporte_fiscal"
              permission={PERMISSIONS.CIOT_READ}
            >
              <FiscalCiot />
            </GuardedRoute>
          }
        />
        {/* Legado: /fiscal/ciot era a tela da operação. O fluxo oficial é /fiscal/contratos-frete. */}
        <Route
          path="/fiscal/ciot"
          element={<Navigate to="/fiscal/contratos-frete" replace />}
        />
        <Route
          path="/usuarios"
          element={
            <GuardedRoute permission={PERMISSIONS.USERS_MANAGE}>
              <Usuarios />
            </GuardedRoute>
          }
        />
        <Route
          path="*"
          element={
            <ProtectedRoute>
              <NotFound />
            </ProtectedRoute>
          }
        />
      </Routes>
    </Suspense>
  );

  if (hideChrome) return routes;
  return <Navbar>{routes}</Navbar>;
}

function App() {
  return (
    <ErrorBoundary>
      <Router>
        <AppUpdateBanner />
        <AppRoutes />
      </Router>
    </ErrorBoundary>
  );
}

export default App;
