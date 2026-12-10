import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import PageLayout from "../../components/layout/PageLayout.jsx";
import {
  Alert,
  Button,
  DataTable,
  DataTableBody,
  DataTableHead,
  DataTableRow,
  DataTableTd,
  DataTableTh,
  PageHeader,
} from "../../components/ui";
import Icon from "../../components/ui/Icon.jsx";
import EmptyState from "../../components/EmptyState.jsx";
import { TableSkeleton } from "../../components/Skeleton.jsx";
import ClienteFormModal from "../../components/clientes/ClienteFormModal.jsx";
import { useClientesQuery } from "../../hooks/queries/useClientesQueries.js";
import { useAuth } from "../../context/AuthContext.jsx";
import { PERMISSIONS, userHasPermission } from "../../utils/permissions.js";
import { fmtDia, fmtMoney } from "../../utils/viagens.js";
import { maskCpfCnpjInput } from "../../utils/inputMasks.js";

const FILTROS = [
  { value: "ativos", label: "Ativos" },
  { value: "inativos", label: "Desativados" },
  { value: "todos", label: "Todos" },
];

const local = (c) => [c.cidade, c.uf].filter(Boolean).join(" / ");

/** Cadastro de clientes: quem contrata o frete. */
export default function Clientes() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const podeEditar = userHasPermission(user, PERMISSIONS.CLIENTES_WRITE);
  const fin = userHasPermission(user, PERMISSIONS.VIAGENS_FINANCEIRO);
  const [busca, setBusca] = useState("");
  const [status, setStatus] = useState("ativos");
  const [novo, setNovo] = useState(false);
  const { data, isLoading, isError } = useClientesQuery({ q: busca.trim(), status });
  const clientes = Array.isArray(data) ? data : [];

  return (
    <PageLayout className="space-y-6">
      <PageHeader
        title="Clientes"
        subtitle="Quem contrata seus fretes: contato, prazo de pagamento, viagens e quanto cada um deve."
        actions={
          podeEditar ? (
            <Button onClick={() => setNovo(true)}>
              <Icon name="plus" className="h-4 w-4" /> Novo cliente
            </Button>
          ) : null
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <label className="relative block w-full sm:max-w-sm">
          <span className="sr-only">Buscar cliente</span>
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-light" />
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por nome, CNPJ ou cidade"
            className="min-h-10 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm focus:border-secondary focus:outline-none focus:ring-2 focus:ring-secondary/20"
          />
        </label>
        <div className="inline-flex rounded-lg border border-border bg-white p-0.5" role="group" aria-label="Filtrar clientes">
          {FILTROS.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={status === f.value}
              onClick={() => setStatus(f.value)}
              className={`min-h-8 rounded-md px-3 text-xs font-semibold ${status === f.value ? "bg-primary-dark text-white" : "text-text-secondary hover:bg-slate-50"}`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {isError ? <Alert type="error" message="Não foi possível carregar os clientes." /> : null}

      {isLoading ? (
        <div className="card p-4"><TableSkeleton rows={6} columns={5} /></div>
      ) : clientes.length === 0 ? (
        <EmptyState
          icon={<Icon name="users" className="h-5 w-5" />}
          title={busca || status !== "ativos" ? "Nenhum cliente encontrado" : "Nenhum cliente cadastrado"}
          description="Cadastre quem contrata seus fretes. Os nomes digitados nas viagens também viram cadastro automaticamente."
          action={podeEditar && !busca ? <Button onClick={() => setNovo(true)}>Cadastrar cliente</Button> : null}
        />
      ) : (
        <>
          <ul className="space-y-3 sm:hidden">
            {clientes.map((c) => (
              <li key={c.id}>
                <Link to={`/clientes/${c.id}`} className="card block p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="block truncate font-semibold text-text-primary">{c.nome}</span>
                      <span className="block truncate text-xs text-text-secondary">
                        {[c.cnpj_cpf ? maskCpfCnpjInput(c.cnpj_cpf) : null, local(c)].filter(Boolean).join(" · ") || "Sem CNPJ e cidade"}
                      </span>
                    </div>
                    {!c.ativo ? <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">Desativado</span> : null}
                  </div>
                  <div className="mt-3 flex items-center justify-between text-xs text-text-secondary">
                    <span>{c.viagens} {c.viagens === 1 ? "viagem" : "viagens"}</span>
                    {fin && c.em_aberto > 0 ? (
                      <span className={c.vencido > 0 ? "font-semibold text-red-700" : "font-medium text-text-primary"}>
                        {fmtMoney(c.em_aberto)} em aberto
                      </span>
                    ) : null}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          <div className="card hidden overflow-hidden sm:block">
            <DataTable fixed={false}>
              <DataTableHead>
                <tr>
                  <DataTableTh>Cliente</DataTableTh>
                  <DataTableTh className="hidden md:table-cell">Cidade</DataTableTh>
                  <DataTableTh align="right">Viagens</DataTableTh>
                  {fin ? <DataTableTh align="right">Frete total</DataTableTh> : null}
                  {fin ? <DataTableTh align="right">Em aberto</DataTableTh> : null}
                  <DataTableTh className="hidden lg:table-cell">Última viagem</DataTableTh>
                </tr>
              </DataTableHead>
              <DataTableBody>
                {clientes.map((c) => (
                  <DataTableRow key={c.id} onClick={() => navigate(`/clientes/${c.id}`)}>
                    <DataTableTd className="min-w-[12rem]">
                      <span className="font-semibold text-text-primary">{c.nome}</span>
                      {!c.ativo ? <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">Desativado</span> : null}
                      <span className="block text-xs text-text-secondary">
                        {c.cnpj_cpf ? maskCpfCnpjInput(c.cnpj_cpf) : "Sem CNPJ/CPF"}
                        {c.nome !== c.razao_social ? ` · ${c.razao_social}` : ""}
                      </span>
                    </DataTableTd>
                    <DataTableTd className="hidden text-sm md:table-cell">{local(c) || <span className="text-text-light">—</span>}</DataTableTd>
                    <DataTableTd align="right" className="tabular-nums">{c.viagens}</DataTableTd>
                    {fin ? <DataTableTd align="right" className="whitespace-nowrap tabular-nums">{c.frete_total ? fmtMoney(c.frete_total) : "—"}</DataTableTd> : null}
                    {fin ? (
                      <DataTableTd align="right" className="whitespace-nowrap tabular-nums">
                        {c.em_aberto > 0 ? (
                          <>
                            <span className="font-medium text-text-primary">{fmtMoney(c.em_aberto)}</span>
                            {c.vencido > 0 ? <span className="block text-xs font-semibold text-red-700">{fmtMoney(c.vencido)} vencido</span> : null}
                          </>
                        ) : (
                          <span className="text-text-light">—</span>
                        )}
                      </DataTableTd>
                    ) : null}
                    <DataTableTd className="hidden whitespace-nowrap text-sm text-text-secondary lg:table-cell">
                      {c.ultima_viagem ? fmtDia(String(c.ultima_viagem).slice(0, 10)) : "—"}
                    </DataTableTd>
                  </DataTableRow>
                ))}
              </DataTableBody>
            </DataTable>
          </div>
        </>
      )}

      <ClienteFormModal isOpen={novo} onClose={() => setNovo(false)} onSaved={(c) => c?.id && navigate(`/clientes/${c.id}`)} />
    </PageLayout>
  );
}
