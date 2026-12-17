import React, { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import PageLayout from "../../components/layout/PageLayout.jsx";
import {
  Alert,
  Button,
  Card,
  DataTable,
  DataTableBody,
  DataTableHead,
  DataTableRow,
  DataTableTd,
  DataTableTh,
  PageHeader,
  StatCard,
  Tabs,
} from "../../components/ui";
import Icon from "../../components/ui/Icon.jsx";
import EmptyState from "../../components/EmptyState.jsx";
import Pagination from "../../components/Pagination.jsx";
import { TableSkeleton } from "../../components/Skeleton.jsx";
import ViagemStatusBadge from "../../components/viagens/ViagemStatusBadge.jsx";
import {
  EditarViagemModal,
  ExcluirViagemModal,
  NovaViagemModal,
} from "../../components/viagens/ViagemModals.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { PERMISSIONS, userHasPermission } from "../../utils/permissions.js";
import { apiFetch } from "../../lib/apiClient.js";
import { queryKeys } from "../../lib/queryKeys.js";
import { extractApiArray } from "../../utils/extractApiArray.js";
import {
  useViagensListQuery,
  useViagensRelatorioQuery,
  useViagensResumoQuery,
} from "../../hooks/queries/useViagensQueries.js";
import DespesaRapida from "../../components/viagens/DespesaRapida.jsx";
import {
  fmtCustoKm,
  fmtDataHora,
  fmtKm,
  fmtMoney,
  fmtPct,
  fmtPeso,
  formatDuracao,
  minutosDesde,
  periodoDias,
  periodoMes,
  ultimosMeses,
} from "../../utils/viagens.js";

const PERIODS = [
  { days: 7, label: "7 dias" },
  { days: 30, label: "30 dias" },
  { days: 90, label: "90 dias" },
];

/** Situações mais usadas, como atalhos de um toque. */
const SITUACOES = [
  { value: "", label: "Todas" },
  { value: "em_andamento", label: "Em andamento" },
  { value: "finalizada", label: "Finalizadas" },
  { value: "planejada", label: "Planejadas" },
  { value: "cancelada", label: "Canceladas" },
];

function Chips({ options, value, onChange, label }) {
  return (
    <div className="inline-flex flex-wrap gap-1 rounded-lg border border-border bg-white p-0.5" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
            value === o.value ? "bg-primary text-white" : "text-text-secondary hover:bg-slate-50"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Rota({ origem, destino }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <span className="truncate">{origem}</span>
      <Icon name="route" className="h-3.5 w-3.5 shrink-0 text-text-light" />
      <span className="truncate font-medium">{destino}</span>
    </span>
  );
}

/** "Soja a granel · 32 t · Cooperativa Agro" (só o que foi informado). */
function cargaResumo(v) {
  return [v.carga_descricao, v.carga_peso_kg != null ? fmtPeso(v.carga_peso_kg) : null, v.cliente_nome]
    .filter(Boolean)
    .join(" · ");
}

/** Lucro em verde (ou vermelho se deu prejuízo), com o frete embaixo. */
function LucroCell({ v }) {
  if (v.valor_frete == null) return <span className="text-xs text-text-light">sem frete</span>;
  const neg = v.lucro < 0;
  return (
    <>
      <span className={`font-semibold ${neg ? "text-red-700" : "text-emerald-700"}`}>{fmtMoney(v.lucro)}</span>
      <span className="block text-xs text-text-secondary">
        frete {fmtMoney(v.valor_frete)}
        {v.margem_pct != null ? ` · ${fmtPct(v.margem_pct)}` : ""}
      </span>
    </>
  );
}

// ——— Visão única: indicadores, quem está na estrada agora e a lista ———

function Resumo({ days, fin }) {
  const params = useMemo(() => periodoDias(days), [days]);
  const { data, isLoading, isError } = useViagensResumoQuery(params);
  if (isError) return <Alert type="error" message="Não foi possível carregar os indicadores de viagens." />;
  const d = data || {};
  const now = Date.now();
  return (
    <div className="space-y-4">
      <div className={`grid grid-cols-2 gap-3 ${fin ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
        <StatCard title="Em viagem agora" value={d.em_andamento ?? 0} icon={<Icon name="route" />} color="blue" loading={isLoading} />
        <StatCard title={`Finalizadas (${days} dias)`} value={d.finalizadas ?? 0} icon={<Icon name="check" />} color="green" loading={isLoading} hint={d.com_ocorrencias ? `${d.com_ocorrencias} com ocorrência` : undefined} />
        <StatCard title="Km rodados" value={fmtKm(d.km_percorrido ?? 0)} icon={<Icon name="gauge" />} color="cyan" loading={isLoading} />
        {fin ? (
          <>
            <StatCard title="Custo por km" value={fmtCustoKm(d.custo_por_km)} icon={<Icon name="money" />} color="orange" loading={isLoading} hint={d.total_despesas != null ? `${fmtMoney(d.total_despesas)} em despesas` : undefined} />
            <StatCard
              title={`Lucro (${days} dias)`}
              value={d.lucro != null ? fmtMoney(d.lucro) : "—"}
              icon={<Icon name="money" />}
              color={d.lucro != null && d.lucro < 0 ? "red" : "green"}
              loading={isLoading}
              hint={
                d.viagens_com_frete
                  ? `margem ${fmtPct(d.margem_pct)} · frete ${fmtMoney(d.receita_frete)}`
                  : "Informe o frete nas viagens para ver o lucro"
              }
            />
          </>
        ) : (
          <StatCard title="Planejadas" value={d.planejadas ?? 0} icon={<Icon name="calendar" />} color="slate" loading={isLoading} />
        )}
      </div>

      {d.caminhoes_em_viagem?.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {d.caminhoes_em_viagem.slice(0, 6).map((v) => (
            <Link
              key={v.id}
              to={`/viagens/${v.id}`}
              className="card flex items-center gap-3 p-3 transition-colors hover:bg-slate-50"
            >
              <span className="rounded-md bg-slate-900 px-2 py-0.5 font-mono text-xs font-bold tracking-wide text-white">
                {v.caminhao?.placa}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-text-primary">
                  <Rota origem={v.origem} destino={v.destino} />
                </span>
                <span className="block truncate text-xs text-text-secondary">
                  {v.motorista?.nome || "—"} · há {formatDuracao(minutosDesde(v.saida_em, now))}
                  {v.carga_descricao ? ` · ${v.carga_descricao}` : ""}
                </span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

const FILTROS_EXTRA = { caminhao_id: "", motorista_id: "", de: "", ate: "", com_ocorrencias: false };

function Lista({ fin, canEdit, canDelete }) {
  const navigate = useNavigate();
  const [acao, setAcao] = useState(null); // { tipo: "editar" | "excluir", viagem }
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [extra, setExtra] = useState(FILTROS_EXTRA);
  const [maisFiltros, setMaisFiltros] = useState(false);
  const [page, setPage] = useState(1);
  const setX = (k) => (e) => {
    setPage(1);
    setExtra((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  };
  const caminhoes = useQuery({
    queryKey: queryKeys.caminhoes.list({ page: 1, limit: 200, uso: "viagem" }),
    enabled: maisFiltros,
    queryFn: async () => extractApiArray(await apiFetch({ method: "GET", url: "/caminhoes", params: { page: 1, limit: 200 } })),
  });
  const motoristas = useQuery({
    queryKey: queryKeys.motoristas.list({}),
    enabled: maisFiltros,
    queryFn: async () => extractApiArray(await apiFetch({ method: "GET", url: "/motoristas" })),
  });
  const params = {
    q,
    status,
    ...extra,
    de: extra.de ? new Date(`${extra.de}T00:00:00`).toISOString() : "",
    ate: extra.ate ? new Date(`${extra.ate}T23:59:59`).toISOString() : "",
    com_ocorrencias: extra.com_ocorrencias ? 1 : "",
    page,
    limit: 20,
  };
  const { data, isLoading, isError, isFetching } = useViagensListQuery(params);
  const items = data?.items || [];
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  const qtdExtra = Object.entries(extra).filter(([k, v]) => v && FILTROS_EXTRA[k] !== v).length;
  const filtrando = Boolean(q || status || qtdExtra);
  const limpar = () => {
    setQ("");
    setStatus("");
    setExtra(FILTROS_EXTRA);
    setPage(1);
  };

  const control = "control h-10 w-full";
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-light" />
          <input
            className="control h-10 w-full pl-9"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Buscar por nº, placa, motorista, cidade, cliente ou carga"
            aria-label="Buscar viagens"
          />
        </div>
        <Chips options={SITUACOES} value={status} onChange={(v) => { setStatus(v); setPage(1); }} label="Situação" />
        <Button type="button" variant="outline" size="sm" onClick={() => setMaisFiltros((v) => !v)} aria-expanded={maisFiltros}>
          <Icon name="filter" className="h-4 w-4" /> Filtros{qtdExtra ? ` (${qtdExtra})` : ""}
        </Button>
      </div>

      {maisFiltros && (
        <div className="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
          <label>
            <span className="mb-1 block text-xs font-medium text-text-secondary">Caminhão</span>
            <select className={control} value={extra.caminhao_id} onChange={setX("caminhao_id")}>
              <option value="">Todos</option>
              {(caminhoes.data || []).filter((c) => c.tipo_veiculo !== "carreta").map((c) => <option key={c.id} value={c.id}>{c.placa}</option>)}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-text-secondary">Motorista</span>
            <select className={control} value={extra.motorista_id} onChange={setX("motorista_id")}>
              <option value="">Todos</option>
              {(motoristas.data || []).map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-text-secondary">Saída de</span>
            <input type="date" className={control} value={extra.de} onChange={setX("de")} />
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-text-secondary">até</span>
            <input type="date" className={control} value={extra.ate} onChange={setX("ate")} />
          </label>
          <label className="flex items-end gap-2 pb-2 text-sm text-text-secondary">
            <input type="checkbox" className="rounded border-border" checked={extra.com_ocorrencias} onChange={setX("com_ocorrencias")} />
            Só com ocorrência
          </label>
        </div>
      )}

      {isError ? (
        <Alert type="error" message="Não foi possível carregar as viagens." />
      ) : isLoading ? (
        <div className="card p-4"><TableSkeleton rows={6} columns={5} /></div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Icon name="route" className="h-5 w-5" />}
          title={filtrando ? "Nenhuma viagem com esses filtros" : "Nenhuma viagem registrada"}
          description={filtrando ? "Ajuste ou limpe os filtros." : "Registre a primeira saída pelo botão Nova viagem."}
          action={filtrando ? <Button type="button" variant="outline" size="sm" onClick={limpar}>Limpar filtros</Button> : null}
        />
      ) : (
        <div className="card overflow-hidden">
          <DataTable fixed={false}>
            <DataTableHead>
              <tr>
                <DataTableTh>Viagem</DataTableTh>
                <DataTableTh>Rota</DataTableTh>
                <DataTableTh>Saída</DataTableTh>
                {fin ? <DataTableTh align="right">Despesas</DataTableTh> : null}
                {fin ? <DataTableTh align="right">Lucro</DataTableTh> : null}
                <DataTableTh>Situação</DataTableTh>
                {canEdit || canDelete ? <DataTableTh align="right"><span className="sr-only">Ações</span></DataTableTh> : null}
              </tr>
            </DataTableHead>
            <DataTableBody>
              {items.map((v) => (
                <DataTableRow key={v.id} onClick={() => navigate(`/viagens/${v.id}`)}>
                  <DataTableTd className="whitespace-nowrap">
                    <Link to={`/viagens/${v.id}`} className="font-mono font-semibold text-text-primary hover:underline" onClick={(e) => e.stopPropagation()}>
                      {v.caminhao?.placa}
                    </Link>
                    <span className="block text-xs text-text-secondary">
                      nº {v.numero} · {v.motorista?.nome || "sem motorista"}
                    </span>
                  </DataTableTd>
                  <DataTableTd className="min-w-[12rem] max-w-[17rem]">
                    <Rota origem={v.origem} destino={v.destino} />
                    {cargaResumo(v) ? (
                      <span className="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-text-secondary" title={cargaResumo(v)}>
                        <Icon name="box" className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{cargaResumo(v)}</span>
                      </span>
                    ) : null}
                    {v.tem_ocorrencia ? (
                      <span className="mt-0.5 flex items-center gap-1 text-xs font-medium text-amber-700">
                        <Icon name="alert" className="h-3.5 w-3.5" /> Ocorrência
                      </span>
                    ) : null}
                  </DataTableTd>
                  <DataTableTd className="whitespace-nowrap tabular-nums">
                    {fmtDataHora(v.saida_em)}
                    <span className="block text-xs text-text-secondary">
                      {[
                        v.status === "em_andamento" ? `há ${formatDuracao(minutosDesde(v.saida_em))}` : v.duracao_min != null ? formatDuracao(v.duracao_min) : null,
                        v.km_percorrido != null ? fmtKm(v.km_percorrido) : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </DataTableTd>
                  {fin ? <DataTableTd align="right" className="whitespace-nowrap tabular-nums">{fmtMoney(v.total_despesas)}</DataTableTd> : null}
                  {fin ? <DataTableTd align="right" className="whitespace-nowrap tabular-nums"><LucroCell v={v} /></DataTableTd> : null}
                  <DataTableTd><ViagemStatusBadge status={v.status} /></DataTableTd>
                  {canEdit || canDelete ? (
                    <DataTableTd align="right" className="whitespace-nowrap">
                      <span className="inline-flex gap-1" onClick={(e) => e.stopPropagation()} role="presentation">
                        {canEdit && v.status !== "cancelada" ? (
                          <button type="button" className="rounded-lg p-2 text-text-secondary hover:bg-slate-100 hover:text-text-primary" title="Editar viagem" onClick={() => setAcao({ tipo: "editar", viagem: v })}>
                            <Icon name="pencil" className="h-4 w-4" /><span className="sr-only">Editar viagem nº {v.numero}</span>
                          </button>
                        ) : null}
                        {canDelete ? (
                          <button type="button" className="rounded-lg p-2 text-text-secondary hover:bg-red-50 hover:text-red-700" title="Excluir viagem" onClick={() => setAcao({ tipo: "excluir", viagem: v })}>
                            <Icon name="trash" className="h-4 w-4" /><span className="sr-only">Excluir viagem nº {v.numero}</span>
                          </button>
                        ) : null}
                      </span>
                    </DataTableTd>
                  ) : null}
                </DataTableRow>
              ))}
            </DataTableBody>
          </DataTable>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm text-text-secondary">
            <span>
              {data.total} viagem(ns){isFetching ? " · atualizando…" : ""}
            </span>
            <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
          </div>
        </div>
      )}
      <EditarViagemModal viagem={acao?.tipo === "editar" ? acao.viagem : null} isOpen={acao?.tipo === "editar"} onClose={() => setAcao(null)} />
      <ExcluirViagemModal viagem={acao?.tipo === "excluir" ? acao.viagem : null} isOpen={acao?.tipo === "excluir"} onClose={() => setAcao(null)} />
    </div>
  );
}

// ——— Relatório ———

function TabelaGrupo({ title, rows, fin, nomeLabel }) {
  return (
    <Card title={title} noPadding>
      {!rows?.length ? (
        <div className="p-4"><EmptyState compact dashed title="Sem viagens finalizadas no período" /></div>
      ) : (
        <DataTable fixed={false}>
          <DataTableHead>
            <tr>
              <DataTableTh>{nomeLabel}</DataTableTh>
              <DataTableTh align="right">Viagens</DataTableTh>
              <DataTableTh align="right">Km</DataTableTh>
              <DataTableTh align="right">Ocorrências</DataTableTh>
              {fin ? <DataTableTh align="right">Custo/km</DataTableTh> : null}
              {fin ? <DataTableTh align="right">Frete</DataTableTh> : null}
              {fin ? <DataTableTh align="right">Lucro</DataTableTh> : null}
            </tr>
          </DataTableHead>
          <DataTableBody>
            {rows.map((r) => (
              <DataTableRow key={String(r.id)}>
                <DataTableTd className="font-medium">{r.nome}</DataTableTd>
                <DataTableTd align="right" className="tabular-nums">{r.viagens}</DataTableTd>
                <DataTableTd align="right" className="whitespace-nowrap tabular-nums">{fmtKm(r.km)}</DataTableTd>
                <DataTableTd align="right" className={`tabular-nums ${r.ocorrencias ? "font-semibold text-amber-700" : "text-text-light"}`}>{r.ocorrencias}</DataTableTd>
                {fin ? <DataTableTd align="right" className="whitespace-nowrap tabular-nums">{fmtCustoKm(r.custo_por_km)}</DataTableTd> : null}
                {fin ? <DataTableTd align="right" className="whitespace-nowrap tabular-nums">{r.frete != null ? fmtMoney(r.frete) : "—"}</DataTableTd> : null}
                {fin ? (
                  <DataTableTd align="right" className={`whitespace-nowrap tabular-nums font-semibold ${r.lucro == null ? "text-text-light" : r.lucro < 0 ? "text-red-700" : "text-emerald-700"}`}>
                    {r.lucro != null ? fmtMoney(r.lucro) : "—"}
                    {r.margem_pct != null ? <span className="block text-xs font-normal text-text-secondary">{fmtPct(r.margem_pct)}</span> : null}
                  </DataTableTd>
                ) : null}
              </DataTableRow>
            ))}
          </DataTableBody>
        </DataTable>
      )}
    </Card>
  );
}

const corResultado = (n) => (n == null ? "text-text-light" : n < 0 ? "text-red-700" : "text-emerald-700");

/** Lucro das viagens − custos do caminhão fora das viagens (manutenção, pneus, seguro…). */
function ResultadoPorCaminhao({ rows }) {
  if (!rows?.length) return null;
  return (
    <Card
      title="Resultado por caminhão"
      subtitle="Lucro das viagens − custos fora das viagens − diferença entre o diesel abastecido e o atribuído às viagens"
      noPadding
    >
      <DataTable fixed={false}>
        <DataTableHead>
          <tr>
            <DataTableTh>Placa</DataTableTh>
            <DataTableTh align="right">Viagens</DataTableTh>
            <DataTableTh align="right">Fretes</DataTableTh>
            <DataTableTh align="right">Lucro viagens</DataTableTh>
            <DataTableTh align="right">Custos fora</DataTableTh>
            <DataTableTh align="right">Ajuste diesel</DataTableTh>
            <DataTableTh align="right">Resultado</DataTableTh>
          </tr>
        </DataTableHead>
        <DataTableBody>
          {rows.map((r) => (
            <DataTableRow key={String(r.id)}>
              <DataTableTd className="font-mono font-semibold">{r.nome}</DataTableTd>
              <DataTableTd align="right" className="whitespace-nowrap tabular-nums">
                {r.viagens}
                <span className="block text-xs text-text-secondary">{fmtKm(r.km)}</span>
                {r.viagens_com_prejuizo ? <span className="block text-xs text-red-700">{r.viagens_com_prejuizo} com prejuízo</span> : null}
              </DataTableTd>
              <DataTableTd align="right" className="whitespace-nowrap tabular-nums">{r.frete != null ? fmtMoney(r.frete) : "—"}</DataTableTd>
              <DataTableTd align="right" className={`whitespace-nowrap tabular-nums font-medium ${corResultado(r.lucro)}`}>{r.lucro != null ? fmtMoney(r.lucro) : "—"}</DataTableTd>
              <DataTableTd align="right" className="whitespace-nowrap tabular-nums">{r.custos_fora_viagem ? `− ${fmtMoney(r.custos_fora_viagem)}` : "—"}</DataTableTd>
              <DataTableTd align="right" className="whitespace-nowrap tabular-nums">
                {r.diesel_ajuste ? `${r.diesel_ajuste > 0 ? "−" : "+"} ${fmtMoney(Math.abs(r.diesel_ajuste))}` : "—"}
                {r.diesel_periodo || r.diesel_viagens ? (
                  <span className="block text-xs text-text-secondary">
                    abastecido {fmtMoney(r.diesel_periodo || 0)}
                    <br />
                    viagens {fmtMoney(r.diesel_viagens || 0)}
                  </span>
                ) : null}
              </DataTableTd>
              <DataTableTd align="right" className={`whitespace-nowrap tabular-nums font-bold ${corResultado(r.resultado_periodo)}`}>
                {r.resultado_periodo != null ? fmtMoney(r.resultado_periodo) : "—"}
              </DataTableTd>
            </DataTableRow>
          ))}
        </DataTableBody>
      </DataTable>
    </Card>
  );
}

/** Cada viagem finalizada com o lucro ou prejuízo, do pior para o melhor. */
function ResultadoPorViagem({ rows }) {
  if (!rows?.length) return null;
  return (
    <Card title="Lucro ou prejuízo por viagem" subtitle="Da viagem que mais deu prejuízo para a que mais deu lucro" noPadding>
      <DataTable fixed={false}>
        <DataTableHead>
          <tr>
            <DataTableTh>Viagem</DataTableTh>
            <DataTableTh>Trajeto</DataTableTh>
            <DataTableTh align="right">Km</DataTableTh>
            <DataTableTh align="right">Fretes</DataTableTh>
            <DataTableTh align="right">Comissão</DataTableTh>
            <DataTableTh align="right">Diesel</DataTableTh>
            <DataTableTh align="right">Outras despesas</DataTableTh>
            <DataTableTh align="right">Resultado</DataTableTh>
          </tr>
        </DataTableHead>
        <DataTableBody>
          {rows.map((v) => (
            <DataTableRow key={v.id}>
              <DataTableTd className="whitespace-nowrap">
                <Link to={`/viagens/${v.id}`} className="font-semibold text-secondary hover:underline">nº {v.numero}</Link>
                <span className="block font-mono text-xs text-text-secondary">{v.placa}</span>
              </DataTableTd>
              <DataTableTd className="min-w-[12rem]">
                {v.origem} → {v.destino}
                <span className="block text-xs text-text-secondary">{[v.motorista, v.chegada_em ? fmtDataHora(v.chegada_em) : null].filter(Boolean).join(" · ")}</span>
              </DataTableTd>
              <DataTableTd align="right" className="whitespace-nowrap tabular-nums">{fmtKm(v.km)}</DataTableTd>
              <DataTableTd align="right" className="whitespace-nowrap tabular-nums">{v.receita != null ? fmtMoney(v.receita) : "—"}</DataTableTd>
              <DataTableTd align="right" className="whitespace-nowrap tabular-nums">{v.comissao ? fmtMoney(v.comissao) : "—"}</DataTableTd>
              <DataTableTd align="right" className="whitespace-nowrap tabular-nums">
                {fmtMoney(v.diesel)}
                {v.diesel_metodo === "lancado" ? <span className="block text-xs text-text-secondary">lançado</span> : null}
              </DataTableTd>
              <DataTableTd align="right" className="whitespace-nowrap tabular-nums">{fmtMoney(v.despesas_sem_diesel)}</DataTableTd>
              <DataTableTd align="right" className={`whitespace-nowrap tabular-nums font-bold ${corResultado(v.lucro)}`}>
                {v.lucro != null ? fmtMoney(v.lucro) : "sem frete"}
                {v.margem_pct != null ? <span className="block text-xs font-normal text-text-secondary">{fmtPct(v.margem_pct)}</span> : null}
              </DataTableTd>
            </DataTableRow>
          ))}
        </DataTableBody>
      </DataTable>
    </Card>
  );
}

function Relatorio({ days, fin }) {
  const { user } = useAuth();
  // Mês fechado (como o relatório de rentabilidade) ou os últimos dias escolhidos acima.
  const [mes, setMes] = useState("");
  const [gerandoPdf, setGerandoPdf] = useState(false);
  const [erroPdf, setErroPdf] = useState("");
  const meses = useMemo(() => ultimosMeses(12), []);
  const params = useMemo(() => (mes ? periodoMes(mes) : periodoDias(days)), [mes, days]);
  const { data, isLoading, isError } = useViagensRelatorioQuery(params);
  const baixarPdf = async () => {
    setGerandoPdf(true);
    setErroPdf("");
    try {
      const [{ exportToPDF }, { secoesRelatorioViagens }] = await Promise.all([
        import("../../utils/exportUtils.js"),
        import("../../utils/relatorioViagensPdf.js"),
      ]);
      const periodo = mes ? meses.find((m) => m.value === mes)?.label ?? mes : `Últimos ${days} dias`;
      const sections = secoesRelatorioViagens(data, { fin });
      const agora = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
      await exportToPDF("Relatório de viagens", [], [], `relatorio-viagens-${mes || `${days}-dias`}.pdf`, {
        orientation: "landscape",
        header: {
          title: "Relatório de viagens",
          lines: [[user?.tenantNome, `Período: ${periodo}`].filter(Boolean).join(" · "), `Gerado em ${agora}`],
        },
        sections: sections.length ? sections : [{ title: "Relatório de viagens", columns: ["Aviso"], rows: [] }],
      });
    } catch {
      setErroPdf("Não foi possível gerar o PDF. Tente de novo.");
    } finally {
      setGerandoPdf(false);
    }
  };
  if (isError) return <Alert type="error" message="Não foi possível carregar o relatório." />;
  if (isLoading) return <div className="card p-4"><TableSkeleton rows={5} columns={5} /></div>;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label htmlFor="relatorio-mes" className="text-text-secondary">Período do relatório</label>
        <select
          id="relatorio-mes"
          className="min-h-10 rounded-lg border border-border bg-white px-3 text-sm text-text-primary"
          value={mes}
          onChange={(e) => setMes(e.target.value)}
        >
          <option value="">Últimos {days} dias</option>
          {meses.map((m) => (
            <option key={m.value} value={m.value}>{m.label}</option>
          ))}
        </select>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="ml-auto"
          onClick={baixarPdf}
          loading={gerandoPdf}
          icon={<Icon name="download" className="h-4 w-4" />}
        >
          Baixar PDF
        </Button>
      </div>
      {erroPdf ? <Alert type="error" message={erroPdf} /> : null}
      {fin ? <ResultadoPorCaminhao rows={data?.por_caminhao} /> : null}
      {fin ? <ResultadoPorViagem rows={data?.viagens} /> : null}
      <div className="grid gap-5 2xl:grid-cols-2 [&>*]:min-w-0">
        <TabelaGrupo title="Por caminhão" nomeLabel="Placa" rows={data?.por_caminhao} fin={fin} />
        <TabelaGrupo title="Por motorista" nomeLabel="Motorista" rows={data?.por_motorista} fin={fin} />
      </div>
      <TabelaGrupo title="Por cliente" nomeLabel="Cliente" rows={data?.por_cliente} fin={fin} />
      {fin ? (
        <p className="text-xs text-text-secondary">
          Frete e lucro somam só as viagens com frete informado. Lucro = fretes (ida + volta) − comissão do motorista −
          despesas da viagem − diesel pelos km (km da viagem × média de diesel por km do caminhão).
        </p>
      ) : null}
      {fin && data?.por_categoria?.length ? (
        <Card title="Para onde foi o dinheiro" subtitle="Despesas das viagens finalizadas no período">
          <ul className="space-y-2.5">
            {(() => {
              const max = Math.max(...data.por_categoria.map((c) => c.total), 1);
              return data.por_categoria.map((c) => (
                <li key={c.categoria}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="font-medium text-text-primary">{c.categoria}</span>
                    <span className="tabular-nums">{fmtMoney(c.total)}</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-slate-100">
                    <div className="h-2 rounded-full bg-secondary" style={{ width: `${(c.total / max) * 100}%` }} />
                  </div>
                </li>
              ));
            })()}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}

// ——— Página ———

export default function Viagens() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const [days, setDays] = useState(30);
  const fin = userHasPermission(user, PERMISSIONS.VIAGENS_FINANCEIRO);
  const canCreate = userHasPermission(user, PERMISSIONS.VIAGENS_CREATE);
  const canStart = userHasPermission(user, PERMISSIONS.VIAGENS_START);
  const canReports = userHasPermission(user, PERMISSIONS.VIAGENS_REPORTS);
  const canEdit = userHasPermission(user, PERMISSIONS.VIAGENS_EDIT);
  const canDelete = userHasPermission(user, PERMISSIONS.VIAGENS_DELETE);
  const tabs = [
    { id: "viagens", label: "Viagens" },
    ...(canReports ? [{ id: "relatorio", label: "Relatório" }] : []),
  ];
  const aba = searchParams.get("aba") === "relatorio" && canReports ? "relatorio" : "viagens";
  const novaOpen = canCreate && searchParams.get("nova") === "1";
  const despesaOpen =
    userHasPermission(user, PERMISSIONS.VIAGENS_DESPESAS_CREATE) && searchParams.get("despesa") === "1";
  const setParam = (k, v) =>
    setSearchParams((cur) => {
      const next = new URLSearchParams(cur);
      if (v == null) next.delete(k);
      else next.set(k, v);
      return next;
    }, { replace: true });

  return (
    <PageLayout className="space-y-5">
      <PageHeader
        eyebrow="Operação"
        title="Viagens"
        subtitle="Saída, despesas no caminho e chegada de cada caminhão."
        actions={
          canCreate ? (
            <Button type="button" onClick={() => setParam("nova", "1")}>
              <Icon name="plus" className="h-4 w-4" /> Nova viagem
            </Button>
          ) : null
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        {tabs.length > 1 ? (
          <Tabs tabs={tabs} activeTab={aba} onChange={(id) => setParam("aba", id === "viagens" ? null : id)} />
        ) : (
          <span />
        )}
        <Chips options={PERIODS.map((p) => ({ value: p.days, label: p.label }))} value={days} onChange={setDays} label="Período dos indicadores" />
      </div>
      {aba === "viagens" ? (
        <>
          <Resumo days={days} fin={fin} />
          <Lista fin={fin} canEdit={canEdit} canDelete={canDelete} />
        </>
      ) : (
        <Relatorio days={days} fin={fin} />
      )}
      <DespesaRapida
        isOpen={despesaOpen}
        onClose={() => setParam("despesa", null)}
        financeiroVisivel={userHasPermission(user, PERMISSIONS.VIAGENS_FINANCEIRO)}
      />
      <NovaViagemModal
        isOpen={novaOpen}
        canStart={canStart}
        canFinanceiro={fin}
        onClose={() => setParam("nova", null)}
        onCreated={(v) => navigate(`/viagens/${v.id}`)}
      />
    </PageLayout>
  );
}
