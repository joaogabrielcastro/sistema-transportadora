import React, { useMemo, useState } from "react";
import PageLayout from "../../components/layout/PageLayout.jsx";
import {
  Card,
  DataTable,
  DataTableBody,
  DataTableHead,
  DataTableRow,
  DataTableTd,
  DataTableTh,
  PageHeader,
  StatCard,
} from "../../components/ui";
import Icon from "../../components/ui/Icon.jsx";
import EmptyState from "../../components/EmptyState.jsx";
import { TableSkeleton } from "../../components/Skeleton.jsx";
import { useTelemetryDriverRankingQuery } from "../../hooks/queries/useTelemetryQueries.js";
import { formatKm } from "../../utils/telemetryDisplay.js";
import { faixaNota, PESOS_LABEL } from "../../utils/ranking.js";

const PERIODS = [
  { days: 7, label: "7 dias" },
  { days: 30, label: "30 dias" },
  { days: 90, label: "90 dias" },
];

function periodParams(days) {
  const to = new Date();
  const from = new Date(to.getFullYear(), to.getMonth(), to.getDate() - (days - 1));
  to.setSeconds(59, 999);
  return { from: from.toISOString(), to: to.toISOString() };
}

const fmt = (n, casas = 1) =>
  n == null ? "—" : Number(n).toLocaleString("pt-BR", { maximumFractionDigits: casas, minimumFractionDigits: casas === 2 ? 2 : 0 });

function Nota({ valor }) {
  const f = faixaNota(valor);
  return (
    <span className={`inline-flex min-w-[3rem] justify-center rounded-md px-2 py-0.5 text-sm font-bold tabular-nums ${f.classe}`} title={f.label}>
      {valor}
    </span>
  );
}

function Eventos({ e }) {
  const itens = [
    ["overspeed", "excesso", "excessos"],
    ["harsh_braking", "frenagem", "frenagens"],
    ["harsh_acceleration", "aceleração", "acelerações"],
    ["harsh_cornering", "curva", "curvas"],
  ].filter(([k]) => e[k] > 0);
  if (!itens.length) return <span className="text-xs text-text-light">Nenhum evento</span>;
  return <span className="text-xs text-text-secondary">{itens.map(([k, um, varios]) => `${e[k]} ${e[k] === 1 ? um : varios}`).join(" · ")}</span>;
}

function Medalha({ pos }) {
  const cores = { 1: "bg-amber-100 text-amber-800", 2: "bg-slate-200 text-slate-700", 3: "bg-orange-100 text-orange-800" };
  return (
    <span className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${cores[pos] || "bg-slate-50 text-text-secondary"}`}>
      {pos}º
    </span>
  );
}

export default function TelemetriaRanking() {
  const [days, setDays] = useState(30);
  const params = useMemo(() => periodParams(days), [days]);
  const { data, isLoading, isError, error } = useTelemetryDriverRankingQuery(params);
  const ranking = data?.ranking || [];
  const semKm = data?.sem_km_suficiente || [];
  const melhor = ranking[0];
  const economico = ranking.filter((l) => l.km_por_litro != null).sort((a, b) => b.km_por_litro - a.km_por_litro)[0];

  const periodPicker = (
    <div className="inline-flex rounded-lg bg-slate-100 p-0.5" role="group" aria-label="Período">
      {PERIODS.map((p) => (
        <button
          key={p.days}
          type="button"
          onClick={() => setDays(p.days)}
          aria-pressed={days === p.days}
          className={`h-8 rounded-md px-3 text-xs font-semibold transition-colors ${
            days === p.days ? "bg-white text-text-primary shadow-sm" : "text-text-secondary hover:text-text-primary"
          }`}
        >
          {p.label}
        </button>
      ))}
    </div>
  );

  return (
    <PageLayout>
      <div className="space-y-5">
        <PageHeader
          eyebrow="Telemetria"
          title="Ranking de motoristas"
          subtitle="Quem dirige melhor, gasta menos combustível e tem menos ocorrências, pelos dados do rastreador."
          actions={periodPicker}
        />

        {isError && (
          <Card>
            <EmptyState compact icon={<Icon name="alert" className="h-5 w-5" />} title="Não foi possível carregar o ranking" description={error?.message || "Tente novamente em instantes."} />
          </Card>
        )}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard layout="compact" title="Melhor nota" value={isLoading ? "…" : melhor ? `${melhor.nota}` : "—"} hint={melhor?.nome || "Sem motoristas no ranking"} color="green" icon={<Icon name="users" />} />
          <StatCard layout="compact" title="Nota média" value={isLoading ? "…" : data?.media_nota ?? "—"} hint={`${ranking.length} motorista${ranking.length === 1 ? "" : "s"} no ranking`} color="cyan" icon={<Icon name="gauge" />} />
          <StatCard layout="compact" title="Mais econômico" value={isLoading ? "…" : economico ? `${fmt(economico.km_por_litro, 2)} km/l` : "—"} hint={economico?.nome || "Sem consumo medido"} color="orange" icon={<Icon name="fuel" />} />
          <StatCard layout="compact" title="Consumo médio" value={isLoading ? "…" : data?.media_km_por_litro != null ? `${fmt(data.media_km_por_litro, 2)} km/l` : "—"} hint={`Últimos ${days} dias`} color="purple" icon={<Icon name="route" />} />
        </div>

        <Card noPadding>
          {isLoading ? (
            <div className="p-4"><TableSkeleton rows={5} /></div>
          ) : ranking.length === 0 ? (
            <EmptyState
              compact
              icon={<Icon name="users" className="h-5 w-5" />}
              title="Ainda não há motoristas no ranking"
              description={`O ranking precisa de pelo menos ${data?.km_minimo ?? 50} km por motorista no período, com o motorista identificado no rastreador (iButton) ou vinculado ao caminhão.`}
            />
          ) : (
            <>
              <div className="hidden md:block">
                <DataTable>
                  <DataTableHead>
                    <DataTableRow>
                      <DataTableTh width="56px">#</DataTableTh>
                      <DataTableTh width="34%">Motorista</DataTableTh>
                      <DataTableTh align="center">Nota</DataTableTh>
                      <DataTableTh align="right">Km</DataTableTh>
                      <DataTableTh align="right">Eventos / 100 km</DataTableTh>
                      <DataTableTh align="right">Consumo</DataTableTh>
                      <DataTableTh align="right">Vel. máx.</DataTableTh>
                    </DataTableRow>
                  </DataTableHead>
                  <DataTableBody>
                    {ranking.map((l) => (
                      <DataTableRow key={l.motorista_id}>
                        <DataTableTd><Medalha pos={l.posicao} /></DataTableTd>
                        <DataTableTd>
                          <div className="font-medium">{l.nome}{!l.ativo && <span className="ml-1 text-xs text-text-light">(inativo)</span>}</div>
                          <Eventos e={l.eventos} />
                        </DataTableTd>
                        <DataTableTd align="center"><Nota valor={l.nota} /></DataTableTd>
                        <DataTableTd align="right" className="tabular-nums">{formatKm(l.km)}</DataTableTd>
                        <DataTableTd align="right" className="tabular-nums">{fmt(l.eventos_100km)}</DataTableTd>
                        <DataTableTd align="right" className="tabular-nums">{l.km_por_litro != null ? `${fmt(l.km_por_litro, 2)} km/l` : "—"}</DataTableTd>
                        <DataTableTd align="right" className="tabular-nums">{l.velocidade_max != null ? `${l.velocidade_max} km/h` : "—"}</DataTableTd>
                      </DataTableRow>
                    ))}
                  </DataTableBody>
                </DataTable>
              </div>
              <ul className="divide-y divide-border md:hidden">
                {ranking.map((l) => (
                  <li key={l.motorista_id} className="flex items-center gap-3 px-4 py-3">
                    <Medalha pos={l.posicao} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-text-primary">{l.nome}</div>
                      <div className="text-xs text-text-secondary">
                        {formatKm(l.km)} · {l.km_por_litro != null ? `${fmt(l.km_por_litro, 2)} km/l` : "consumo —"} · {fmt(l.eventos_100km)} ev./100 km
                      </div>
                    </div>
                    <Nota valor={l.nota} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>

        {semKm.length > 0 && (
          <Card>
            <h2 className="text-sm font-semibold text-text-primary">Rodaram menos de {data?.km_minimo ?? 50} km no período</h2>
            <p className="mt-1 text-xs text-text-secondary">Ficam fora do ranking para a nota não ser injusta com poucos km.</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {semKm.map((l) => (
                <li key={l.motorista_id} className="rounded-md bg-slate-50 px-2 py-1 text-xs text-text-secondary">
                  {l.nome} · {formatKm(l.km)}{l.eventos_total ? ` · ${l.eventos_total} evento${l.eventos_total > 1 ? "s" : ""}` : ""}
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card>
          <h2 className="text-sm font-semibold text-text-primary">Como a nota é calculada</h2>
          <p className="mt-1 text-sm text-text-secondary">
            Todo motorista começa com 100 e perde pontos por evento a cada 100 km rodados:{" "}
            {PESOS_LABEL.map((p) => `${p.label} −${p.peso}`).join(", ")}. Em empate, ganha quem fez mais km por litro.
            O consumo vem do rastreador (dados do caminhão) e só aparece quando o veículo informa o combustível.
          </p>
        </Card>
      </div>
    </PageLayout>
  );
}
