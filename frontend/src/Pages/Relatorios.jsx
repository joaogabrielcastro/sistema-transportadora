import React, { lazy, Suspense, useState, useMemo, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import {
  useCaminhoesListQuery,
  useCostPerKmReportQuery,
} from "../hooks";
import { API_CONFIG } from "../utils/constants.js";
import {
  Card,
  Button,
  Alert,
  FormField,
  SearchableSelect,
  LoadingSpinner,
  PageHeader,
  DataTable,
  DataTableHead,
  DataTableBody,
  DataTableRow,
  DataTableTh,
  DataTableTd,
  FilterChips,
  StatCard,
} from "../components/ui";
import PageLayout from "../components/layout/PageLayout.jsx";
import PacoteContador from "../components/reports/PacoteContador.jsx";
import { exportToPDF, exportToExcel } from "../utils/exportUtils";
import { formatCurrency, formatNumber, formatDate } from "../utils/formatters";
import { formatCaminhaoOptions } from "../utils/caminhaoOptions.js";
import { useToast } from "../components/ui/useToast.js";
import { apiFetch } from "../lib/apiClient.js";
import { hojeBrasilia } from "../utils/vencimentos.js";

const tipoLabels = {
  gasto: "Gasto",
  manutencao: "Manutenção",
};

const CostPerKmBarChart = lazy(
  () => import("../components/relatorios/CostPerKmBarChart.jsx"),
);
const CostPerKmTrendChart = lazy(
  () => import("../components/relatorios/CostPerKmTrendChart.jsx"),
);

const Relatorios = () => {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const defaultStart = new Date(new Date().setMonth(new Date().getMonth() - 1))
    .toISOString()
    .split("T")[0];
  const defaultEnd = hojeBrasilia();
  const initialTruck = searchParams.get("caminhao") || "";
  const initialStart = searchParams.get("inicio") || defaultStart;
  const initialEnd = searchParams.get("fim") || defaultEnd;
  const [selectedCaminhao, setSelectedCaminhao] = useState(initialTruck);
  const [dateRange, setDateRange] = useState({
    start: initialStart,
    end: initialEnd,
  });
  // O relatório já abre com o período padrão (último mês) — sem clique extra.
  const [submittedParams, setSubmittedParams] = useState(() => ({
    startDate: initialStart,
    endDate: initialEnd,
    caminhaoId: initialTruck ? Number(initialTruck) : undefined,
  }));
  const [exporting, setExporting] = useState(null);

  const {
    data: caminhoesPage,
    isLoading: loadingCaminhoes,
    error: erroCaminhoes,
  } = useCaminhoesListQuery({
    page: 1,
    limit: API_CONFIG.LIST_MAX,
  });

  const caminhoes = useMemo(
    () => caminhoesPage?.data ?? [],
    [caminhoesPage?.data],
  );

  const caminhaoOptions = useMemo(
    () => formatCaminhaoOptions(caminhoes),
    [caminhoes],
  );

  const {
    data: report,
    isFetching: loading,
  } = useCostPerKmReportQuery(submittedParams ?? {}, Boolean(submittedParams));

  const [trendMonths, setTrendMonths] = useState([]);

  useEffect(() => {
    if (!submittedParams) {
      setTrendMonths([]);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      try {
        const qs = new URLSearchParams();
        if (submittedParams.startDate) qs.set("startDate", submittedParams.startDate);
        if (submittedParams.endDate) qs.set("endDate", submittedParams.endDate);
        if (submittedParams.caminhaoId)
          qs.set("caminhaoId", String(submittedParams.caminhaoId));
        const res = await apiFetch({
          url: `/reports/cost-per-km-trend?${qs.toString()}`,
        });
        if (!cancelled) setTrendMonths(res.data?.months || []);
      } catch {
        if (!cancelled) setTrendMonths([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [submittedParams]);

  const reportData = report?.items ?? [];
  const reportEntries = report?.entries ?? [];
  const hasReport = reportData.length > 0 || reportEntries.length > 0;
  const stats = report?.stats ?? {
    grandTotal: 0,
    totalKm: 0,
    avgCostPerKm: 0,
    truckCount: 0,
    entryCount: 0,
  };

  const generateReport = (range = dateRange) => {
    const params = {
      startDate: range.start,
      endDate: range.end,
      caminhaoId: selectedCaminhao
        ? parseInt(selectedCaminhao, 10)
        : undefined,
    };
    setSubmittedParams(params);
    const next = new URLSearchParams();
    if (params.startDate) next.set("inicio", params.startDate);
    if (params.endDate) next.set("fim", params.endDate);
    if (params.caminhaoId) next.set("caminhao", String(params.caminhaoId));
    setSearchParams(next, { replace: true });
  };

  const applyPreset = (months) => {
    const end = new Date();
    const start = new Date();
    if (months === "ano") {
      start.setMonth(0, 1);
    } else {
      start.setMonth(start.getMonth() - months);
    }
    const range = {
      start: start.toISOString().split("T")[0],
      end: end.toISOString().split("T")[0],
    };
    setDateRange(range);
    generateReport(range);
  };

  const activeFilterChips = useMemo(() => {
    if (!submittedParams) return [];

    const chips = [
      {
        key: "start",
        label: "De",
        value: formatDate(submittedParams.startDate),
        removable: false,
      },
      {
        key: "end",
        label: "Até",
        value: formatDate(submittedParams.endDate),
        removable: false,
      },
    ];

    if (submittedParams.caminhaoId) {
      const caminhao = caminhoes.find((c) => c.id === submittedParams.caminhaoId);
      chips.push({
        key: "caminhao",
        label: "Caminhão",
        value: caminhao
          ? `${caminhao.placa}${caminhao.modelo ? ` — ${caminhao.modelo}` : ""}`
          : String(submittedParams.caminhaoId),
      });
    } else {
      chips.push({
        key: "caminhao",
        label: "Caminhão",
        value: "Todos",
        removable: false,
      });
    }

    return chips;
  }, [submittedParams, caminhoes]);

  const handleRemoveFilter = (key) => {
    if (key === "caminhao") {
      setSelectedCaminhao("");
      if (submittedParams) {
        const nextParams = {
          ...submittedParams,
          caminhaoId: undefined,
        };
        setSubmittedParams(nextParams);
        const next = new URLSearchParams(searchParams);
        next.delete("caminhao");
        setSearchParams(next, { replace: true });
      }
    }
  };

  const handleExportPDF = async () => {
    const summaryColumns = [
      "Placa",
      "Total Gasto",
      "KM Rodado (Estimado)",
      "Custo Médio / KM",
    ];
    const summaryRows = reportData.map((r) => [
      r.placa,
      formatCurrency(r.totalCost),
      r.kmDriven === "N/I" ? "Dados Insuf." : `${r.kmDriven} km`,
      r.kmDriven === "N/I" ? "-" : formatCurrency(r.costPerKm),
    ]);
    const detailColumns = [
      "Data",
      "Placa",
      "Tipo",
      "Descrição",
      "Valor",
      "KM",
    ];
    const detailRows = reportEntries.map((entry) => [
      formatDate(entry.data),
      entry.placa,
      tipoLabels[entry.tipo] || entry.tipo,
      entry.descricao,
      formatCurrency(entry.valor),
      entry.km ?? "—",
    ]);

    const sections = [
      {
        title: "Relatório de Custo Operacional — Resumo",
        columns: summaryColumns,
        rows: summaryRows,
      },
    ];
    if (detailRows.length > 0) {
      sections.push({
        title: "Relatório de Custo Operacional — Detalhamento",
        columns: detailColumns,
        rows: detailRows,
      });
    }

    setExporting("pdf");
    try {
      await exportToPDF(
        "Relatório de Custo Operacional",
        summaryColumns,
        summaryRows,
        "relatorio_custos.pdf",
        { sections },
      );
      toast.success("PDF exportado com sucesso.");
    } catch (err) {
      console.error("Erro ao exportar PDF:", err);
      toast.error(err.message || "Não foi possível exportar o PDF.");
    } finally {
      setExporting(null);
    }
  };

  const handleExportExcel = async () => {
    const summary = reportData.map((r) => ({
      Placa: r.placa,
      "Total Gasto": r.totalCost,
      "KM Rodado (Estimado)": r.kmDriven,
      "Custo / KM": r.costPerKm,
    }));
    const detail = reportEntries.map((entry) => ({
      Data: formatDate(entry.data),
      Placa: entry.placa,
      Tipo: tipoLabels[entry.tipo] || entry.tipo,
      Descrição: entry.descricao,
      Valor: entry.valor,
      KM: entry.km ?? "",
    }));
    const data =
      detail.length > 0
        ? [
            ...summary.map((row) => ({ Aba: "Resumo", ...row })),
            ...detail.map((row) => ({ Aba: "Detalhamento", ...row })),
          ]
        : summary;

    setExporting("excel");
    try {
      await exportToExcel(data, "relatorio_custos.xlsx");
      toast.success("Excel exportado com sucesso.");
    } catch (err) {
      console.error("Erro ao exportar Excel:", err);
      toast.error(err.message || "Não foi possível exportar o Excel.");
    } finally {
      setExporting(null);
    }
  };

  return (
    <PageLayout className="space-y-6">
      <PageHeader
        eyebrow="Operação"
        title="Relatórios gerenciais"
        subtitle="Custo total e custo por quilômetro da frota no período, com exportação em PDF e Excel."
      />

        <PacoteContador />

        <Card>
          <div className="mb-4 flex flex-wrap items-center gap-1.5" role="group" aria-label="Períodos rápidos">
            <span className="mr-1 text-[13px] font-medium text-text-secondary">Período rápido:</span>
            {[
              { id: 1, label: "Último mês" },
              { id: 3, label: "3 meses" },
              { id: 6, label: "6 meses" },
              { id: 12, label: "12 meses" },
              { id: "ano", label: "Este ano" },
            ].map((p) => (
              <button key={p.id} type="button" className="chip" onClick={() => applyPreset(p.id)}>
                {p.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 items-end gap-x-4 md:grid-cols-4">
            <FormField
              label="Data Inicial"
              type="date"
              value={dateRange.start}
              onChange={(e) =>
                setDateRange({ ...dateRange, start: e.target.value })
              }
            />
            <FormField
              label="Data Final"
              type="date"
              value={dateRange.end}
              onChange={(e) =>
                setDateRange({ ...dateRange, end: e.target.value })
              }
            />
            <SearchableSelect
              label="Caminhão (opcional)"
              name="caminhao"
              value={selectedCaminhao}
              onChange={setSelectedCaminhao}
              disabled={loadingCaminhoes}
              options={caminhaoOptions}
              placeholder="Digite placa, modelo ou tipo..."
              allowEmpty
              emptyLabel="Todos os caminhões"
            />
            <Button onClick={() => generateReport()} loading={loading} className="mb-4">
              Gerar relatório
            </Button>
          </div>
        </Card>

        {!submittedParams && (
          <Alert
            type="info"
            title="Escolha o período e gere o relatório"
            message="O custo por quilômetro usa os gastos e a quilometragem já lançados. Sem lançamentos no período, o resultado fica vazio — cadastre veículos e despesas primeiro."
          />
        )}

        {submittedParams && (
          <FilterChips
            items={activeFilterChips}
            onRemove={handleRemoveFilter}
          />
        )}

        {hasReport && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <StatCard title="Custo total" value={formatCurrency(stats.grandTotal)} />
              <StatCard title="KM total (estimado)" value={`${formatNumber(stats.totalKm)} km`} color="green" />
              <StatCard title="Custo médio / KM" value={formatCurrency(stats.avgCostPerKm)} color="purple" />
            </div>

            <div className="flex gap-4 justify-end">
              <Button
                variant="outline"
                onClick={handleExportPDF}
                loading={exporting === "pdf"}
                disabled={Boolean(exporting)}
              >
                Exportar PDF
              </Button>
              <Button
                variant="outline"
                onClick={handleExportExcel}
                loading={exporting === "excel"}
                disabled={Boolean(exporting)}
              >
                Exportar Excel
              </Button>
            </div>

            <Card noPadding>
              <div className="px-5 py-4 border-b border-border">
                <h3 className="text-lg font-semibold text-text-primary">
                  Tendência mensal (custo e R$/km)
                </h3>
              </div>
              <div className="p-5">
                <Suspense
                  fallback={
                    <div className="h-64 flex items-center justify-center">
                      <LoadingSpinner text="Carregando tendência..." />
                    </div>
                  }
                >
                  <CostPerKmTrendChart months={trendMonths} />
                </Suspense>
              </div>
            </Card>

            <Card noPadding>
              <div className="px-5 py-4 border-b border-border">
                <h3 className="text-lg font-semibold text-text-primary">
                  Custo por Caminhão
                </h3>
              </div>
              <div className="p-5">
                <Suspense
                  fallback={
                    <div className="h-64 mb-6 flex items-center justify-center">
                      <LoadingSpinner text="Carregando gráfico..." />
                    </div>
                  }
                >
                  <CostPerKmBarChart reportData={reportData} />
                </Suspense>
              </div>

              <div className="md:hidden divide-y divide-border">
                {reportData.map((row) => (
                  <div key={row.placa} className="px-4 py-3 space-y-1">
                    <p className="font-semibold text-text-primary">{row.placa}</p>
                    <div className="flex justify-between text-sm">
                      <span className="text-text-secondary">Total gasto</span>
                      <span className="font-medium tabular-nums">
                        {formatCurrency(row.totalCost)}
                      </span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-text-secondary">KM rodado</span>
                      <span>
                        {row.kmDriven === "N/I"
                          ? "Dados insuficientes"
                          : `${formatNumber(row.kmDriven)} km`}
                      </span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-text-secondary">Custo / KM</span>
                      <span className="font-medium tabular-nums">
                        {row.kmDriven === "N/I"
                          ? "—"
                          : formatCurrency(row.costPerKm)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <DataTable className="hidden md:block">
                <DataTableHead>
                  <tr>
                    <DataTableTh width="20%">Placa</DataTableTh>
                    <DataTableTh width="25%" align="right">
                      Total Gasto
                    </DataTableTh>
                    <DataTableTh width="30%" align="right">
                      KM Rodado (Est.)
                    </DataTableTh>
                    <DataTableTh width="25%" align="right">
                      Custo / KM
                    </DataTableTh>
                  </tr>
                </DataTableHead>
                <DataTableBody>
                  {reportData.map((row) => (
                    <DataTableRow key={row.placa}>
                      <DataTableTd className="font-semibold whitespace-nowrap">
                        {row.placa}
                      </DataTableTd>
                      <DataTableTd align="right" className="whitespace-nowrap tabular-nums">
                        {formatCurrency(row.totalCost)}
                      </DataTableTd>
                      <DataTableTd align="right" className="whitespace-nowrap">
                        {row.kmDriven === "N/I"
                          ? "Dados insuficientes"
                          : `${formatNumber(row.kmDriven)} km`}
                      </DataTableTd>
                      <DataTableTd align="right" className="font-medium whitespace-nowrap tabular-nums">
                        {row.kmDriven === "N/I"
                          ? "—"
                          : formatCurrency(row.costPerKm)}
                      </DataTableTd>
                    </DataTableRow>
                  ))}
                </DataTableBody>
              </DataTable>
            </Card>

            {reportEntries.length > 0 && (
              <Card noPadding>
                <div className="px-5 py-4 border-b border-border">
                  <h3 className="text-lg font-semibold text-text-primary">
                    Detalhamento dos lançamentos
                  </h3>
                  <p className="text-sm text-text-secondary mt-1">
                    {stats.entryCount} registro(s) no período. Manutenções com
                    R$ 0,00 aparecem aqui, mas não entram no custo total.
                  </p>
                </div>

                <div className="md:hidden divide-y divide-border">
                  {reportEntries.map((entry) => (
                    <div
                      key={`${entry.tipo}-${entry.id}-m`}
                      className="px-4 py-3 space-y-1"
                    >
                      <div className="flex justify-between gap-2">
                        <span className="font-semibold text-text-primary">
                          {entry.placa}
                        </span>
                        <span className="text-xs text-text-secondary">
                          {formatDate(entry.data)}
                        </span>
                      </div>
                      <p className="text-sm text-text-secondary">
                        {tipoLabels[entry.tipo] || entry.tipo} · {entry.descricao}
                      </p>
                      <div className="flex justify-between text-sm">
                        <span className="font-medium tabular-nums">
                          {formatCurrency(entry.valor)}
                        </span>
                        <span className="text-text-secondary">
                          {entry.km != null
                            ? `${formatNumber(entry.km)} km`
                            : "—"}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                <DataTable className="hidden md:block">
                  <DataTableHead>
                    <tr>
                      <DataTableTh width="12%">Data</DataTableTh>
                      <DataTableTh width="12%">Placa</DataTableTh>
                      <DataTableTh width="14%">Tipo</DataTableTh>
                      <DataTableTh width="34%">Descrição</DataTableTh>
                      <DataTableTh width="14%" align="right">
                        Valor
                      </DataTableTh>
                      <DataTableTh width="14%" align="right">
                        KM
                      </DataTableTh>
                    </tr>
                  </DataTableHead>
                  <DataTableBody>
                    {reportEntries.map((entry) => (
                      <DataTableRow
                        key={`${entry.tipo}-${entry.id}`}
                      >
                        <DataTableTd className="whitespace-nowrap">
                          {formatDate(entry.data)}
                        </DataTableTd>
                        <DataTableTd className="font-semibold whitespace-nowrap">
                          {entry.placa}
                        </DataTableTd>
                        <DataTableTd className="whitespace-nowrap">
                          {tipoLabels[entry.tipo] || entry.tipo}
                        </DataTableTd>
                        <DataTableTd>{entry.descricao}</DataTableTd>
                        <DataTableTd
                          align="right"
                          className="whitespace-nowrap tabular-nums"
                        >
                          {formatCurrency(entry.valor)}
                        </DataTableTd>
                        <DataTableTd
                          align="right"
                          className="whitespace-nowrap tabular-nums"
                        >
                          {entry.km != null
                            ? `${formatNumber(entry.km)} km`
                            : "—"}
                        </DataTableTd>
                      </DataTableRow>
                    ))}
                  </DataTableBody>
                </DataTable>
              </Card>
            )}
          </div>
        )}

        {erroCaminhoes && (
          <Alert
            type="warning"
            message="Não foi possível carregar a lista de caminhões para o filtro."
          />
        )}

        {submittedParams && !loading && !hasReport && (
          <Alert
            type="info"
            title="Nenhum dado neste período"
            message="Não há gastos ou manutenções para os filtros escolhidos. Amplie as datas, remova o filtro de caminhão ou lance despesas em Manutenção e gastos."
          />
        )}
    </PageLayout>
  );
};

export default Relatorios;
