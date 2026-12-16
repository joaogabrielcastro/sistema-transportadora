import React, { useMemo, useState, lazy, Suspense } from "react";
import { useParams, Link, useNavigate, useSearchParams } from "react-router-dom";
import { SituacaoCaminhaoCard } from "../components/paradas/Paradas.jsx";
import { useCaminhaoDetailQuery, usePneuAtribuirQueries } from "../hooks";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../lib/queryKeys.js";
import { formatCaminhaoRegistros } from "../utils/formatRegistro.js";
import { Card, Button, Alert, PageHeader, StatCard, StatusBadge, Tabs } from "../components/ui";
import PageLayout from "../components/layout/PageLayout.jsx";
import Breadcrumbs from "../components/layout/Breadcrumbs.jsx";
import Icon from "../components/ui/Icon.jsx";
import { useTelemetryCurrentQuery } from "../hooks/queries/useTelemetryQueries.js";
import { VEHICLE_STATUS, litersPerKmFromKmPerL, relativeTime, vehicleStatus } from "../utils/telemetryDisplay.js";
import { CardSkeleton } from "../components/Skeleton.jsx";
import CaminhaoDocumentos from "../components/CaminhaoDocumentos";
import VinculosComposicao from "../components/VinculosComposicao.jsx";
import RegistroDetailModal from "../components/RegistroDetailModal.jsx";
import NovoPneuModal from "../components/NovoPneuModal.jsx";
import { API_CONFIG } from "../utils/constants.js";
import { useAuth } from "../context/AuthContext.jsx";
import { PERMISSIONS, userHasPermission } from "../utils/permissions.js";

const CaminhaoAnalysisCharts = lazy(
  () => import("../components/caminhao/CaminhaoAnalysisCharts.jsx"),
);

const DETAIL_TABS = [
  { id: "resumo", label: "Resumo" },
  { id: "analise", label: "Análise" },
  { id: "registros", label: "Registros" },
  { id: "documentos", label: "Documentos" },
];

const DETAIL_TAB_IDS = new Set(DETAIL_TABS.map((tab) => tab.id));

const CaminhaoDetail = () => {
  const { placa } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const [registroModal, setRegistroModal] = useState(null);
  const [novoPneuOpen, setNovoPneuOpen] = useState(false);
  const [activeTab, setActiveTab] = useState(() => {
    const requestedTab = searchParams.get("aba");
    return DETAIL_TAB_IDS.has(requestedTab) ? requestedTab : "resumo";
  });
  const { user } = useAuth();
  const canWriteFrota = userHasPermission(user, PERMISSIONS.FROTA_WRITE);
  const canWriteGastos = userHasPermission(user, PERMISSIONS.GASTOS_WRITE);
  const canSeeTelemetry =
    user?.features?.telemetria === true && userHasPermission(user, PERMISSIONS.TELEMETRY_READ);

  const handleTabChange = (tabId) => {
    setActiveTab(tabId);
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      tabId === "resumo" ? next.delete("aba") : next.set("aba", tabId);
      return next;
    }, { replace: true });
  };

  const { data, isLoading: loading, error } = useCaminhaoDetailQuery(placa, {
    gastos: userHasPermission(user, PERMISSIONS.GASTOS_READ),
  });
  const {
    caminhoes,
    pneus: stockPneus,
    posicoes,
    statusOptions,
  } = usePneuAtribuirQueries({ enabled: novoPneuOpen });

  const caminhao = data?.caminhao ?? null;
  const telemetryQuery = useTelemetryCurrentQuery(
    { caminhao_id: caminhao?.id },
    { enabled: canSeeTelemetry && Boolean(caminhao?.id), refetchInterval: 30_000 },
  );
  const tel = (telemetryQuery.data || [])[0] || null;
  const telStatus = tel
    ? vehicleStatus({
        connection: tel.connection_status,
        speedKmh: tel.velocidade_kmh != null ? Number(tel.velocidade_kmh) : null,
        ignition: tel.ignicao,
      })
    : null;
  const gastos = useMemo(() => data?.gastos ?? [], [data?.gastos]);
  const checklists = useMemo(() => data?.checklists ?? [], [data?.checklists]);
  const pneus = useMemo(() => data?.pneus ?? [], [data?.pneus]);
  const consumoKmPorLitro = data?.consumoKmPorLitro ?? null;
  // Exibido como litros por km (L/km), padrão do ATrack para consumo.
  const consumo = litersPerKmFromKmPerL(consumoKmPorLitro);
  const listTruncation = data?.listTruncation ?? {
    gastos: false,
    checklists: false,
    gastosTotal: 0,
    checklistsTotal: 0,
  };

  const loadError = error?.message || null;

  const todosRegistros = useMemo(
    () =>
      formatCaminhaoRegistros(gastos, checklists).map((r) => ({
        ...r,
        valor: parseFloat(r.valor || 0),
      })),
    [gastos, checklists],
  );

  const estatisticas = useMemo(() => {
    const totalGastos = gastos.reduce(
      (sum, g) => sum + parseFloat(g.valor || 0),
      0
    );
    const totalManutencoesValor = checklists.reduce(
      (sum, c) => sum + parseFloat(c.valor || 0),
      0
    );
    const totalGeral = totalGastos + totalManutencoesValor;

    const gastosUltimoMes = todosRegistros
      .filter((r) => {
        const date = new Date(r.data);
        const umMesAtras = new Date();
        umMesAtras.setMonth(umMesAtras.getMonth() - 1);
        return date > umMesAtras && r.valor > 0;
      })
      .reduce((sum, r) => sum + r.valor, 0);

    return {
      totalGeral,
      totalGastos,
      totalManutencoesValor,
      gastosUltimoMes,
      totalManutencoes: checklists.length,
      totalPneus: pneus.length,
    };
  }, [gastos, checklists, pneus, todosRegistros]);

  if (loading) {
    return (
      <PageLayout wide={false} className="space-y-6">
        <CardSkeleton />
        <CardSkeleton />
      </PageLayout>
    );
  }

  if (loadError || !caminhao) {
    return (
      <PageLayout narrow className="space-y-4">
        <Alert
          type="error"
          title="Caminhão não encontrado"
          message={
            loadError ||
            `Não encontramos um caminhão com a placa "${placa}".`
          }
        />
        <div className="flex gap-3">
          <Button variant="secondary" onClick={() => navigate(-1)}>
            Voltar
          </Button>
          <Button onClick={() => navigate("/")}>Ir para início</Button>
        </div>
      </PageLayout>
    );
  }

  return (
    <PageLayout className="space-y-6">
      <Breadcrumbs
        items={[
          { label: "Veículos", to: "/frota" },
          { label: caminhao.placa },
        ]}
      />

      <div className="card overflow-hidden">
        <div className="flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <span className="plate plate-lg hidden sm:inline-flex" aria-hidden>
              {caminhao.placa}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-text-primary sm:text-2xl">
                  {`${
                    caminhao.tipo_veiculo === "carreta"
                      ? "Carreta"
                      : caminhao.tipo_veiculo === "cavalo"
                        ? "Cavalo"
                        : "Veículo"
                  } ${caminhao.placa}`}
                </h1>
                <StatusBadge
                  status={
                    caminhao.tipo_veiculo === "carreta"
                      ? "Carreta"
                      : caminhao.tipo_veiculo === "cavalo"
                        ? "Cavalo"
                        : caminhao.status || "Truck"
                  }
                  type="vehicle"
                />
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-text-secondary">
                <span>{[caminhao.marca, caminhao.modelo].filter(Boolean).join(" ") || "Modelo não informado"}{caminhao.ano ? ` · ${caminhao.ano}` : ""}</span>
                <span className="inline-flex items-center gap-1">
                  <Icon name="user" className="h-3.5 w-3.5" />
                  {caminhao.motorista || "Sem motorista"}
                </span>
                {caminhao.km_atual ? (
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Icon name="gauge" className="h-3.5 w-3.5" />
                    {Number(caminhao.km_atual).toLocaleString("pt-BR")} km
                  </span>
                ) : null}
              </p>
              {tel && telStatus ? (
                <Link
                  to={`/telemetria?caminhao=${caminhao.id}`}
                  className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset hover:opacity-90 ${VEHICLE_STATUS[telStatus].chip}`}
                >
                  <span className={`h-2 w-2 rounded-full ${VEHICLE_STATUS[telStatus].dot}`} aria-hidden />
                  {VEHICLE_STATUS[telStatus].label}
                  {telStatus === "moving" && tel.velocidade_kmh != null ? ` · ${Math.round(Number(tel.velocidade_kmh))} km/h` : ""}
                  <span className="font-normal opacity-80">· {relativeTime(tel.registrado_em)}</span>
                  <span className="ml-1 underline-offset-2">Ver no mapa →</span>
                </Link>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canWriteGastos && caminhao.id ? (
              <Button
                variant="outline"
                onClick={() => navigate(`/manutencao-gastos?novo=gasto&caminhao=${caminhao.id}`)}
                icon={<Icon name="fuel" className="h-4 w-4" />}
              >
                Lançar gasto
              </Button>
            ) : null}
            {canWriteGastos && caminhao.id ? (
              <Button
                variant="outline"
                onClick={() => navigate(`/manutencao-gastos?novo=manutencao&caminhao=${caminhao.id}`)}
                icon={<Icon name="wrench" className="h-4 w-4" />}
              >
                Manutenção
              </Button>
            ) : null}
            {canWriteFrota && (
              <Button
                onClick={() => navigate(`/caminhao/editar/${caminhao.placa}`)}
                icon={<Icon name="pencil" className="h-4 w-4" />}
              >
                Editar veículo
              </Button>
            )}
          </div>
        </div>
      </div>

      <Tabs tabs={DETAIL_TABS} activeTab={activeTab} onChange={handleTabChange} />

        {(listTruncation.gastos || listTruncation.checklists) && (
          <Alert
            type="warning"
            className="mb-6"
            message={`Exibindo os ${API_CONFIG.LIST_MAX} registros mais recentes. Total: ${
              listTruncation.gastos
                ? `${listTruncation.gastosTotal} gasto(s)`
                : ""
            }${
              listTruncation.gastos && listTruncation.checklists ? " e " : ""
            }${
              listTruncation.checklists
                ? `${listTruncation.checklistsTotal} manutenção(ões)`
                : ""
            }.`}
          />
        )}

        {activeTab === "resumo" && (
        <div className="space-y-6">
        {caminhao.tipo_veiculo !== "carreta" ? <SituacaoCaminhaoCard caminhao={caminhao} canWrite={canWriteFrota} /> : null}
        <section aria-labelledby="indicadores-veiculo" className="space-y-3">
        <h2 id="indicadores-veiculo" className="section-label">Indicadores do veículo</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            layout="compact"
            icon={
              <svg
                className="w-6 h-6"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
            }
            value={estatisticas.totalGeral.toLocaleString("pt-BR", {
              style: "currency",
              currency: "BRL",
            })}
            title="Total em Gastos"
            color="blue"
          />
          <StatCard
            layout="compact"
            icon={
              <svg
                className="w-6 h-6"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
                />
              </svg>
            }
            value={estatisticas.gastosUltimoMes.toLocaleString("pt-BR", {
              style: "currency",
              currency: "BRL",
            })}
            title="Gastos (30 dias)"
            color="green"
          />
          <StatCard
            layout="compact"
            icon={
              <svg
                className="w-6 h-6"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                />
              </svg>
            }
            value={estatisticas.totalManutencoes}
            title="Manutenções"
            color="purple"
          />
          <StatCard
            layout="compact"
            icon={
              <svg
                className="w-6 h-6"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
            }
            value={estatisticas.totalPneus}
            title="Pneus"
            color="orange"
          />
        </div>

        </section>

        {/* Info Cards */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          <Card
            title="Ficha técnica"
            subtitle="Placa, tipo e motorista ficam no cabeçalho; carretas, na composição abaixo."
            className="lg:col-span-2 h-full"
          >
            <dl className="grid grid-cols-1 gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
              {[
                { label: "Marca", value: caminhao.marca || "—" },
                { label: "Modelo", value: caminhao.modelo || "—" },
                { label: "Ano", value: caminhao.ano || "—" },
                {
                  label: "KM Atual",
                  value: `${Number(caminhao.km_atual || 0).toLocaleString("pt-BR")} km`,
                },
                { label: "Qtd. Pneus", value: caminhao.qtd_pneus },
                {
                  label: "Config. eixos",
                  value: caminhao.config_eixos || "—",
                },
                { label: "Chassi", value: caminhao.chassi || "—" },
                { label: "Empresa", value: caminhao.empresa || "—" },
                ...(caminhao.tipo_veiculo === "carreta" || !caminhao.numero_cavalo
                  ? []
                  : [
                      {
                        label: "Nº Cavalo",
                        value: caminhao.numero_cavalo,
                      },
                    ]),
                ...(caminhao.tipo_veiculo === "carreta" || caminhao.composicao?.vinculos?.length
                  ? []
                  : caminhao.placa_carreta_1 || caminhao.placa_carreta_2
                      ? [
                          {
                            label: "Carreta 1 (legado)",
                            value: caminhao.placa_carreta_1 || "N/A",
                          },
                          {
                            label: "Carreta 2 (legado)",
                            value: caminhao.placa_carreta_2 || "N/A",
                          },
                        ]
                      : []),
              ].map((item, idx) => (
                <div
                  key={idx}
                  className="border-b border-border py-3 last:border-b-0 sm:last:border-b"
                >
                  <dt className="text-xs font-medium uppercase tracking-wide text-text-secondary">{item.label}</dt>
                  <dd className="mt-1 break-words font-semibold text-text-primary">
                    {item.value}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>

          <Card title="Eficiência" className="h-full">
            <div className="flex flex-col items-center justify-center h-full py-4">
              {consumo.value != null ? (
                <>
                  <div className="mb-2 text-4xl font-bold tabular-nums text-emerald-600">
                    {consumo.value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <p className="text-lg font-medium text-gray-600">litros por km</p>
                  {!consumo.plausible ? (
                    <p className="mt-2 max-w-[16rem] text-center text-xs font-medium text-amber-700">
                      Valor fora da faixa típica de caminhões (0,12 a 1,25 L/km). Confira litros e KM dos abastecimentos.
                    </p>
                  ) : null}
                  <p className="text-sm text-gray-400 mt-4 text-center">
                    Média baseada nos últimos abastecimentos
                  </p>
                </>
              ) : (
                <div className="text-center text-gray-500">
                  <svg
                    className="w-16 h-16 mx-auto mb-4 text-gray-300"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.5}
                      d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                  </svg>
                  <p>Dados insuficientes para cálculo</p>
                </div>
              )}
            </div>
          </Card>
        </div>

        <VinculosComposicao
          caminhao={caminhao}
          onChanged={() => {
            queryClient.invalidateQueries({
              queryKey: queryKeys.caminhoes.byPlaca(placa),
            });
            queryClient.invalidateQueries({
              queryKey: queryKeys.caminhoes.detail(placa),
            });
          }}
        />
        </div>
        )}

        {activeTab === "analise" && (
        <Suspense fallback={<CardSkeleton lines={4} />}>
          <CaminhaoAnalysisCharts
            gastos={gastos}
            checklists={checklists}
            registros={todosRegistros}
          />
        </Suspense>
        )}

        {activeTab === "registros" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <Card
            title="Últimos Gastos"
            action={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate("/manutencao-gastos")}
              >
                Ver Todos
              </Button>
            }
          >
            <div className="space-y-4">
              {gastos.slice(0, 5).map((gasto) => (
                <button
                  key={gasto.id}
                  type="button"
                  onClick={() => setRegistroModal({ ...gasto, tipo: "gasto" })}
                  className="w-full flex justify-between items-center p-3 hover:bg-gray-50 rounded-lg transition-colors border border-transparent hover:border-gray-100 text-left cursor-pointer"
                >
                  <div>
                    <p className="font-medium text-gray-900">
                      {gasto.tipos_gastos?.nome_tipo}
                    </p>
                    <p className="text-xs text-gray-500">
                      {new Date(gasto.data_gasto).toLocaleDateString("pt-BR")}
                    </p>
                  </div>
                  <span className="font-semibold text-gray-900">
                    R${" "}
                    {parseFloat(gasto.valor || 0).toLocaleString("pt-BR", {
                      minimumFractionDigits: 2,
                    })}
                  </span>
                </button>
              ))}
              {gastos.length === 0 && (
                <p className="text-center text-gray-500 py-4">
                  Nenhum registro
                </p>
              )}
            </div>
          </Card>

          <Card
            title="Manutenções"
            action={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate("/manutencao-gastos")}
              >
                Ver Todos
              </Button>
            }
          >
            <div className="space-y-4">
              {checklists.slice(0, 5).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() =>
                    setRegistroModal({ ...item, tipo: "manutencao" })
                  }
                  className="w-full p-3 hover:bg-gray-50 rounded-lg transition-colors border border-transparent hover:border-gray-100 text-left cursor-pointer"
                >
                  <div className="flex justify-between mb-1">
                    <p className="font-medium text-gray-900">
                      {item.itens_checklist?.nome_item}
                    </p>
                    <span className="text-sm font-semibold text-gray-900">
                      R${" "}
                      {parseFloat(item.valor || 0).toLocaleString("pt-BR", {
                        minimumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500">
                    {new Date(item.data_manutencao).toLocaleDateString("pt-BR")}
                  </p>
                </button>
              ))}
              {checklists.length === 0 && (
                <p className="text-center text-gray-500 py-4">
                  Nenhum registro
                </p>
              )}
            </div>
          </Card>

          <Card
            title="Pneus"
            action={
              <div className="flex gap-2 flex-wrap justify-end">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setNovoPneuOpen(true)}
                >
                  + Novo pneu
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    navigate("/pneus/atribuir", {
                      state: { caminhaoId: caminhao.id },
                    })
                  }
                  title="Instalar pneus"
                >
                  + Instalar
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => navigate("/pneus")}
                >
                  Ver Todos
                </Button>
              </div>
            }
          >
            <div className="space-y-4">
              {pneus.slice(0, 5).map((pneu) => (
                <button
                  key={pneu.id}
                  type="button"
                  onClick={() => setRegistroModal({ ...pneu, tipo: "pneu" })}
                  className="w-full flex items-center justify-between p-3 hover:bg-gray-50 rounded-lg transition-colors border border-transparent hover:border-gray-100 text-left cursor-pointer"
                >
                  <div>
                    <p className="font-medium text-gray-900">
                      {pneu.posicoes_pneus?.nome_posicao}
                    </p>
                    <p className="text-xs text-gray-500">
                      {pneu.marca} {pneu.modelo}
                    </p>
                  </div>
                  <span
                    className={`px-2 py-1 rounded-full text-xs font-medium ${
                      pneu.status_pneus?.nome_status === "em uso"
                        ? "bg-green-100 text-green-700"
                        : "bg-yellow-100 text-yellow-700"
                    }`}
                  >
                    {pneu.status_pneus?.nome_status}
                  </span>
                </button>
              ))}
              {pneus.length === 0 && (
                <p className="text-center text-gray-500 py-4">
                  Nenhum registro
                </p>
              )}
            </div>
          </Card>
        </div>
        )}

        {activeTab === "documentos" && (
          <Card title="Documentos do veículo (PDF)">
            <CaminhaoDocumentos placa={caminhao.placa} />
          </Card>
        )}

      <RegistroDetailModal
        registro={registroModal}
        onClose={() => setRegistroModal(null)}
      />

      <NovoPneuModal
        isOpen={novoPneuOpen}
        onClose={() => setNovoPneuOpen(false)}
        defaultCaminhaoId={caminhao?.id}
        caminhoes={caminhoes}
        posicoes={posicoes}
        statusOptions={statusOptions}
        stockPneus={stockPneus}
        onSuccess={() => {
          queryClient.invalidateQueries({
            queryKey: queryKeys.caminhoes.detail(placa),
          });
          queryClient.invalidateQueries({ queryKey: ["pneus"] });
        }}
      />
    </PageLayout>
  );
};

export default CaminhaoDetail;
