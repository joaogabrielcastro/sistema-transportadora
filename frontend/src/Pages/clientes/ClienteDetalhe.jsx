import React, { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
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
  Modal,
  PageHeader,
  StatCard,
} from "../../components/ui";
import Icon from "../../components/ui/Icon.jsx";
import { TableSkeleton } from "../../components/Skeleton.jsx";
import ClienteFormModal from "../../components/clientes/ClienteFormModal.jsx";
import { useClienteMutation, useClienteQuery } from "../../hooks/queries/useClientesQueries.js";
import { useAuth } from "../../context/AuthContext.jsx";
import { useToast } from "../../components/ui/useToast.js";
import { parseApiError } from "../../lib/apiClient.js";
import { featureEnabled } from "../../utils/billing.js";
import { PERMISSIONS, userHasPermission } from "../../utils/permissions.js";
import { FRETE_SITUACAO, VIAGEM_STATUS, fmtDia, fmtMoney } from "../../utils/viagens.js";
import { maskCpfCnpjInput, maskPhoneInput } from "../../utils/inputMasks.js";

function Dado({ label, children }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-text-light">{label}</dt>
      <dd className="mt-0.5 text-sm text-text-primary">{children || <span className="text-text-light">—</span>}</dd>
    </div>
  );
}

/** Ficha do cliente: cadastro, números e últimas viagens. */
export default function ClienteDetalhe() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const podeEditar = userHasPermission(user, PERMISSIONS.CLIENTES_WRITE);
  const fin = userHasPermission(user, PERMISSIONS.VIAGENS_FINANCEIRO);
  const temFretes = featureEnabled(user, "fretes_receber") && fin;
  const { data: c, isLoading, isError, error } = useClienteQuery(id);
  const mutation = useClienteMutation();
  const [editar, setEditar] = useState(false);
  const [excluir, setExcluir] = useState(false);
  const [erro, setErro] = useState("");

  const alternarAtivo = async () => {
    setErro("");
    try {
      await mutation.mutateAsync({ method: "PATCH", url: `/clientes/${c.id}`, data: { ativo: !c.ativo } });
      toast.success(c.ativo ? "Cliente desativado" : "Cliente reativado");
    } catch (err) {
      setErro((await parseApiError(err)).message);
    }
  };

  const confirmarExclusao = async () => {
    setErro("");
    try {
      await mutation.mutateAsync({ method: "DELETE", url: `/clientes/${c.id}` });
      toast.success("Cliente excluído");
      navigate("/clientes");
    } catch (err) {
      setExcluir(false);
      setErro((await parseApiError(err)).message);
    }
  };

  if (isError) {
    return (
      <PageLayout className="space-y-4">
        <Alert type="error" message={error?.response?.status === 404 ? "Cliente não encontrado." : "Não foi possível carregar o cliente."} />
        <Link to="/clientes" className="text-sm font-medium text-secondary hover:underline">Voltar para clientes</Link>
      </PageLayout>
    );
  }

  const viagens = c?.ultimas_viagens || [];
  const local = c ? [c.cidade, c.uf].filter(Boolean).join(" / ") : "";

  return (
    <PageLayout className="space-y-6">
      <Link to="/clientes" className="inline-flex items-center gap-1 text-sm font-medium text-text-secondary hover:text-text-primary">
        <Icon name="chevronLeft" className="h-4 w-4" /> Clientes
      </Link>
      <PageHeader
        title={isLoading ? "Carregando…" : c?.nome}
        subtitle={c ? [c.nome !== c.razao_social ? c.razao_social : null, c.cnpj_cpf ? maskCpfCnpjInput(c.cnpj_cpf) : "Sem CNPJ/CPF", c.ativo ? null : "Desativado"].filter(Boolean).join(" · ") : undefined}
        actions={
          c && podeEditar ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setEditar(true)}>
                <Icon name="pencil" className="h-4 w-4" /> Editar
              </Button>
              <Button variant="outline" onClick={alternarAtivo} loading={mutation.isPending && !excluir}>
                {c.ativo ? "Desativar" : "Reativar"}
              </Button>
              {c.viagens === 0 && c.ctes === 0 ? (
                <Button variant="outline" onClick={() => setExcluir(true)}>
                  <Icon name="trash" className="h-4 w-4" /> Excluir
                </Button>
              ) : null}
            </div>
          ) : null
        }
      />

      {erro ? <Alert type="error" message={erro} /> : null}
      {c && !c.cnpj_cpf ? (
        <Alert type="info" message="Sem CNPJ/CPF este cliente não aparece no CT-e. Edite o cadastro para completar." />
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard title="Viagens" value={c?.viagens ?? 0} icon={<Icon name="route" />} color="blue" loading={isLoading} hint={c?.ultima_viagem ? `Última em ${fmtDia(String(c.ultima_viagem).slice(0, 10))}` : undefined} />
        {fin ? <StatCard title="Frete total" value={fmtMoney(c?.frete_total ?? 0)} icon={<Icon name="money" />} color="green" loading={isLoading} /> : null}
        {fin ? <StatCard title="Em aberto" value={fmtMoney(c?.em_aberto ?? 0)} icon={<Icon name="calendar" />} color="orange" loading={isLoading} /> : null}
        {fin ? <StatCard title="Vencido" value={fmtMoney(c?.vencido ?? 0)} icon={<Icon name="alert" />} color="red" loading={isLoading} /> : null}
        {!fin ? <StatCard title="CT-e emitidos" value={c?.ctes ?? 0} icon={<Icon name="document" />} color="blue" loading={isLoading} /> : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Cadastro" className="lg:col-span-1">
          {isLoading ? (
            <TableSkeleton rows={4} columns={1} />
          ) : (
            <dl className="grid gap-4">
              <Dado label="Telefone">{c?.telefone ? maskPhoneInput(c.telefone) : null}</Dado>
              <Dado label="E-mail">{c?.email ? <a href={`mailto:${c.email}`} className="text-secondary hover:underline">{c.email}</a> : null}</Dado>
              <Dado label="Cidade">{local}</Dado>
              <Dado label="Endereço">{c?.endereco}</Dado>
              <Dado label="Prazo para pagar o frete">{c?.prazo_pagamento_dias != null ? `${c.prazo_pagamento_dias} dias` : null}</Dado>
              {fin ? <Dado label="CT-e emitidos">{String(c?.ctes ?? 0)}</Dado> : null}
              <Dado label="Observações">{c?.observacoes ? <span className="whitespace-pre-line">{c.observacoes}</span> : null}</Dado>
            </dl>
          )}
        </Card>

        <Card
          title="Últimas viagens"
          className="lg:col-span-2"
          action={temFretes && c?.em_aberto > 0 ? <Link to="/fretes-a-receber" className="text-sm font-medium text-secondary hover:underline">Fretes a receber</Link> : null}
          noPadding
        >
          {isLoading ? (
            <div className="p-4"><TableSkeleton rows={4} columns={4} /></div>
          ) : viagens.length === 0 ? (
            <p className="p-4 text-sm text-text-secondary">Nenhuma viagem para este cliente ainda.</p>
          ) : (
            <DataTable fixed={false}>
              <DataTableHead>
                <tr>
                  <DataTableTh>Viagem</DataTableTh>
                  <DataTableTh className="hidden sm:table-cell">Saída</DataTableTh>
                  {fin ? <DataTableTh align="right">Frete</DataTableTh> : <DataTableTh>Situação</DataTableTh>}
                </tr>
              </DataTableHead>
              <DataTableBody>
                {viagens.map((v) => {
                  const sit = FRETE_SITUACAO[v.frete_situacao];
                  return (
                    <DataTableRow key={v.id} onClick={() => navigate(`/viagens/${v.id}`)}>
                      <DataTableTd className="min-w-[10rem]">
                        <span className="font-mono font-semibold text-text-primary">{v.placa || `nº ${v.numero}`}</span>
                        <span className="block truncate text-xs text-text-secondary">
                          nº {v.numero} · {v.origem} → {v.destino}
                          {v.carga_descricao ? ` · ${v.carga_descricao}` : ""}
                        </span>
                      </DataTableTd>
                      <DataTableTd className="hidden whitespace-nowrap text-sm sm:table-cell">
                        {fmtDia(String(v.saida_em).slice(0, 10))}
                        <span className="block text-xs text-text-secondary">{VIAGEM_STATUS[v.status]?.label}</span>
                      </DataTableTd>
                      {fin ? (
                        <DataTableTd align="right" className="whitespace-nowrap">
                          <span className="tabular-nums font-medium">{v.valor_frete != null ? fmtMoney(v.valor_frete) : "—"}</span>
                          {sit ? <span className={`mt-0.5 ml-auto block w-fit rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${sit.cls}`}>{sit.label}</span> : null}
                        </DataTableTd>
                      ) : (
                        <DataTableTd className="text-sm">{VIAGEM_STATUS[v.status]?.label}</DataTableTd>
                      )}
                    </DataTableRow>
                  );
                })}
              </DataTableBody>
            </DataTable>
          )}
        </Card>
      </div>

      <ClienteFormModal isOpen={editar} onClose={() => setEditar(false)} cliente={c} />
      <Modal isOpen={excluir} onClose={() => setExcluir(false)} title="Excluir cliente" size="sm">
        <p className="text-sm text-text-secondary">O cadastro de <strong className="text-text-primary">{c?.nome}</strong> será apagado. Esta ação não pode ser desfeita.</p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={() => setExcluir(false)}>Cancelar</Button>
          <Button variant="danger" onClick={confirmarExclusao} loading={mutation.isPending}>Excluir</Button>
        </div>
      </Modal>
    </PageLayout>
  );
}
