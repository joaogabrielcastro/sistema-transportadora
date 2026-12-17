import React, { useState, useMemo, useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { useApiMutation, useManutencaoGastosQueries } from "../hooks";
import { useToast } from "../components/ui/useToast.js";
import ConfirmModal from "../components/ConfirmModal";
import RegistroDetailModal from "../components/RegistroDetailModal.jsx";
import RegistroEditModal from "../components/RegistroEditModal.jsx";
import Pagination from "../components/Pagination.jsx";
import { formatCaminhaoOptions } from "../utils/caminhaoOptions.js";
import { FIELD_LIMITS } from "../utils/fieldLimits.js";
import {
  Card,
  Button,
  FormField,
  Alert,
  PageHeader,
  DataTable,
  DataTableHead,
  DataTableBody,
  DataTableRow,
  DataTableTh,
  DataTableTd,
  TableRowActions,
  StatusBadge,
  StatCard,
} from "../components/ui";
import Icon from "../components/ui/Icon.jsx";
import PageLayout from "../components/layout/PageLayout.jsx";
import EmptyState from "../components/EmptyState.jsx";
import { TableSkeleton } from "../components/Skeleton.jsx";
import { isCombustivelTipo, tiposGastosFinanceiros, classifyTipoGastoById } from "../utils/tipoGastoUtils.js";
import {
  defaultStatusForKind,
  payloadControleGasto,
  STATUS_PAGAMENTO_LABEL,
} from "../utils/gastoDetalhes.js";
import GastoDetalhesFields from "../components/gasto/GastoDetalhesFields.jsx";
import CombustivelXmlImport from "../components/gasto/CombustivelXmlImport.jsx";
import ImportarAbastecimentos from "../components/gasto/ImportarAbastecimentos.jsx";
import { formatCurrency, formatDate } from "../utils/formatters.js";
import { useAuth } from "../context/AuthContext.jsx";
import { apiFetch, parseApiError } from "../lib/apiClient.js";
import { extractApiArray } from "../utils/extractApiArray.js";
import { featureEnabled } from "../utils/billing.js";
import { PERMISSIONS, userHasPermission } from "../utils/permissions.js";
import { useDebouncedValue } from "../hooks/useDebouncedValue.js";
import ViagemAbertaAviso from "../components/viagens/ViagemAbertaAviso.jsx";
import { ParadaNaManutencao } from "../components/paradas/Paradas.jsx";
import { useParadaMutation } from "../hooks/queries/useParadasQueries.js";
import { hojeBrasilia } from "../utils/vencimentos.js";

/** Intervalo sugerido para óleo / lubrificação (km e meses). */
const OLEO_INTERVALO_KM = 10000;
const OLEO_INTERVALO_MESES = 6;

function isOleoOuLubrificacao(nome) {
  const n = String(nome || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return /\boleo\b|\boléo\b|lubrific|graxa/.test(n) || n.includes("oleo");
}

function addMonthsYmd(ymd, months) {
  const m = String(ymd || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "";
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  d.setMonth(d.getMonth() + months);
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${mo}-${day}`;
}

const tipoToModal = (registro) => ({
  ...registro,
  tipo: registro.tipo_registro === "Manutenção" ? "manutencao" : "gasto",
});

function formatBRL(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function parseKm(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.trunc(value) : null;
  }
  const n = parseInt(String(value).replace(/\D/g, ""), 10);
  return Number.isFinite(n) ? n : null;
}

function valorFromProduto(produto, qtdRaw) {
  const unit = Number(produto?.preco_custo);
  const qty = Number(String(qtdRaw ?? "1").replace(",", ".")) || 1;
  if (!Number.isFinite(unit) || unit < 0) return null;
  return (unit * qty).toFixed(2);
}

const FormSection = ({ step, title, children }) => (
  <section className="rounded-lg border border-border bg-white p-4">
    <div className="mb-3 flex items-center gap-2">
      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-semibold text-white">
        {step}
      </span>
      <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {children}
    </div>
  </section>
);

const RegistroForm = ({
  form,
  caminhoes,
  tiposGastos,
  itensChecklist = [],
  produtosEstoque = [],
  onSearchProdutos,
  motoristas = [],
  showEstoque = false,
  onChange,
  onControleChange,
  onCaminhaoChange,
  onTipoChange,
  onSubmit,
  onSugerirProxima,
  onXmlImported,
  loading,
  onClose,
}) => {
  const isManutencao = form.tipo === "manutencao";
  const isCombustivel =
    form.tipo === "gasto" && isCombustivelTipo(form.tipo_id, tiposGastos);

  const caminhoesList = Array.isArray(caminhoes) ? caminhoes : [];

  const caminhaoSelecionado = caminhoesList.find(
    (c) => c.id === parseInt(form.caminhao_id, 10),
  );

  const showLembreteOleo = isOleoOuLubrificacao(form.nome_item);

  const caminhaoOptions = formatCaminhaoOptions(caminhoesList, {
    includeKm: true,
  });

  const tipoGastoOptions = tiposGastosFinanceiros(
    Array.isArray(tiposGastos) ? tiposGastos : [],
  ).map((t) => ({
    value: t.id,
    label: t.nome_tipo,
  }));

  const itemManutencaoOptions = (Array.isArray(itensChecklist) ? itensChecklist : []).map(
    (item) => ({
      value: item.nome_item,
      label: item.nome_item,
    }),
  );

  const produtoOptions = (Array.isArray(produtosEstoque) ? produtosEstoque : [])
    .filter((p) => Number(p.saldo) > 0)
    .map((p) => {
      const preco = formatBRL(p.preco_custo);
      const neste =
        Number(p.saldo_caminhao) > 0
          ? ` · neste caminhão ${Number(p.saldo_caminhao)}`
          : "";
      return {
        value: String(p.id),
        label: `${p.descricao}${p.codigo ? ` (${p.codigo})` : ""} — saldo ${Number(p.saldo)}${neste}${preco ? ` · ${preco}` : ""}`,
        searchText: [p.codigo, p.descricao].filter(Boolean).join(" "),
      };
    });

  const produtoSelecionado = produtosEstoque.find(
    (p) => String(p.id) === String(form.produto_id),
  );

  const campoEstoque = showEstoque ? (
    <FormSection step={form.tipo === "gasto" && form.tipo_id ? 4 : 3} title="Estoque (opcional)">
      <FormField
        label="Usar do estoque"
        type="typeahead"
        name="produto_id"
        value={form.produto_id || ""}
        onChange={onChange}
        options={produtoOptions}
        onQueryChange={onSearchProdutos}
        allowEmpty
        emptyLabel="Não usar estoque"
        placeholder={
          form.caminhao_id
            ? "Peças deste caminhão aparecem primeiro…"
            : "Selecione o caminhão para priorizar as peças da nota…"
        }
        helperText={
          produtoOptions.length
            ? "Ao cadastrar, dá baixa no estoque e preenche o valor com o preço da NF-e."
            : "Nenhuma peça em estoque. Importe a NF-e em Notas e estoque."
        }
        className="mb-0 sm:col-span-2"
      />
      {form.produto_id && (
        <FormField
          label="Qtd. do estoque"
          type="number"
          name="quantidade_estoque"
          value={form.quantidade_estoque || "1"}
          onChange={onChange}
          step="0.0001"
          min="0.0001"
          required
          helperText={
            produtoSelecionado
              ? `Saldo geral: ${Number(produtoSelecionado.saldo)} ${produtoSelecionado.unidade || ""}${
                  Number(produtoSelecionado.saldo_caminhao) > 0
                    ? ` · deste caminhão: ${Number(produtoSelecionado.saldo_caminhao)}`
                    : ""
                }${
                  formatBRL(produtoSelecionado.preco_custo)
                    ? ` · ${formatBRL(produtoSelecionado.preco_custo)} / un.`
                    : ""
                }`
              : ""
          }
          className="mb-0"
        />
      )}
    </FormSection>
  ) : null;

  const TIPOS_REGISTRO = [
    { value: "gasto", titulo: "Gasto", desc: "Combustível, pedágio, multa, peças avulsas…" },
    { value: "manutencao", titulo: "Manutenção", desc: "Oficina, peças, troca de óleo, revisão" },
  ];
  const campoTipo = (
    <fieldset className="sm:col-span-2 lg:col-span-3">
      <legend className="mb-1.5 block text-sm font-medium text-text-primary">O que você vai lançar?</legend>
      <div role="radiogroup" aria-label="O que você vai lançar?" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {TIPOS_REGISTRO.map((t) => {
          const ativo = form.tipo === t.value;
          return (
            <button
              key={t.value}
              type="button"
              role="radio"
              aria-checked={ativo}
              onClick={() => onTipoChange({ target: { name: "tipo", value: t.value } })}
              className={`rounded-lg border px-3 py-2.5 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-secondary ${
                ativo
                  ? "border-secondary bg-secondary/5 ring-1 ring-secondary"
                  : "border-border bg-white hover:border-secondary/50"
              }`}
            >
              <span className="block text-sm font-semibold text-text-primary">{t.titulo}</span>
              <span className="block text-xs text-text-secondary">{t.desc}</span>
            </button>
          );
        })}
      </div>
      {isManutencao ? (
        <p className="mt-1.5 text-xs text-text-secondary">Inclui lembrete da próxima troca.</p>
      ) : null}
    </fieldset>
  );

  const campoCaminhao = (
    <FormField
      label="Caminhão"
      type="typeahead"
      name="caminhao_id"
      value={form.caminhao_id}
      onChange={onCaminhaoChange}
      required
      placeholder="Digite placa, modelo ou tipo..."
      options={caminhaoOptions}
      helperText={
        caminhaoSelecionado
          ? `KM atual: ${caminhaoSelecionado.km_atual?.toLocaleString("pt-BR")}`
          : ""
      }
      className="mb-0"
    />
  );

  const campoKm = (
    <FormField
      label={isCombustivel ? "KM do painel no abastecimento" : "Quilometragem (KM)"}
      type="number"
      name="km_registro"
      value={form.km_registro}
      onChange={onChange}
      min="0"
      placeholder="KM atual do caminhão"
      helperText={
        isCombustivel
          ? String(form.km_registro ?? "").trim() === ""
            ? "Sem o km, este abastecimento não entra no consumo (km/l) nem no diesel das viagens."
            : "Confira com o painel: é ele que calcula o consumo e o diesel de cada viagem."
          : undefined
      }
      className="mb-0"
    />
  );

  const campoData = (
    <FormField
      label="Data"
      type="date"
      name="data"
      value={form.data}
      onChange={onChange}
      required
      max={hojeBrasilia()}
      className="mb-0"
    />
  );

  const campoValor = (
    <FormField
      label="Valor (R$)"
      type="number"
      name="valor"
      value={form.valor}
      onChange={onChange}
      step="0.01"
      min="0"
      required
      placeholder="0,00"
      icon={<span className="text-gray-500 font-semibold">R$</span>}
      className="mb-0"
    />
  );

  return (
    <Card
      title="Novo lançamento"
      subtitle="Gasto financeiro ou serviço de manutenção. Campos com * são obrigatórios."
      action={
        onClose ? (
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Fechar formulário de lançamento">
            Fechar
          </Button>
        ) : null
      }
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {campoTipo}
        {isManutencao ? (
          <>
            <FormSection step={1} title="Caminhão, KM e data">
              {campoCaminhao}
              {campoKm}
              {campoData}
            </FormSection>

            <FormSection step={2} title="Serviço e oficina">
              <FormField
                label="Serviço realizado"
                type="typeahead"
                name="nome_item"
                value={form.nome_item}
                onChange={onChange}
                required
                options={itemManutencaoOptions}
                allowEmpty
                placeholder="Ex.: Troca de óleo, filtros, pastilhas..."
                helperText="Escolha um item já usado ou digite um novo serviço."
                className="mb-0 sm:col-span-2"
                maxLength={FIELD_LIMITS.NOME_ITEM}
                allowCustom
              />
              <FormField
                label="Oficina"
                name="oficina"
                value={form.oficina}
                onChange={onChange}
                placeholder="Nome da oficina"
                className="mb-0"
                maxLength={FIELD_LIMITS.OFICINA}
              />
              {!form.id && (
                <ParadaNaManutencao
                  caminhaoId={form.caminhao_id}
                  acao={form.parada_acao}
                  onChange={(patch) => onControleChange?.(patch)}
                />
              )}
            </FormSection>

            {campoEstoque}

            <FormSection step={showEstoque ? 4 : 3} title="Valor">
              {campoValor}
            </FormSection>

            <section className="rounded-lg border border-border bg-slate-50 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-semibold text-white">
                    {showEstoque ? 5 : 4}
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold text-text-primary">
                      Próxima manutenção e observações
                    </h3>
                    <p className="text-xs text-text-light">
                      {showLembreteOleo
                        ? `Detectamos óleo/lubrificação — sugestão: +${OLEO_INTERVALO_KM.toLocaleString("pt-BR")} km ou +${OLEO_INTERVALO_MESES} meses`
                        : "Opcional. Quando chegar perto do KM ou da data, aparece em Alertas."}
                    </p>
                  </div>
                </div>
                {onSugerirProxima && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={onSugerirProxima}
                  >
                    Sugerir próxima troca
                  </Button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  label="Próxima troca (KM)"
                  type="number"
                  name="proxima_km"
                  value={form.proxima_km ?? ""}
                  onChange={onChange}
                  min="0"
                  placeholder="Ex.: 1400000"
                  className="mb-0"
                />
                <FormField
                  label="Próxima troca (data)"
                  type="date"
                  name="proxima_data"
                  value={form.proxima_data ?? ""}
                  onChange={onChange}
                  className="mb-0"
                />
                <FormField
                  label="Observação"
                  type="textarea"
                  name="observacao"
                  value={form.observacao}
                  onChange={onChange}
                  rows={3}
                  placeholder="Detalhes adicionais sobre o registro..."
                  maxLength={FIELD_LIMITS.OBSERVACAO}
                  className="mb-0 sm:col-span-2"
                />
              </div>
            </section>
          </>
        ) : (
          <>
            <FormSection step={1} title="Caminhão, KM e data">
              {campoCaminhao}
              <ViagemAbertaAviso caminhaoId={form.caminhao_id} />
              {campoKm}
              {campoData}
            </FormSection>

            <FormSection step={2} title="Tipo e valor">
              <FormField
                label="Tipo de Gasto"
                type="select"
                name="tipo_id"
                value={form.tipo_id}
                onChange={onChange}
                required
                options={tipoGastoOptions}
                helperText='Serviços de oficina (óleo, freios) use "Manutenção" acima.'
                className="mb-0"
              />
              {campoValor}
              {isCombustivel && (
                <FormField
                  label="Quantidade (Litros)"
                  type="number"
                  name="quantidade_combustivel"
                  value={form.quantidade_combustivel}
                  onChange={onChange}
                  step="0.0001"
                  min="0"
                  required
                  placeholder="0,0000"
                  helperText="Até 4 casas após a vírgula — igual à NF-e do posto."
                  className="mb-0"
                />
              )}
            </FormSection>

            {isCombustivel && (
              <CombustivelXmlImport
                caminhoes={caminhoesList}
                defaultCaminhaoId={form.caminhao_id}
                disabled={loading}
                onImported={onXmlImported}
              />
            )}

            {form.tipo_id && (
              <FormSection step={3} title="Controle e detalhes">
                <div className="sm:col-span-2 lg:col-span-3">
                  <GastoDetalhesFields
                    tipoId={form.tipo_id}
                    tiposGastos={tiposGastos}
                    motoristas={motoristas}
                    motoristaId={form.motorista_id}
                    statusPagamento={form.status_pagamento}
                    dataVencimento={form.data_vencimento}
                    empresa={form.empresa}
                    detalhes={form.detalhes || {}}
                    onChange={onControleChange}
                  />
                </div>
              </FormSection>
            )}

            {campoEstoque}

            <FormSection
              step={showEstoque ? (form.tipo_id ? 5 : 4) : form.tipo_id ? 4 : 3}
              title="Observações"
            >
              <FormField
                label="Observação"
                type="textarea"
                name="observacao"
                value={form.observacao}
                onChange={onChange}
                rows={3}
                placeholder="Detalhes adicionais sobre o registro..."
                className="mb-0 sm:col-span-2 lg:col-span-3"
                maxLength={FIELD_LIMITS.OBSERVACAO}
              />
            </FormSection>
          </>
        )}

        <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
          <Button type="submit" loading={loading}>
            Cadastrar Registro
          </Button>
        </div>
      </form>
    </Card>
  );
};

const HistoricoRegistros = ({
  registros,
  summary,
  onDelete,
  onVerDetalhes,
  onEditar,
  canWrite = true,
  filtroPlaca,
  onFiltroChange,
  filtroDataInicio,
  onFiltroDataInicioChange,
  filtroDataFim,
  onFiltroDataFimChange,
  filtroTipo,
  onFiltroTipoChange,
  pagination,
  onPageChange,
  onLimparFiltros,
}) => {
  const hasFiltros = Boolean(
    filtroPlaca || filtroDataInicio || filtroDataFim || (filtroTipo && filtroTipo !== "todos"),
  );
  const registrosFormatados = useMemo(() => {
    return registros.map((registro) => ({
      ...registro,
      valorFormatado:
        registro.valor !== "N/A"
          ? new Intl.NumberFormat("pt-BR", {
              style: "currency",
              currency: "BRL",
            }).format(registro.valor)
          : "N/A",
      dataFormatada: registro.data ? formatDate(registro.data) : "N/A",
      kmFormatado:
        registro.km_registro !== "N/A" && !isNaN(parseInt(registro.km_registro))
          ? parseInt(registro.km_registro).toLocaleString("pt-BR")
          : "N/A",
    }));
  }, [registros]);

  return (
    <Card className="overflow-hidden" noPadding>
      <div className="border-b border-border px-4 py-4 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-text-primary">
            Histórico de lançamentos
          </h2>
          {hasFiltros ? (
            <Button variant="ghost" size="xs" onClick={onLimparFiltros}>
              Limpar filtros
            </Button>
          ) : null}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <FormField
            label="Placa"
            name="filtro_placa"
            placeholder="Ex.: ABC1D23"
            value={filtroPlaca}
            onChange={onFiltroChange}
            className="col-span-2 mb-0 lg:col-span-1"
          />
          <FormField
            label="De"
            type="date"
            name="filtro_data_inicio"
            value={filtroDataInicio}
            onChange={onFiltroDataInicioChange}
            className="mb-0"
          />
          <FormField
            label="Até"
            type="date"
            name="filtro_data_fim"
            value={filtroDataFim}
            onChange={onFiltroDataFimChange}
            className="mb-0"
          />
          <FormField
            label="Tipo"
            type="select"
            name="filtro_tipo"
            value={filtroTipo}
            onChange={onFiltroTipoChange}
            options={[
              { value: "todos", label: "Todos" },
              { value: "gasto", label: "Só gastos" },
              { value: "manutencao", label: "Só manutenções" },
            ]}
            className="col-span-2 mb-0 lg:col-span-1"
          />
        </div>
      </div>

      {registrosFormatados.length === 0 ? (
        <div className="p-6">
          <EmptyState
            title={
              hasFiltros
                ? "Nenhum registro encontrado"
                : "Você ainda não possui gastos ou manutenções."
            }
            description={
              filtroPlaca
                ? `Não há registros para a placa "${filtroPlaca}" com os filtros atuais.`
                : hasFiltros
                  ? "Nenhum lançamento corresponde aos filtros atuais."
                  : canWrite
                    ? "Use “Novo lançamento” para registrar o primeiro gasto ou manutenção."
                    : "Quando a equipe lançar gastos e manutenções, eles aparecerão aqui."
            }
            action={
              hasFiltros ? (
                <Button variant="outline" onClick={onLimparFiltros}>
                  Limpar filtros
                </Button>
              ) : null
            }
            dashed
          />
        </div>
      ) : (
        <>
          <div className="md:hidden divide-y divide-border">
            {registrosFormatados.map((registro) => (
              <div
                key={`${registro.tipo_registro}-${registro.id}-m`}
                className="px-4 py-3 flex gap-3 items-start"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      status={registro.tipo_registro}
                      type="record"
                    />
                    <span className="font-semibold text-text-primary text-sm">
                      {registro.placa || "N/A"}
                    </span>
                    <span className="text-xs text-text-secondary">
                      {registro.dataFormatada}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-text-primary line-clamp-1">
                    {registro.nome_tipo || "N/A"}
                  </p>
                  <div className="flex flex-wrap gap-x-3 text-xs text-text-secondary">
                    <span className="font-semibold text-text-primary">
                      {registro.valorFormatado}
                    </span>
                    <span>KM {registro.kmFormatado}</span>
                    {registro.status_pagamento && (
                      <span>
                        {STATUS_PAGAMENTO_LABEL[registro.status_pagamento] ||
                          registro.status_pagamento}
                      </span>
                    )}
                  </div>
                </div>
                <TableRowActions
                  onEdit={canWrite ? () => onEditar(registro) : undefined}
                  onView={() => onVerDetalhes(registro)}
                  onDelete={
                    canWrite
                      ? () => onDelete(registro.tipo_registro, registro.id)
                      : undefined
                  }
                />
              </div>
            ))}
          </div>

          <DataTable className="hidden md:block">
            <DataTableHead>
              <tr>
                <DataTableTh width="12%">Tipo</DataTableTh>
                <DataTableTh width="10%">Caminhão</DataTableTh>
                <DataTableTh width="33%">Descrição</DataTableTh>
                <DataTableTh width="10%">Data</DataTableTh>
                <DataTableTh width="11%" align="right">
                  Valor
                </DataTableTh>
                <DataTableTh width="10%" align="right">
                  KM
                </DataTableTh>
                <DataTableTh width="14%" align="right">
                  Ações
                </DataTableTh>
              </tr>
            </DataTableHead>
            <DataTableBody>
              {registrosFormatados.map((registro) => {
                const subtexto = [
                  registro.observacao,
                  registro.oficina && registro.oficina !== "N/A"
                    ? `Oficina: ${registro.oficina}`
                    : null,
                  registro.motoristas?.nome
                    ? `Motorista: ${registro.motoristas.nome}`
                    : null,
                  registro.status_pagamento
                    ? STATUS_PAGAMENTO_LABEL[registro.status_pagamento] ||
                      registro.status_pagamento
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ");

                return (
                  <DataTableRow key={`${registro.tipo_registro}-${registro.id}`}>
                    <DataTableTd className="whitespace-nowrap">
                      <StatusBadge
                      status={registro.tipo_registro}
                      type="record"
                    />
                    </DataTableTd>
                    <DataTableTd className="font-semibold whitespace-nowrap">
                      {registro.placa || "N/A"}
                    </DataTableTd>
                    <DataTableTd truncate title={subtexto || registro.nome_tipo}>
                      <div className="font-medium line-clamp-1">
                        {registro.nome_tipo || "N/A"}
                      </div>
                      {subtexto && (
                        <div className="text-xs text-text-secondary line-clamp-1 mt-0.5">
                          {subtexto}
                        </div>
                      )}
                    </DataTableTd>
                    <DataTableTd className="text-text-secondary whitespace-nowrap">
                      {registro.dataFormatada}
                    </DataTableTd>
                    <DataTableTd align="right" className="font-semibold whitespace-nowrap">
                      {registro.valorFormatado}
                    </DataTableTd>
                    <DataTableTd align="right" className="text-text-secondary whitespace-nowrap tabular-nums">
                      {registro.kmFormatado}
                    </DataTableTd>
                    <DataTableTd align="right">
                      <TableRowActions
                        onEdit={canWrite ? () => onEditar(registro) : undefined}
                        onView={() => onVerDetalhes(registro)}
                        onDelete={
                          canWrite
                            ? () =>
                                onDelete(registro.tipo_registro, registro.id)
                            : undefined
                        }
                      />
                    </DataTableTd>
                  </DataTableRow>
                );
              })}
            </DataTableBody>
          </DataTable>
          {pagination && pagination.totalPages > 1 && (
            <div className="px-4 py-3 border-t border-border">
              <Pagination
                currentPage={pagination.currentPage}
                totalPages={pagination.totalPages}
                onPageChange={onPageChange}
              />
            </div>
          )}
        </>
      )}
    </Card>
  );
};

const ManutencaoGastos = () => {
  const { post, delete: del } = useApiMutation();
  const toast = useToast();
  const paradaMutation = useParadaMutation();

  // Depois de salvar a manutenção: abre ou libera a parada do caminhão.
  // Uma falha aqui não desfaz a manutenção já salva; só avisa.
  const aplicarParada = async (caminhaoId) => {
    try {
      if (form.parada_acao === "parar") {
        const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
        await paradaMutation.mutateAsync({
          method: "POST",
          url: "/paradas",
          data: {
            caminhao_id: caminhaoId,
            motivo: "oficina",
            descricao: String(form.nome_item || "").trim() || null,
            local: String(form.oficina || "").trim() || null,
            inicio: form.data && form.data < hoje ? `${form.data}T08:00:00-03:00` : new Date().toISOString(),
          },
        });
        toast.success("Caminhão marcado como parado na oficina.");
      } else if (form.parada_acao === "liberar" && form.parada_id) {
        await paradaMutation.mutateAsync({ method: "POST", url: `/paradas/${form.parada_id}/liberar`, data: {} });
        toast.success("Caminhão liberado.");
      }
    } catch (err) {
      toast.warning(`Manutenção salva, mas a situação do caminhão não mudou: ${(await parseApiError(err)).message}`);
    }
  };
  const { user } = useAuth();
  const canWrite = userHasPermission(user, PERMISSIONS.GASTOS_WRITE);
  const [searchParams, setSearchParams] = useSearchParams();

  const [currentPage, setCurrentPage] = useState(
    Math.max(1, Number(searchParams.get("pagina")) || 1),
  );
  const [filtroPlaca, setFiltroPlaca] = useState(searchParams.get("placa") || "");
  const debouncedPlaca = useDebouncedValue(filtroPlaca, 350);
  const [filtroDataInicio, setFiltroDataInicio] = useState(searchParams.get("inicio") || "");
  const [filtroDataFim, setFiltroDataFim] = useState(searchParams.get("fim") || "");
  const [filtroTipo, setFiltroTipo] = useState(searchParams.get("tipo") || "todos");
  const previousFilters = useRef(
    `${debouncedPlaca}|${filtroDataInicio}|${filtroDataFim}|${filtroTipo}`,
  );

  useEffect(() => {
    const signature = `${debouncedPlaca}|${filtroDataInicio}|${filtroDataFim}|${filtroTipo}`;
    if (previousFilters.current !== signature) {
      previousFilters.current = signature;
      setCurrentPage(1);
    }
  }, [debouncedPlaca, filtroDataInicio, filtroDataFim, filtroTipo]);

  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    const values = {
      placa: debouncedPlaca.trim(),
      inicio: filtroDataInicio,
      fim: filtroDataFim,
      tipo: filtroTipo === "todos" ? "" : filtroTipo,
      pagina: currentPage > 1 ? String(currentPage) : "",
    };
    Object.entries(values).forEach(([key, value]) => {
      if (value) next.set(key, value);
      else next.delete(key);
    });
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [currentPage, debouncedPlaca, filtroDataFim, filtroDataInicio, filtroTipo, searchParams, setSearchParams]);

  const {
    caminhoes,
    tiposGastos,
    itensChecklist,
    registros,
    pagination,
    summary,
    motoristas,
    isLoading: loading,
    refetch,
  } = useManutencaoGastosQueries({
    page: currentPage,
    limit: 20,
    placa: debouncedPlaca,
    dataInicio: filtroDataInicio,
    dataFim: filtroDataFim,
    tipo: filtroTipo,
  });

  const [formOpen, setFormOpen] = useState(() => Boolean(searchParams.get("novo")));
  const [importarOpen, setImportarOpen] = useState(false);
  const formRef = useRef(null);
  const [registroSelecionado, setRegistroSelecionado] = useState(null);
  const [registroEmEdicao, setRegistroEmEdicao] = useState(null);
  const [form, setForm] = useState({
    tipo: "gasto",
    caminhao_id: "",
    tipo_id: "",
    nome_item: "",
    valor: "",
    data: hojeBrasilia(),
    observacao: "",
    oficina: "",
    km_registro: "",
    quantidade_combustivel: "",
    proxima_km: "",
    proxima_data: "",
    produto_id: "",
    quantidade_estoque: "1",
    motorista_id: "",
    status_pagamento: "",
    data_vencimento: "",
    empresa: "",
    detalhes: {},
  });
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [produtosEstoque, setProdutosEstoque] = useState([]);
  const [buscaProdutoEstoque, setBuscaProdutoEstoque] = useState("");
  const debouncedBuscaProduto = useDebouncedValue(buscaProdutoEstoque, 300);
  const showEstoque = featureEnabled(user, "notas_estoque");

  useEffect(() => {
    if (!showEstoque) return undefined;
    let cancelled = false;
    const params = new URLSearchParams({ limit: "40", page: "1" });
    if (form.caminhao_id) params.set("caminhao_id", form.caminhao_id);
    const termo = debouncedBuscaProduto.trim();
    if (termo) params.set("termo", termo);
    (async () => {
      try {
        const res = await apiFetch({
          url: `/notas-fiscais/produtos?${params}`,
        });
        if (cancelled) return;
        const lista = extractApiArray(res);
        setProdutosEstoque((prev) => {
          const selected = prev.find(
            (p) => String(p.id) === String(form.produto_id),
          );
          if (selected && !lista.some((p) => p.id === selected.id)) {
            return [selected, ...lista];
          }
          return lista;
        });
      } catch {
        if (!cancelled) setProdutosEstoque([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showEstoque, form.caminhao_id, form.produto_id, debouncedBuscaProduto]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => {
      const next = { ...prev, [name]: value };
      if (
        name === "nome_item" &&
        isOleoOuLubrificacao(value) &&
        !prev.proxima_km &&
        !prev.proxima_data
      ) {
        const kmAtual = parseKm(prev.km_registro);
        if (Number.isFinite(kmAtual) && kmAtual > 0) {
          next.proxima_km = String(kmAtual + OLEO_INTERVALO_KM);
        }
        next.proxima_data =
          addMonthsYmd(prev.data, OLEO_INTERVALO_MESES) || prev.proxima_data;
      }
      if (name === "produto_id" || name === "quantidade_estoque") {
        const pid = name === "produto_id" ? value : next.produto_id;
        const qtd =
          name === "quantidade_estoque" ? value : next.quantidade_estoque;
        const produto = produtosEstoque.find(
          (p) => String(p.id) === String(pid),
        );
        const auto = valorFromProduto(produto, qtd);
        if (auto != null) next.valor = auto;
        if (
          name === "produto_id" &&
          produto &&
          prev.tipo === "manutencao" &&
          !String(prev.nome_item || "").trim()
        ) {
          next.nome_item = produto.descricao || "";
        }
      }
      if (name === "tipo_id") {
        const kind = classifyTipoGastoById(value, tiposGastos);
        next.detalhes = {};
        next.status_pagamento = defaultStatusForKind(kind);
      }
      return next;
    });
  };

  const handleCaminhaoChange = (e) => {
    const caminhaoId = e.target.value;
    const lista = Array.isArray(caminhoes) ? caminhoes : [];
    const caminhaoSelecionado = lista.find(
      (c) => c.id === parseInt(caminhaoId, 10),
    );

    setForm((prev) => ({
      ...prev,
      caminhao_id: caminhaoId,
      parada_acao: "",
      parada_id: null,
      km_registro: caminhaoSelecionado?.km_atual || "",
      motorista_id:
        prev.motorista_id ||
        (caminhaoSelecionado?.motorista_id
          ? String(caminhaoSelecionado.motorista_id)
          : ""),
    }));
  };

  const handleTipoChange = (e) => {
    const newTipo = e.target.value;
    setForm({
      tipo: newTipo,
      caminhao_id: form.caminhao_id,
      tipo_id: "",
      nome_item: "",
      valor: "",
      data: form.data,
      observacao: "",
      oficina: "",
      km_registro: form.km_registro,
      quantidade_combustivel: "",
      proxima_km: "",
      proxima_data: "",
      produto_id: "",
      quantidade_estoque: "1",
      motorista_id: form.motorista_id,
      status_pagamento: "",
      data_vencimento: "",
      empresa: form.empresa || "",
      detalhes: {},
    });
  };

  // Atalhos "Lançar gasto" / "Registrar manutenção" (?novo=gasto|manutencao).
  const novoParam = searchParams.get("novo");
  useEffect(() => {
    if (!novoParam) return;
    if (canWrite) {
      setFormOpen(true);
      if (novoParam === "gasto" || novoParam === "manutencao") {
        setForm((prev) => (prev.tipo === novoParam ? prev : { ...prev, tipo: novoParam, tipo_id: "", nome_item: "" }));
      }
      window.setTimeout(() => {
        formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    }
    const caminhaoParam = searchParams.get("caminhao");
    if (canWrite && caminhaoParam) setPrefillCaminhao(caminhaoParam);
    const next = new URLSearchParams(searchParams);
    next.delete("novo");
    next.delete("caminhao");
    setSearchParams(next, { replace: true });
  }, [novoParam, canWrite, searchParams, setSearchParams]);

  // Pré-seleciona o veículo quando o lançamento parte do detalhe do caminhão.
  const [prefillCaminhao, setPrefillCaminhao] = useState(null);
  useEffect(() => {
    if (!prefillCaminhao) return;
    const lista = Array.isArray(caminhoes) ? caminhoes : [];
    const alvo = lista.find((c) => String(c.id) === String(prefillCaminhao));
    if (!alvo) return;
    handleCaminhaoChange({ target: { value: String(alvo.id) } });
    setPrefillCaminhao(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillCaminhao, caminhoes]);

  const limparFiltros = () => {
    setFiltroPlaca("");
    setFiltroDataInicio("");
    setFiltroDataFim("");
    setFiltroTipo("todos");
  };

  const handleSugerirProxima = () => {
    const kmAtual = parseKm(form.km_registro);
    setForm((prev) => ({
      ...prev,
      proxima_km:
        Number.isFinite(kmAtual) && kmAtual > 0
          ? String(kmAtual + OLEO_INTERVALO_KM)
          : prev.proxima_km,
      proxima_data:
        addMonthsYmd(prev.data, OLEO_INTERVALO_MESES) || prev.proxima_data,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);

    try {
      const caminhaoId = parseInt(form.caminhao_id, 10);
      const newKm = parseKm(form.km_registro);

      if (!Number.isFinite(caminhaoId) || caminhaoId <= 0) {
        throw new Error("Selecione um caminhão.");
      }
      if (form.tipo === "gasto" && !form.tipo_id) {
        throw new Error("Selecione o tipo de gasto.");
      }
      if (form.tipo === "manutencao" && !String(form.nome_item || "").trim()) {
        throw new Error("Informe o item de manutenção.");
      }
      if (!form.valor || Number.isNaN(parseFloat(String(form.valor).replace(",", ".")))) {
        throw new Error("Informe um valor válido.");
      }
      if (!form.data) {
        throw new Error("Informe a data.");
      }

      if (form.tipo === "gasto") {
        const tipoGastoId = parseInt(form.tipo_id, 10);
        if (!Number.isFinite(tipoGastoId) || tipoGastoId <= 0) {
          throw new Error("Selecione o tipo de gasto.");
        }
        if (
          isCombustivelTipo(tipoGastoId, tiposGastos) &&
          !String(form.quantidade_combustivel || "").trim()
        ) {
          throw new Error("Informe a quantidade de combustível em litros.");
        }
        const payload = {
          caminhao_id: caminhaoId,
          tipo_gasto_id: tipoGastoId,
          valor: parseFloat(String(form.valor).replace(",", ".")),
          data_gasto: form.data,
          descricao: form.observacao,
          km_registro: newKm,
          quantidade_combustivel: form.quantidade_combustivel
            ? parseFloat(String(form.quantidade_combustivel).replace(",", "."))
            : null,
          ...payloadControleGasto(
            form,
            classifyTipoGastoById(tipoGastoId, tiposGastos),
          ),
        };
        if (form.produto_id) {
          payload.produto_id = parseInt(form.produto_id, 10);
          payload.quantidade_estoque = form.quantidade_estoque
            ? parseFloat(String(form.quantidade_estoque).replace(",", "."))
            : 1;
        }
        await post("/gastos", payload, { skipSuccessToast: true });
      } else {
        const payload = {
          caminhao_id: caminhaoId,
          nome_item: String(form.nome_item).trim(),
          data_manutencao: form.data,
          observacao: form.observacao,
          valor: parseFloat(String(form.valor).replace(",", ".")),
          oficina: form.oficina,
          km_manutencao: newKm,
          proxima_km: parseKm(form.proxima_km),
          proxima_data: form.proxima_data || null,
        };
        if (form.produto_id) {
          payload.produto_id = parseInt(form.produto_id, 10);
          payload.quantidade_estoque = form.quantidade_estoque
            ? parseFloat(String(form.quantidade_estoque).replace(",", "."))
            : 1;
        }
        await post("/checklist", payload, { skipSuccessToast: true });
        await aplicarParada(caminhaoId);
      }

      await refetch();
      toast.success("Registro cadastrado com sucesso.");

      // Resetar formulário
      setForm({
        tipo: "gasto",
        caminhao_id: "",
        tipo_id: "",
        nome_item: "",
        valor: "",
        data: hojeBrasilia(),
        observacao: "",
        oficina: "",
        km_registro: "",
        quantidade_combustivel: "",
        proxima_km: "",
        proxima_data: "",
        produto_id: "",
        quantidade_estoque: "1",
        motorista_id: "",
        status_pagamento: "",
        data_vencimento: "",
        empresa: "",
        detalhes: {},
      });
      if (showEstoque) {
        try {
          const res = await apiFetch({
            url: "/notas-fiscais/produtos?limit=40",
          });
          setProdutosEstoque(extractApiArray(res));
          setBuscaProdutoEstoque("");
        } catch {
          /* ignore */
        }
      }
    } catch (err) {
      console.error("Erro ao cadastrar registro:", err);
      toast.error(err.message || "Não foi possível salvar o registro.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditar = (registro) => {
    setRegistroEmEdicao(registro);
  };

  const handleDeleteClick = (tipo, id) => {
    setDeleteTarget({ tipo, id });
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;

    const { tipo, id } = deleteTarget;
    setDeleting(true);

    try {
      if (tipo === "Manutenção") {
        await del(`/checklist/${id}`, { skipSuccessToast: true });
      } else {
        await del(`/gastos/${id}`, { skipSuccessToast: true });
      }

      toast.success("Registro excluído com sucesso.");
      await refetch();
      setDeleteTarget(null);
    } catch (err) {
      console.error("Erro completo:", err);
      toast.error(err.message || "Não foi possível excluir o registro.");
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <PageLayout className="space-y-6">
        <PageHeader
          eyebrow="Operação"
          title="Manutenção e gastos"
          subtitle="Combustível, pedágio, multas, serviços de oficina e demais despesas da frota."
        />
        <Card>
          <TableSkeleton rows={8} columns={5} />
        </Card>
      </PageLayout>
    );
  }

  return (
    <PageLayout className="space-y-6">
      <PageHeader
        eyebrow="Operação"
        title="Manutenção e gastos"
        subtitle="Combustível, pedágio, multas, serviços de oficina e demais despesas da frota."
        actions={
          canWrite ? (
            <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => setImportarOpen(true)}
              icon={<Icon name="fuel" className="h-4 w-4" />}
            >
              Importar abastecimentos
            </Button>
            <Button
              variant={formOpen ? "outline" : "primary"}
              aria-expanded={formOpen}
              onClick={() => setFormOpen((v) => !v)}
              icon={<Icon name={formOpen ? "x" : "plus"} className="h-4 w-4" strokeWidth={2.25} />}
            >
              {formOpen ? "Fechar formulário" : "Novo lançamento"}
            </Button>
            </div>
          ) : null
        }
      />
      {canWrite && (
        <ImportarAbastecimentos
          isOpen={importarOpen}
          onClose={() => setImportarOpen(false)}
          onImported={() => refetch()}
        />
      )}

      {!canWrite && (
        <Alert
          type="info"
          title="Acesso somente leitura"
          message="Você pode consultar os lançamentos. Para cadastrar ou editar, peça a um administrador para alterar seu perfil."
        />
      )}

      <section aria-label="Totais do filtro atual" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard
          layout="compact"
          title="Lançamentos no filtro"
          value={Number(summary?.totalRegistros ?? pagination?.totalItems ?? registros.length ?? 0).toLocaleString("pt-BR")}
          hint={
            pagination?.totalPages > 1
              ? `Página ${pagination.currentPage} de ${pagination.totalPages}`
              : "Considera todos os registros do filtro"
          }
          color="slate"
          icon={<Icon name="receipt" />}
        />
        <StatCard
          layout="compact"
          title="Total em gastos"
          value={formatCurrency(summary?.totalGastos || 0)}
          hint="Combustível, pedágio, multas…"
          color="cyan"
          icon={<Icon name="fuel" />}
        />
        <StatCard
          layout="compact"
          title="Total em manutenções"
          value={formatCurrency(summary?.totalManutencoes || 0)}
          hint="Serviços de oficina"
          color="orange"
          icon={<Icon name="wrench" />}
        />
      </section>

      {canWrite && formOpen && (
        <div ref={formRef} className="scroll-mt-20">
          <RegistroForm
            form={form}
            caminhoes={caminhoes}
            tiposGastos={tiposGastos}
            itensChecklist={itensChecklist}
            produtosEstoque={produtosEstoque}
            onSearchProdutos={setBuscaProdutoEstoque}
            motoristas={motoristas}
            showEstoque={showEstoque}
            onChange={handleChange}
            onControleChange={(patch) =>
              setForm((prev) => ({ ...prev, ...patch }))
            }
            onCaminhaoChange={handleCaminhaoChange}
            onTipoChange={handleTipoChange}
            onSugerirProxima={handleSugerirProxima}
            onXmlImported={async () => {
              toast.success("Abastecimento lançado a partir do XML da NF-e.");
              await refetch();
            }}
            onSubmit={handleSubmit}
            loading={submitting}
            onClose={() => setFormOpen(false)}
          />
        </div>
      )}

      <HistoricoRegistros
        registros={registros}
        summary={summary}
        onDelete={handleDeleteClick}
        onEditar={handleEditar}
        onVerDetalhes={(registro) => setRegistroSelecionado(registro)}
        filtroPlaca={filtroPlaca}
        onFiltroChange={(e) => setFiltroPlaca(e.target.value)}
        filtroDataInicio={filtroDataInicio}
        onFiltroDataInicioChange={(e) => setFiltroDataInicio(e.target.value)}
        filtroDataFim={filtroDataFim}
        onFiltroDataFimChange={(e) => setFiltroDataFim(e.target.value)}
        filtroTipo={filtroTipo}
        onFiltroTipoChange={(e) => setFiltroTipo(e.target.value)}
        pagination={pagination}
        onPageChange={setCurrentPage}
        canWrite={canWrite}
        onLimparFiltros={limparFiltros}
      />

      {registroEmEdicao && (
        <RegistroEditModal
          registro={registroEmEdicao}
          tiposGastos={tiposGastos}
          motoristas={motoristas}
          onClose={() => setRegistroEmEdicao(null)}
          onSaved={async () => {
            toast.success("Registro atualizado com sucesso.");
            await refetch();
          }}
        />
      )}

      {registroSelecionado && (
        <RegistroDetailModal
          registro={tipoToModal(registroSelecionado)}
          onClose={() => setRegistroSelecionado(null)}
        />
      )}

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="Excluir registro"
        message="Tem certeza que deseja excluir este registro? Esta ação não pode ser desfeita."
        confirmText={deleting ? "Excluindo..." : "Excluir"}
        cancelText="Cancelar"
        warning
        loading={deleting}
      />
    </PageLayout>
  );
};

export default ManutencaoGastos;
