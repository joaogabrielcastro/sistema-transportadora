import React, { useState } from "react";
import PropTypes from "prop-types";
import { Link, useNavigate } from "react-router-dom";
import PageLayout from "../../components/layout/PageLayout.jsx";
import {
  Alert,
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
import { RecebimentoFreteModal } from "../../components/viagens/ViagemModals.jsx";
import { useFretesReceberQuery } from "../../hooks/queries/useViagensQueries.js";
import { FRETE_SITUACAO, fmtDia, fmtMoney } from "../../utils/viagens.js";

const FILTROS = [
  { value: "", label: "Todos" },
  { value: "vencido", label: "Vencidos" },
  { value: "a_vencer", label: "A vencer" },
  { value: "sem_vencimento", label: "Sem vencimento" },
];

function SituacaoBadge({ situacao, dias }) {
  const s = FRETE_SITUACAO[situacao];
  if (!s) return null;
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${s.cls}`}>
      {s.label}
      {situacao === "vencido" && dias ? ` há ${dias} ${dias === 1 ? "dia" : "dias"}` : ""}
    </span>
  );
}

SituacaoBadge.propTypes = { situacao: PropTypes.string, dias: PropTypes.number };

/** Contas a receber dos fretes: quanto cada cliente deve e o que já venceu. */
export default function FretesReceber() {
  const navigate = useNavigate();
  const [cliente, setCliente] = useState("");
  const [situacao, setSituacao] = useState("");
  const [receber, setReceber] = useState(null);
  const { data, isLoading, isError } = useFretesReceberQuery({ cliente, situacao });
  const t = data?.totais || {};
  const clientes = data?.clientes || [];
  const viagens = data?.viagens || [];
  const clienteSel = clientes.find((c) => c.chave === cliente);

  return (
    <PageLayout className="space-y-6">
      <PageHeader
        title="Fretes a receber"
        subtitle="Quanto cada cliente deve pelas viagens e o que já passou do vencimento."
        actions={
          <Link to="/viagens" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-white px-4 text-sm font-semibold text-text-primary hover:bg-slate-50">
            <Icon name="route" className="h-4 w-4" /> Viagens
          </Link>
        }
      />

      {isError ? <Alert type="error" message="Não foi possível carregar os fretes a receber." /> : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard title="A receber" value={fmtMoney(t.a_receber ?? 0)} icon={<Icon name="money" />} color="blue" loading={isLoading} hint={t.qtd ? `${t.qtd} ${t.qtd === 1 ? "viagem" : "viagens"}` : undefined} />
        <StatCard title="Vencido" value={fmtMoney(t.vencido ?? 0)} icon={<Icon name="alert" />} color="red" loading={isLoading} hint={t.qtd_vencidas ? `${t.qtd_vencidas} em atraso` : "Nada em atraso"} />
        <StatCard title="A vencer" value={fmtMoney(t.a_vencer ?? 0)} icon={<Icon name="calendar" />} color="orange" loading={isLoading} hint={t.sem_vencimento ? `${fmtMoney(t.sem_vencimento)} sem vencimento` : undefined} />
        <StatCard title="Recebido (30 dias)" value={fmtMoney(data?.recebido_30d?.valor ?? 0)} icon={<Icon name="checkCircle" />} color="green" loading={isLoading} hint={data?.recebido_30d?.qtd ? `${data.recebido_30d.qtd} ${data.recebido_30d.qtd === 1 ? "frete" : "fretes"}` : undefined} />
      </div>

      <Card title="Por cliente" subtitle="Clique no cliente para ver só as viagens dele.">
        {isLoading ? (
          <TableSkeleton rows={4} columns={4} />
        ) : clientes.length === 0 ? (
          <p className="text-sm text-text-secondary">
            Nenhum frete em aberto. Informe o valor do frete e o vencimento nas viagens para acompanhar aqui.
          </p>
        ) : (
          <DataTable fixed={false}>
            <DataTableHead>
              <tr>
                <DataTableTh>Cliente</DataTableTh>
                <DataTableTh align="right">Em aberto</DataTableTh>
                <DataTableTh align="right">Vencido</DataTableTh>
                <DataTableTh className="hidden sm:table-cell">Situação</DataTableTh>
              </tr>
            </DataTableHead>
            <DataTableBody>
              {clientes.map((c) => (
                <DataTableRow
                  key={c.chave}
                  onClick={() => setCliente(cliente === c.chave ? "" : c.chave)}
                  className={cliente === c.chave ? "bg-secondary/5" : undefined}
                >
                  <DataTableTd>
                    <span className="font-semibold text-text-primary">{c.cliente || "Sem cliente informado"}</span>
                    <span className="block text-xs text-text-secondary">{c.qtd} {c.qtd === 1 ? "viagem" : "viagens"}</span>
                  </DataTableTd>
                  <DataTableTd align="right" className="whitespace-nowrap tabular-nums font-medium">{fmtMoney(c.total)}</DataTableTd>
                  <DataTableTd align="right" className={`whitespace-nowrap tabular-nums ${c.vencido > 0 ? "font-semibold text-red-700" : "text-text-secondary"}`}>
                    {c.vencido > 0 ? fmtMoney(c.vencido) : "—"}
                  </DataTableTd>
                  <DataTableTd className="hidden text-xs text-text-secondary sm:table-cell">
                    {c.qtd_vencidas > 0
                      ? <span className="font-medium text-red-700">{c.qtd_vencidas} vencida{c.qtd_vencidas > 1 ? "s" : ""} · até {c.maior_atraso_dias} dias de atraso</span>
                      : c.proximo_vencimento
                        ? `Próximo vencimento ${fmtDia(c.proximo_vencimento)}`
                        : "Sem vencimento informado"}
                  </DataTableTd>
                </DataTableRow>
              ))}
            </DataTableBody>
          </DataTable>
        )}
      </Card>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-text-primary">
            Viagens em aberto
            {clienteSel ? <span className="font-normal text-text-secondary"> · {clienteSel.cliente || "Sem cliente informado"}</span> : null}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {cliente ? (
              <button type="button" className="text-sm font-medium text-secondary hover:underline" onClick={() => setCliente("")}>
                Ver todos os clientes
              </button>
            ) : null}
            <div className="inline-flex flex-wrap rounded-lg border border-border bg-white p-0.5" role="group" aria-label="Filtrar por situação">
              {FILTROS.map((f) => (
                <button
                  key={f.value || "todos"}
                  type="button"
                  aria-pressed={situacao === f.value}
                  onClick={() => setSituacao(f.value)}
                  className={`min-h-8 rounded-md px-3 text-xs font-semibold ${situacao === f.value ? "bg-primary-dark text-white" : "text-text-secondary hover:bg-slate-50"}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {isLoading ? (
          <div className="card p-4"><TableSkeleton rows={5} columns={5} /></div>
        ) : viagens.length === 0 ? (
          <EmptyState
            icon={<Icon name="checkCircle" className="h-5 w-5" />}
            title={situacao || cliente ? "Nada com esses filtros" : "Nenhum frete em aberto"}
            description="Quando uma viagem tiver valor de frete e ainda não foi paga, ela aparece aqui."
          />
        ) : (
          <>
          {/* Celular: cartões, com o botão sempre à vista. */}
          <ul className="space-y-3 sm:hidden">
            {viagens.map((v) => (
              <li key={v.chave || v.id} className="card p-4">
                <div className="flex items-start justify-between gap-3">
                  <Link to={`/viagens/${v.id}`} className="min-w-0">
                    <span className="font-mono font-semibold text-text-primary">{v.placa || `nº ${v.numero}`}</span>
                    <span className="block truncate text-xs text-text-secondary">nº {v.numero} · {v.trecho_id ? "volta: " : ""}{v.origem} → {v.destino}</span>
                    <span className="mt-1 block text-sm text-text-primary">{v.cliente_nome || "Sem cliente informado"}</span>
                  </Link>
                  <span className="whitespace-nowrap text-base font-bold tabular-nums">{fmtMoney(v.valor_frete)}</span>
                </div>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <span className="text-xs">
                    <span className="tabular-nums text-text-secondary">{v.frete_vencimento ? `Vence ${fmtDia(v.frete_vencimento)}` : ""}</span>{" "}
                    <SituacaoBadge situacao={v.situacao} dias={v.dias_atraso} />
                  </span>
                  <button
                    type="button"
                    className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                    onClick={() => setReceber(v)}
                  >
                    <Icon name="check" className="h-4 w-4" /> Recebido
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <div className="card hidden overflow-hidden sm:block">
            <DataTable fixed={false}>
              <DataTableHead>
                <tr>
                  <DataTableTh>Viagem</DataTableTh>
                  <DataTableTh>Cliente</DataTableTh>
                  <DataTableTh>Vencimento</DataTableTh>
                  <DataTableTh align="right">Frete</DataTableTh>
                  <DataTableTh align="right"><span className="sr-only">Ações</span></DataTableTh>
                </tr>
              </DataTableHead>
              <DataTableBody>
                {viagens.map((v) => (
                  <DataTableRow key={v.chave || v.id} onClick={() => navigate(`/viagens/${v.id}`)}>
                    <DataTableTd className="min-w-[10rem]">
                      <span className="font-mono font-semibold text-text-primary">{v.placa || `nº ${v.numero}`}</span>
                      <span className="block truncate text-xs text-text-secondary">
                        nº {v.numero} · {v.trecho_id ? "volta: " : ""}{v.origem} → {v.destino}
                      </span>
                    </DataTableTd>
                    <DataTableTd className="text-sm">{v.cliente_nome || <span className="text-text-light">—</span>}</DataTableTd>
                    <DataTableTd className="whitespace-nowrap">
                      <span className="tabular-nums">{fmtDia(v.frete_vencimento)}</span>
                      <span className="mt-0.5 block"><SituacaoBadge situacao={v.situacao} dias={v.dias_atraso} /></span>
                    </DataTableTd>
                    <DataTableTd align="right" className="whitespace-nowrap font-semibold tabular-nums">{fmtMoney(v.valor_frete)}</DataTableTd>
                    <DataTableTd align="right" className="whitespace-nowrap">
                      <button
                        type="button"
                        className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                        onClick={(e) => {
                          e.stopPropagation();
                          setReceber(v);
                        }}
                      >
                        <Icon name="check" className="h-4 w-4" /> Recebido
                      </button>
                    </DataTableTd>
                  </DataTableRow>
                ))}
              </DataTableBody>
            </DataTable>
          </div>
          </>
        )}
      </div>

      <RecebimentoFreteModal viagem={receber} isOpen={Boolean(receber)} onClose={() => setReceber(null)} />
    </PageLayout>
  );
}
