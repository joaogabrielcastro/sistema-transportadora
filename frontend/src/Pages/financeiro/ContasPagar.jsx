import React, { useState } from "react";
import PropTypes from "prop-types";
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
} from "../../components/ui";
import Icon from "../../components/ui/Icon.jsx";
import EmptyState from "../../components/EmptyState.jsx";
import { TableSkeleton } from "../../components/Skeleton.jsx";
import { NovaContaModal, PagarContaModal } from "../../components/financeiro/ContaPagarModals.jsx";
import { useContaPagarMutation, useContasPagarQuery } from "../../hooks/queries/useContasPagarQueries.js";
import { useAuth } from "../../context/AuthContext.jsx";
import { userHasPermission, PERMISSIONS } from "../../utils/permissions.js";
import { parseApiError } from "../../lib/apiClient.js";
import { useToast } from "../../components/ui/useToast.js";
import { fmtDia, fmtMoney } from "../../utils/viagens.js";

const SITUACAO = Object.freeze({
  vencido: { label: "Vencida", cls: "bg-red-50 text-red-700 ring-red-200" },
  proximos: { label: "Vence em até 7 dias", cls: "bg-amber-50 text-amber-800 ring-amber-200" },
  a_vencer: { label: "A vencer", cls: "bg-slate-100 text-slate-700 ring-slate-200" },
  sem_vencimento: { label: "Sem vencimento", cls: "bg-slate-100 text-slate-700 ring-slate-200" },
  pago: { label: "Paga", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
});

const FILTROS = [
  { value: "", label: "Em aberto" },
  { value: "vencido", label: "Vencidas" },
  { value: "proximos", label: "Próximos 7 dias" },
  { value: "a_vencer", label: "A vencer" },
  { value: "pago", label: "Pagas (30 dias)" },
];

function SituacaoBadge({ conta }) {
  const s = SITUACAO[conta.situacao];
  if (!s) return null;
  const dias = conta.dias_atraso;
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${s.cls}`}>
      {conta.situacao === "pago" && conta.pago_em ? `Paga em ${fmtDia(conta.pago_em)}` : s.label}
      {conta.situacao === "vencido" && dias ? ` há ${dias} ${dias === 1 ? "dia" : "dias"}` : ""}
    </span>
  );
}

SituacaoBadge.propTypes = { conta: PropTypes.object.isRequired };

function Titulo({ c }) {
  return (
    <>
      <span className="font-semibold text-text-primary">{c.descricao || c.categoria || "Conta"}</span>
      <span className="block truncate text-xs text-text-secondary">
        {[c.fornecedor, c.categoria, c.placa || "Empresa"].filter(Boolean).join(" · ")}
        {c.em_recurso ? " · em recurso" : ""}
      </span>
    </>
  );
}

Titulo.propTypes = { c: PropTypes.object.isRequired };

/** Contas a pagar: gastos com pagamento em aberto, vencidos e próximos. */
export default function ContasPagar() {
  const { user } = useAuth();
  const toast = useToast();
  const podeEditar = userHasPermission(user, PERMISSIONS.GASTOS_WRITE);
  const [situacao, setSituacao] = useState("");
  const [fornecedor, setFornecedor] = useState("");
  const [busca, setBusca] = useState("");
  const [nova, setNova] = useState(false);
  const [pagar, setPagar] = useState(null);
  const desfazer = useContaPagarMutation();
  const { data, isLoading, isError } = useContasPagarQuery({ situacao, fornecedor, q: busca.trim() });
  const t = data?.totais || {};
  const fornecedores = data?.fornecedores || [];
  const contas = data?.contas || [];
  const fornecedorSel = fornecedores.find((f) => f.chave === fornecedor);

  const desfazerPagamento = async (c) => {
    try {
      await desfazer.mutateAsync({ url: `/contas-pagar/${c.id}/desfazer` });
      toast.success("Pagamento desfeito");
    } catch (err) {
      toast.error((await parseApiError(err)).message);
    }
  };

  const acao = (c, compacto = false) => {
    if (!podeEditar) return null;
    if (c.situacao === "pago") {
      return (
        <button
          type="button"
          className={`inline-flex ${compacto ? "min-h-9" : "min-h-10"} items-center gap-1 rounded-lg border border-border bg-white px-3 text-xs font-semibold text-text-secondary hover:bg-slate-50`}
          onClick={(e) => {
            e.stopPropagation();
            desfazerPagamento(c);
          }}
          disabled={desfazer.isPending}
        >
          Desfazer
        </button>
      );
    }
    return (
      <button
        type="button"
        className={`inline-flex ${compacto ? "min-h-9" : "min-h-10"} items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100`}
        onClick={(e) => {
          e.stopPropagation();
          setPagar(c);
        }}
      >
        <Icon name="check" className="h-4 w-4" /> Pagar
      </button>
    );
  };

  return (
    <PageLayout className="space-y-6">
      <PageHeader
        title="Contas a pagar"
        subtitle="O que a empresa deve, o que venceu e o que vence nos próximos dias."
        actions={
          podeEditar ? (
            <Button onClick={() => setNova(true)}>
              <Icon name="plus" className="h-4 w-4" /> Nova conta
            </Button>
          ) : null
        }
      />

      {isError ? <Alert type="error" message="Não foi possível carregar as contas a pagar." /> : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard title="A pagar" value={fmtMoney(t.a_pagar ?? 0)} icon={<Icon name="money" />} color="blue" loading={isLoading} hint={t.qtd ? `${t.qtd} ${t.qtd === 1 ? "conta" : "contas"}` : "Nada em aberto"} />
        <StatCard title="Vencido" value={fmtMoney(t.vencido ?? 0)} icon={<Icon name="alert" />} color="red" loading={isLoading} hint={t.qtd_vencidas ? `${t.qtd_vencidas} em atraso` : "Nada em atraso"} />
        <StatCard title="Próximos 7 dias" value={fmtMoney(t.proximos ?? 0)} icon={<Icon name="calendar" />} color="orange" loading={isLoading} hint={t.a_vencer ? `${fmtMoney(t.a_vencer)} depois disso` : undefined} />
        <StatCard title="Pago (30 dias)" value={fmtMoney(data?.pago_30d?.valor ?? 0)} icon={<Icon name="checkCircle" />} color="green" loading={isLoading} hint={data?.pago_30d?.qtd ? `${data.pago_30d.qtd} ${data.pago_30d.qtd === 1 ? "conta" : "contas"}` : undefined} />
      </div>

      {fornecedores.length > 0 ? (
        <Card title="Por fornecedor" subtitle="Clique no fornecedor para ver só as contas dele.">
          <DataTable fixed={false}>
            <DataTableHead>
              <tr>
                <DataTableTh>Fornecedor</DataTableTh>
                <DataTableTh align="right">Em aberto</DataTableTh>
                <DataTableTh align="right">Vencido</DataTableTh>
                <DataTableTh className="hidden sm:table-cell">Próximo vencimento</DataTableTh>
              </tr>
            </DataTableHead>
            <DataTableBody>
              {fornecedores.map((f) => (
                <DataTableRow
                  key={f.chave}
                  onClick={() => setFornecedor(fornecedor === f.chave ? "" : f.chave)}
                  className={fornecedor === f.chave ? "bg-secondary/5" : undefined}
                >
                  <DataTableTd>
                    <span className="font-semibold text-text-primary">{f.fornecedor || "Sem fornecedor informado"}</span>
                    <span className="block text-xs text-text-secondary">{f.qtd} {f.qtd === 1 ? "conta" : "contas"}</span>
                  </DataTableTd>
                  <DataTableTd align="right" className="whitespace-nowrap tabular-nums font-medium">{fmtMoney(f.total)}</DataTableTd>
                  <DataTableTd align="right" className={`whitespace-nowrap tabular-nums ${f.vencido > 0 ? "font-semibold text-red-700" : "text-text-secondary"}`}>
                    {f.vencido > 0 ? fmtMoney(f.vencido) : "—"}
                  </DataTableTd>
                  <DataTableTd className="hidden text-sm tabular-nums text-text-secondary sm:table-cell">{fmtDia(f.proximo_vencimento)}</DataTableTd>
                </DataTableRow>
              ))}
            </DataTableBody>
          </DataTable>
        </Card>
      ) : null}

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-text-primary">
            {situacao === "pago" ? "Contas pagas" : "Contas"}
            {fornecedorSel ? <span className="font-normal text-text-secondary"> · {fornecedorSel.fornecedor || "Sem fornecedor informado"}</span> : null}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {fornecedor ? (
              <button type="button" className="text-sm font-medium text-secondary hover:underline" onClick={() => setFornecedor("")}>
                Ver todos os fornecedores
              </button>
            ) : null}
            <div className="inline-flex flex-wrap rounded-lg border border-border bg-white p-0.5" role="group" aria-label="Filtrar por situação">
              {FILTROS.map((f) => (
                <button
                  key={f.value || "abertas"}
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
        <label className="relative block max-w-md">
          <span className="sr-only">Buscar conta</span>
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-light" />
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por descrição, fornecedor ou placa"
            className="min-h-10 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm"
          />
        </label>

        {isLoading ? (
          <div className="card p-4"><TableSkeleton rows={5} columns={4} /></div>
        ) : contas.length === 0 ? (
          <EmptyState
            icon={<Icon name="checkCircle" className="h-5 w-5" />}
            title={situacao || fornecedor || busca ? "Nada com esses filtros" : "Nenhuma conta em aberto"}
            description="Lance boletos, parcelas e contas da empresa em Nova conta. Gastos marcados como pendentes em Manutenção e gastos também aparecem aqui."
          />
        ) : (
          <>
            {/* Celular: cartões, com o botão sempre à vista. */}
            <ul className="space-y-3 sm:hidden">
              {contas.map((c) => (
                <li key={c.id} className="card p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0"><Titulo c={c} /></div>
                    <span className="whitespace-nowrap text-base font-bold tabular-nums">{fmtMoney(c.valor)}</span>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-3">
                    <span className="text-xs">
                      <span className="tabular-nums text-text-secondary">{c.vencimento ? `Vence ${fmtDia(c.vencimento)}` : ""}</span>{" "}
                      <SituacaoBadge conta={c} />
                    </span>
                    {acao(c)}
                  </div>
                </li>
              ))}
            </ul>
            <div className="card hidden overflow-hidden sm:block">
              <DataTable fixed={false}>
                <DataTableHead>
                  <tr>
                    <DataTableTh>Conta</DataTableTh>
                    <DataTableTh>Vencimento</DataTableTh>
                    <DataTableTh align="right">Valor</DataTableTh>
                    <DataTableTh align="right"><span className="sr-only">Ações</span></DataTableTh>
                  </tr>
                </DataTableHead>
                <DataTableBody>
                  {contas.map((c) => (
                    <DataTableRow key={c.id}>
                      <DataTableTd className="min-w-[12rem]"><Titulo c={c} /></DataTableTd>
                      <DataTableTd className="whitespace-nowrap">
                        <span className="tabular-nums">{fmtDia(c.vencimento)}</span>
                        <span className="mt-0.5 block"><SituacaoBadge conta={c} /></span>
                      </DataTableTd>
                      <DataTableTd align="right" className="whitespace-nowrap font-semibold tabular-nums">{fmtMoney(c.valor)}</DataTableTd>
                      <DataTableTd align="right" className="whitespace-nowrap">{acao(c, true)}</DataTableTd>
                    </DataTableRow>
                  ))}
                </DataTableBody>
              </DataTable>
            </div>
          </>
        )}
      </div>

      <NovaContaModal isOpen={nova} onClose={() => setNova(false)} />
      <PagarContaModal conta={pagar} isOpen={Boolean(pagar)} onClose={() => setPagar(null)} />
    </PageLayout>
  );
}
