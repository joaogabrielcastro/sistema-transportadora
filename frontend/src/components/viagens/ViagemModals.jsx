import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import PropTypes from "prop-types";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, FormField, Modal } from "../ui";
import { apiFetch, parseApiError } from "../../lib/apiClient.js";
import { queryKeys } from "../../lib/queryKeys.js";
import { extractApiArray } from "../../utils/extractApiArray.js";
import { useToast } from "../ui/useToast.js";
import {
  despesaPayload,
  useViagemMutation,
  useViagemSugestoesQuery,
} from "../../hooks/queries/useViagensQueries.js";
import { fmtKm, fromLocalInput, hojeIso, toLocalInput } from "../../utils/viagens.js";
import { useAuth } from "../../context/AuthContext.jsx";
import { featureEnabled } from "../../utils/billing.js";
import { AvisoCaminhaoParado } from "../paradas/Paradas.jsx";
import AvisoVencimentos from "./AvisoVencimentos.jsx";
import { useCaminhaoByPlacaQuery } from "../../hooks/queries/useCaminhoesQuery.js";

/** Vencimento do frete só aparece com o módulo Fretes a receber (Gestão Total). */
function useFretesReceber() {
  const { user } = useAuth();
  return featureEnabled(user, "fretes_receber");
}

/** Os modais ficam em document.body: evita ficarem presos em painéis com blur/overflow. */
function Portal({ children }) {
  return createPortal(children, document.body);
}

function useOpcoesViagem(enabled) {
  const caminhoes = useQuery({
    queryKey: queryKeys.caminhoes.list({ page: 1, limit: 200, uso: "viagem" }),
    enabled,
    queryFn: async () => extractApiArray(await apiFetch({ method: "GET", url: "/caminhoes", params: { page: 1, limit: 200 } })),
  });
  const motoristas = useQuery({
    queryKey: queryKeys.motoristas.list({ ativo: true }),
    enabled,
    queryFn: async () => extractApiArray(await apiFetch({ method: "GET", url: "/motoristas", params: { ativo: true } })),
  });
  return {
    caminhoes: (caminhoes.data || []).filter((c) => c.tipo_veiculo !== "carreta"),
    motoristas: (motoristas.data || []).filter((m) => m.ativo !== false),
    loading: caminhoes.isLoading || motoristas.isLoading,
  };
}

function useTiposGasto(enabled = true) {
  return useQuery({
    queryKey: queryKeys.manutencaoMeta.tipos,
    enabled,
    queryFn: async () => extractApiArray(await apiFetch({ method: "GET", url: "/tipos-gastos" })),
  });
}

const cargaFreteVazio = {
  cliente_nome: "",
  carga_descricao: "",
  carga_peso_kg: "",
  valor_frete: "",
  frete_vencimento: "",
  comissao_pct: "",
  trechos: [],
};

const trechoVazio = (carregado, origem = "", destino = "") => ({
  origem,
  destino,
  carregado,
  cliente_nome: "",
  carga_descricao: "",
  carga_peso_kg: "",
  valor_frete: "",
});

/** Trechos vindos da API → formulário (números viram texto). */
function trechosDoServidor(list = []) {
  const t = (v) => (v == null ? "" : String(v));
  return list.map((x) => ({
    origem: x.origem || "",
    destino: x.destino || "",
    carregado: x.carregado !== false,
    cliente_nome: t(x.cliente_nome),
    carga_descricao: t(x.carga_descricao),
    carga_peso_kg: t(x.carga_peso_kg),
    valor_frete: t(x.valor_frete),
  }));
}

/** Trechos do formulário → API. Quem não vê valores não manda frete (a API mantém o gravado). */
function trechosPayload(list, financeiro) {
  const texto = (v) => String(v ?? "").trim() || null;
  const numero = (v) => (String(v ?? "").trim() === "" ? null : Number(v));
  return list.map((t) => ({
    origem: t.origem.trim(),
    destino: t.destino.trim(),
    carregado: Boolean(t.carregado),
    cliente_nome: t.carregado ? texto(t.cliente_nome) : null,
    carga_descricao: t.carregado ? texto(t.carga_descricao) : null,
    carga_peso_kg: t.carregado ? numero(t.carga_peso_kg) : null,
    ...(financeiro ? { valor_frete: t.carregado ? numero(t.valor_frete) : null } : {}),
  }));
}

/** Converte os campos de carga/frete do formulário para a API ("" vira null). */
function cargaFretePayload(form, financeiro, vencimento = false) {
  const texto = (v) => String(v ?? "").trim() || null;
  const numero = (v) => (String(v ?? "").trim() === "" ? null : Number(v));
  return {
    cliente_nome: texto(form.cliente_nome),
    carga_descricao: texto(form.carga_descricao),
    carga_peso_kg: numero(form.carga_peso_kg),
    // Quem não vê valores não informa frete (a API recusaria).
    ...(financeiro ? { valor_frete: numero(form.valor_frete) } : {}),
    ...(financeiro && vencimento ? { frete_vencimento: texto(form.frete_vencimento) } : {}),
  };
}

/** Cliente, o que está carregando, peso e valor do frete — usados na criação e na edição. */
function CargaFreteFields({ form, set, financeiro, enabled, vencimento = false, comissaoHelper, onUsarUltima, compacto = false }) {
  // No cadastro rápido, peso, comissão e vencimento ficam em "Mais detalhes"
  // (a comissão já vem da última viagem do motorista e o vencimento do prazo do cliente).
  const [maisAberto, setMaisAberto] = useState(false);
  const sugestoes = useViagemSugestoesQuery(enabled);
  const clientes = sugestoes.data?.clientes || [];
  const cargas = sugestoes.data?.cargas || [];
  const cadastro = sugestoes.data?.clientes_cadastro || [];
  const nomeCliente = String(form.cliente_nome ?? "").trim();
  const clienteCadastrado = nomeCliente
    ? cadastro.find((c) => c.nome.trim().toLowerCase() === nomeCliente.toLowerCase())
    : null;
  // Cliente cadastrado: sugere a carga e a rota da última viagem dele.
  // Só para um nome já conhecido (cadastro ou viagens anteriores), não a cada letra.
  const clienteConhecido =
    clienteCadastrado?.nome ||
    (nomeCliente ? clientes.find((c) => String(c).trim().toLowerCase() === nomeCliente.toLowerCase()) : null) ||
    null;
  const ultima = useQuery({
    queryKey: [...queryKeys.viagens.list({ cliente: clienteConhecido, limit: 1 }), "ultima"],
    enabled: Boolean(onUsarUltima && enabled && clienteConhecido),
    queryFn: async () => {
      const res = await apiFetch({ method: "GET", url: "/viagens", params: { cliente: clienteConhecido, limit: 1 } });
      return (res?.data?.items ?? extractApiArray(res))[0] || null;
    },
  });
  const ultimaViagem = onUsarUltima && clienteConhecido ? ultima.data : null;
  // Prazo do cliente: sugere o vencimento a partir da saída.
  let vencimentoSugerido = null;
  if (clienteCadastrado?.prazo_pagamento_dias != null && form.saida_em) {
    const d = new Date(form.saida_em);
    if (!Number.isNaN(d.getTime())) {
      d.setDate(d.getDate() + Number(clienteCadastrado.prazo_pagamento_dias));
      vencimentoSugerido = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }
  }
  return (
    <fieldset className="rounded-xl border border-border p-4">
      <legend className="px-1 text-sm font-semibold text-text-primary">Ida: carga e frete</legend>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          label="Cliente (opcional)"
          name="cliente_nome"
          value={form.cliente_nome}
          onChange={set("cliente_nome")}
          placeholder="Quem contratou o frete"
          list="viagem-clientes"
          autoComplete="off"
          maxLength={160}
          helperText={
            nomeCliente && sugestoes.isSuccess && !clienteCadastrado
              ? "Cliente novo: será cadastrado em Clientes."
              : undefined
          }
        />
        {ultimaViagem && (ultimaViagem.carga_descricao || ultimaViagem.destino) && (
          <p className="text-xs text-text-secondary sm:col-span-2 -mt-2">
            Última viagem deste cliente: {[ultimaViagem.carga_descricao, `${ultimaViagem.origem} → ${ultimaViagem.destino}`].filter(Boolean).join(" · ")}.{" "}
            <button type="button" className="font-medium text-primary hover:underline" onClick={() => onUsarUltima(ultimaViagem)}>
              Usar
            </button>
          </p>
        )}
        <FormField
          label="O que está carregando (opcional)"
          name="carga_descricao"
          value={form.carga_descricao}
          onChange={set("carga_descricao")}
          placeholder="Ex.: Soja a granel, 26 paletes de bebidas"
          list="viagem-cargas"
          autoComplete="off"
          maxLength={160}
        />
        {financeiro ? (
          <FormField
            label="Valor do frete (R$)"
            name="valor_frete"
            type="number"
            decimals={2}
            min={0}
            value={form.valor_frete}
            onChange={set("valor_frete")}
            placeholder="0,00"
            helperText="Frete da ida. O frete da volta vai nos trechos abaixo."
          />
        ) : null}
        {compacto && !maisAberto && !(form.carga_peso_kg || form.comissao_pct || form.frete_vencimento || vencimentoSugerido) ? (
          <p className="text-sm sm:col-span-2">
            <button type="button" className="font-medium text-primary hover:underline" onClick={() => setMaisAberto(true)}>
              + Mais detalhes
            </button>
            <span className="text-text-secondary"> (peso{financeiro ? ", comissão e vencimento do frete" : " da carga"})</span>
          </p>
        ) : (
          <>
        <FormField
          label="Peso da carga em kg (opcional)"
          name="carga_peso_kg"
          type="number"
          decimals={2}
          min={0}
          value={form.carga_peso_kg}
          onChange={set("carga_peso_kg")}
        />
        {financeiro ? (
          <FormField
            label="Comissão do motorista (%)"
            name="comissao_pct"
            type="number"
            decimals={2}
            min={0}
            max={100}
            value={form.comissao_pct}
            onChange={set("comissao_pct")}
            placeholder="Ex.: 14"
            helperText={
              comissaoHelper || "Sai do total dos fretes da viagem (ida + volta) e entra no lucro."
            }
          />
        ) : null}
        {financeiro && vencimento ? (
          <FormField
            label="Vencimento do frete (opcional)"
            name="frete_vencimento"
            type="date"
            value={form.frete_vencimento}
            onChange={set("frete_vencimento")}
            helperText="Quando o cliente deve pagar. Aparece em Fretes a receber."
          />
        ) : null}
        {financeiro && vencimento && vencimentoSugerido && vencimentoSugerido !== form.frete_vencimento ? (
          <p className="text-xs text-text-secondary sm:col-span-2">
            Prazo de {clienteCadastrado.nome}: {clienteCadastrado.prazo_pagamento_dias} dias.{" "}
            <button
              type="button"
              className="font-semibold text-secondary hover:underline"
              onClick={() => set("frete_vencimento")({ target: { value: vencimentoSugerido } })}
            >
              Usar vencimento {vencimentoSugerido.split("-").reverse().join("/")}
            </button>
          </p>
        ) : null}
          </>
        )}
      </div>
      <datalist id="viagem-clientes">
        {clientes.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <datalist id="viagem-cargas">
        {cargas.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
    </fieldset>
  );
}

CargaFreteFields.propTypes = {
  form: PropTypes.object.isRequired,
  set: PropTypes.func.isRequired,
  financeiro: PropTypes.bool,
  enabled: PropTypes.bool,
  vencimento: PropTypes.bool,
  comissaoHelper: PropTypes.string,
  onUsarUltima: PropTypes.func,
  compacto: PropTypes.bool,
};

/**
 * Trechos depois da ida: volta carregado, outra carga no caminho ou volta vazio.
 * Com eles a viagem mostra para onde o caminhão foi, com quanto peso e se voltou carregado.
 */
function TrechosFields({ form, setForm, financeiro }) {
  const trechos = form.trechos || [];
  const ultimoDestino = trechos.length ? trechos[trechos.length - 1].destino : form.destino;
  const update = (i, k, v) =>
    setForm((f) => ({ ...f, trechos: f.trechos.map((t, j) => (j === i ? { ...t, [k]: v } : t)) }));
  const add = (carregado) =>
    setForm((f) => ({
      ...f,
      trechos: [...(f.trechos || []), trechoVazio(carregado, ultimoDestino || "", carregado ? "" : f.origem || "")],
    }));
  const remove = (i) => setForm((f) => ({ ...f, trechos: f.trechos.filter((_, j) => j !== i) }));

  return (
    <fieldset className="rounded-xl border border-border p-4">
      <legend className="px-1 text-sm font-semibold text-text-primary">Volta e outros trechos</legend>
      <p className="mb-3 text-xs text-text-secondary">
        Registre a volta carregado (com o frete dela) ou a volta vazio. O lucro da viagem soma os fretes de todos os trechos.
      </p>
      <div className="space-y-3">
        {trechos.map((t, i) => (
          <div key={i} className="rounded-lg border border-border bg-slate-50/60 p-3" data-testid="viagem-trecho">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                Trecho {i + 2} · {t.carregado ? "carregado" : "vazio"}
              </span>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1.5 text-xs text-text-secondary">
                  <input
                    type="checkbox"
                    className="rounded border-border"
                    checked={!t.carregado}
                    onChange={(e) => update(i, "carregado", !e.target.checked)}
                  />
                  Rodou vazio
                </label>
                <button
                  type="button"
                  className="text-xs font-semibold text-red-600 hover:underline"
                  onClick={() => remove(i)}
                >
                  Remover
                </button>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Origem" name={`trecho_${i}_origem`} value={t.origem} onChange={(e) => update(i, "origem", e.target.value)} placeholder="Cidade - UF" maxLength={160} required />
              <FormField label="Destino" name={`trecho_${i}_destino`} value={t.destino} onChange={(e) => update(i, "destino", e.target.value)} placeholder="Cidade - UF" maxLength={160} required />
              {t.carregado ? (
                <>
                  <FormField label="Cliente (opcional)" name={`trecho_${i}_cliente`} value={t.cliente_nome} onChange={(e) => update(i, "cliente_nome", e.target.value)} list="viagem-clientes" autoComplete="off" maxLength={160} />
                  <FormField label="Carga (opcional)" name={`trecho_${i}_carga`} value={t.carga_descricao} onChange={(e) => update(i, "carga_descricao", e.target.value)} list="viagem-cargas" autoComplete="off" maxLength={160} />
                  <FormField label="Peso em kg (opcional)" name={`trecho_${i}_peso`} type="number" decimals={2} min={0} value={t.carga_peso_kg} onChange={(e) => update(i, "carga_peso_kg", e.target.value)} />
                  {financeiro ? (
                    <FormField label="Frete do trecho (R$)" name={`trecho_${i}_frete`} type="number" decimals={2} min={0} value={t.valor_frete} onChange={(e) => update(i, "valor_frete", e.target.value)} placeholder="0,00" />
                  ) : null}
                </>
              ) : null}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => add(true)}>
          + Volta carregado
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => add(false)}>
          + Volta vazio
        </Button>
      </div>
    </fieldset>
  );
}

TrechosFields.propTypes = {
  form: PropTypes.object.isRequired,
  setForm: PropTypes.func.isRequired,
  financeiro: PropTypes.bool,
};

function ModalActions({ onCancel, busy, submitLabel, disabled, danger }) {
  return (
    <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
        Cancelar
      </Button>
      <Button
        type="submit"
        loading={busy}
        disabled={disabled}
        className={danger ? "!bg-red-600 hover:!bg-red-700" : ""}
      >
        {submitLabel}
      </Button>
    </div>
  );
}

ModalActions.propTypes = {
  onCancel: PropTypes.func.isRequired,
  busy: PropTypes.bool,
  submitLabel: PropTypes.string.isRequired,
  disabled: PropTypes.bool,
  danger: PropTypes.bool,
};

/** Etapa 1: nova viagem (inicia na hora ou fica planejada). */
export function NovaViagemModal({ isOpen, onClose, onCreated, canStart, canFinanceiro, defaults = {} }) {
  const toast = useToast();
  const mutation = useViagemMutation();
  const { caminhoes, motoristas, loading } = useOpcoesViagem(isOpen);
  const vencimento = useFretesReceber();
  const blank = () => ({
    caminhao_id: defaults.caminhao_id ? String(defaults.caminhao_id) : "",
    motorista_id: "",
    saida_em: toLocalInput(),
    origem: "",
    destino: "",
    km_inicial: "",
    observacoes: "",
    ...cargaFreteVazio,
    iniciar: canStart,
  });
  const [form, setForm] = useState(blank);
  const [error, setError] = useState("");

  useEffect(() => {
    if (isOpen) {
      setForm(blank());
      setError("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const caminhao = caminhoes.find((c) => String(c.id) === String(form.caminhao_id));
  // Km inicial sugerido: o odômetro atual do caminhão.
  useEffect(() => {
    if (caminhao && form.km_inicial === "") {
      setForm((f) => ({ ...f, km_inicial: String(caminhao.km_atual ?? 0) }));
    }
  }, [caminhao, form.km_inicial]);

  // O motorista vinculado ao caminhão vem preenchido.
  useEffect(() => {
    if (caminhao?.motorista_id && !form.motorista_id) {
      setForm((f) => ({ ...f, motorista_id: String(caminhao.motorista_id) }));
    }
  }, [caminhao, form.motorista_id]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const kmAbaixo = caminhao && form.km_inicial !== "" && Number(form.km_inicial) < Number(caminhao.km_atual || 0);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    try {
      const data = await mutation.mutateAsync({
        method: "POST",
        url: "/viagens",
        data: {
          caminhao_id: Number(form.caminhao_id),
          motorista_id: Number(form.motorista_id),
          saida_em: fromLocalInput(form.saida_em),
          origem: form.origem.trim(),
          destino: form.destino.trim(),
          km_inicial: Number(form.km_inicial),
          observacoes: form.observacoes.trim() || null,
          ...cargaFretePayload(form, canFinanceiro, vencimento),
          ...(form.trechos.length ? { trechos: trechosPayload(form.trechos, canFinanceiro) } : {}),
          // Em branco: a API usa a comissão da última viagem do motorista.
          ...(canFinanceiro && String(form.comissao_pct).trim() !== "" ? { comissao_pct: Number(form.comissao_pct) } : {}),
          iniciar: Boolean(form.iniciar),
        },
      });
      toast.success(form.iniciar ? `Viagem nº ${data.numero} iniciada` : `Viagem nº ${data.numero} planejada`);
      onCreated?.(data);
      onClose();
    } catch (err) {
      setError((await parseApiError(err)).message);
    }
  };

  return (
    <Portal>
      <Modal isOpen={isOpen} onClose={mutation.isPending ? undefined : onClose} title="Nova viagem" size="lg">
        <form onSubmit={submit} className="space-y-4">
          {error ? <Alert type="error" message={error} /> : null}
          <AvisoCaminhaoParado caminhaoId={form.caminhao_id} ativo={isOpen} />
          <AvisoVencimentos
            caminhao={caminhao}
            motorista={motoristas.find((m) => String(m.id) === String(form.motorista_id))}
            ativo={isOpen}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Caminhão"
              name="caminhao_id"
              type="searchable"
              value={form.caminhao_id}
              onChange={set("caminhao_id")}
              options={caminhoes.map((c) => ({
                value: String(c.id),
                label: [c.placa, c.modelo || c.marca].filter(Boolean).join(" · "),
              }))}
              placeholder={loading ? "Carregando…" : "Placa ou modelo"}
              required
            />
            <FormField
              label="Motorista responsável"
              name="motorista_id"
              type="searchable"
              value={form.motorista_id}
              onChange={set("motorista_id")}
              options={motoristas.map((m) => ({ value: String(m.id), label: m.nome }))}
              placeholder={loading ? "Carregando…" : "Nome do motorista"}
              helperText={!loading && motoristas.length === 0 ? "Cadastre motoristas em Frota → Motoristas." : undefined}
              required
            />
            <FormField label="Origem" name="origem" value={form.origem} onChange={set("origem")} placeholder="Cidade - UF ou local" maxLength={160} required />
            <FormField label="Destino" name="destino" value={form.destino} onChange={set("destino")} placeholder="Cidade - UF ou cliente" maxLength={160} required />
            <FormField label="Data e hora de saída" name="saida_em" type="datetime-local" value={form.saida_em} onChange={set("saida_em")} required />
            <FormField
              label="Km inicial"
              name="km_inicial"
              type="number"
              min={0}
              value={form.km_inicial}
              onChange={set("km_inicial")}
              helperText={
                kmAbaixo
                  ? `Abaixo do odômetro cadastrado (${fmtKm(caminhao.km_atual)}). Confira antes de salvar.`
                  : caminhao
                    ? `Odômetro cadastrado: ${fmtKm(caminhao.km_atual)}`
                    : undefined
              }
              required
            />
          </div>
          <CargaFreteFields
            form={form}
            set={set}
            financeiro={Boolean(canFinanceiro)}
            enabled={isOpen}
            vencimento={vencimento}
            comissaoHelper="Em branco, usa a comissão da última viagem do motorista."
            compacto
            onUsarUltima={(u) =>
              setForm((f) => ({
                ...f,
                origem: f.origem || u.origem || "",
                destino: f.destino || u.destino || "",
                carga_descricao: u.carga_descricao || f.carga_descricao,
              }))
            }
          />
          <TrechosFields form={form} setForm={setForm} financeiro={Boolean(canFinanceiro)} />
          <FormField
            label="Observações (opcional)"
            name="observacoes"
            type="textarea"
            rows={2}
            value={form.observacoes}
            onChange={set("observacoes")}
            maxLength={2000}
          />
          {canStart ? (
            <label className="flex items-start gap-2 text-sm text-text-secondary">
              <input
                type="checkbox"
                className="mt-0.5 rounded border-border"
                checked={form.iniciar}
                onChange={(e) => setForm((f) => ({ ...f, iniciar: e.target.checked }))}
              />
              <span>
                <b className="text-text-primary">Iniciar agora</b> — a viagem fica <i>em andamento</i>. Desmarque para só
                planejar e iniciar depois.
              </span>
            </label>
          ) : (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-text-secondary">
              A viagem será salva como <b>planejada</b>. Quem tem permissão de iniciar viagens dá a saída.
            </p>
          )}
          <ModalActions
            onCancel={onClose}
            busy={mutation.isPending}
            submitLabel={form.iniciar ? "Iniciar viagem" : "Salvar planejada"}
            disabled={!form.caminhao_id || !form.motorista_id}
          />
        </form>
      </Modal>
    </Portal>
  );
}

NovaViagemModal.propTypes = {
  isOpen: PropTypes.bool,
  onClose: PropTypes.func.isRequired,
  onCreated: PropTypes.func,
  canStart: PropTypes.bool,
  canFinanceiro: PropTypes.bool,
  defaults: PropTypes.object,
};

/** Etapa 3: encerramento. */
export function EncerrarViagemModal({ viagem, isOpen, onClose }) {
  const toast = useToast();
  const mutation = useViagemMutation();
  const [form, setForm] = useState({ chegada_em: toLocalInput(), km_final: "", observacoes_encerramento: "", ocorrencias: "" });
  const [error, setError] = useState("");
  useEffect(() => {
    if (isOpen) {
      setForm({ chegada_em: toLocalInput(), km_final: "", observacoes_encerramento: "", ocorrencias: "" });
      setError("");
    }
  }, [isOpen]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const km = form.km_final === "" ? null : Number(form.km_final) - Number(viagem?.km_inicial || 0);
  // Km final sugerido: o km atual do caminhão (o rastreador atualiza sozinho),
  // quando já passou do km de saída.
  const { data: caminhaoAtual } = useCaminhaoByPlacaQuery(isOpen ? viagem?.caminhao?.placa : null);
  const kmSugerido = Number(caminhaoAtual?.km_atual || 0) > Number(viagem?.km_inicial || 0) ? Number(caminhaoAtual.km_atual) : null;
  useEffect(() => {
    if (isOpen && kmSugerido != null) {
      setForm((f) => (f.km_final === "" ? { ...f, km_final: String(kmSugerido) } : f));
    }
  }, [isOpen, kmSugerido]);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    try {
      await mutation.mutateAsync({
        method: "POST",
        url: `/viagens/${viagem.id}/encerrar`,
        data: {
          chegada_em: fromLocalInput(form.chegada_em),
          km_final: Number(form.km_final),
          observacoes_encerramento: form.observacoes_encerramento.trim() || null,
          ocorrencias: form.ocorrencias.trim() || null,
        },
      });
      toast.success(`Viagem nº ${viagem.numero} finalizada`);
      onClose();
    } catch (err) {
      setError((await parseApiError(err)).message);
    }
  };

  if (!viagem) return null;
  return (
    <Portal>
      <Modal isOpen={isOpen} onClose={mutation.isPending ? undefined : onClose} title={`Encerrar viagem nº ${viagem.numero}`} size="lg">
        <form onSubmit={submit} className="space-y-4">
          {error ? <Alert type="error" message={error} /> : null}
          <p className="text-sm text-text-secondary">
            {viagem.caminhao?.placa} · {viagem.origem} → {viagem.destino} · saída com {fmtKm(viagem.km_inicial)}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Data e hora de chegada" name="chegada_em" type="datetime-local" value={form.chegada_em} onChange={set("chegada_em")} required />
            <FormField
              label="Km final"
              name="km_final"
              type="number"
              min={Number(viagem.km_inicial || 0)}
              value={form.km_final}
              onChange={set("km_final")}
              helperText={
                km == null
                  ? `Mínimo ${fmtKm(viagem.km_inicial)}`
                  : km < 0
                    ? "Menor que o km inicial"
                    : `Percorrido: ${fmtKm(km)}${kmSugerido != null && Number(form.km_final) === kmSugerido ? " · km atual do caminhão" : ""}`
              }
              error={km != null && km < 0 ? "Km final menor que o inicial" : undefined}
              required
            />
          </div>
          <FormField
            label="Ocorrências (opcional)"
            name="ocorrencias"
            type="textarea"
            rows={2}
            value={form.ocorrencias}
            onChange={set("ocorrencias")}
            placeholder="Avaria, atraso, multa, acidente, carga recusada…"
            helperText="Viagens com ocorrência aparecem destacadas no painel."
            maxLength={2000}
          />
          <FormField
            label="Observações sobre a viagem (opcional)"
            name="observacoes_encerramento"
            type="textarea"
            rows={2}
            value={form.observacoes_encerramento}
            onChange={set("observacoes_encerramento")}
            maxLength={2000}
          />
          <ModalActions onCancel={onClose} busy={mutation.isPending} submitLabel="Encerrar viagem" disabled={form.km_final === "" || (km != null && km < 0)} />
        </form>
      </Modal>
    </Portal>
  );
}

EncerrarViagemModal.propTypes = { viagem: PropTypes.object, isOpen: PropTypes.bool, onClose: PropTypes.func.isRequired };

/** Edição dos dados da viagem (campos conforme a situação). */
export function EditarViagemModal({ viagem, isOpen, onClose }) {
  const toast = useToast();
  const mutation = useViagemMutation();
  const { motoristas, caminhoes } = useOpcoesViagem(isOpen);
  const vencimento = useFretesReceber();
  const initial = useMemo(
    () =>
      viagem
        ? {
            caminhao_id: String(viagem.caminhao?.id ?? ""),
            motorista_id: String(viagem.motorista?.id ?? ""),
            origem: viagem.origem || "",
            destino: viagem.destino || "",
            saida_em: toLocalInput(viagem.saida_em),
            km_inicial: String(viagem.km_inicial ?? ""),
            observacoes: viagem.observacoes || "",
            chegada_em: viagem.chegada_em ? toLocalInput(viagem.chegada_em) : "",
            km_final: viagem.km_final != null ? String(viagem.km_final) : "",
            ocorrencias: viagem.ocorrencias || "",
            observacoes_encerramento: viagem.observacoes_encerramento || "",
            cliente_nome: viagem.cliente_nome || "",
            carga_descricao: viagem.carga_descricao || "",
            carga_peso_kg: viagem.carga_peso_kg != null ? String(viagem.carga_peso_kg) : "",
            valor_frete: viagem.valor_frete != null ? String(viagem.valor_frete) : "",
            frete_vencimento: viagem.frete_vencimento || "",
            comissao_pct: viagem.comissao_pct != null ? String(viagem.comissao_pct) : "",
            trechos: trechosDoServidor(viagem.trechos),
            motivo: "",
          }
        : null,
    [viagem],
  );
  const [form, setForm] = useState(initial);
  const [error, setError] = useState("");
  useEffect(() => {
    if (isOpen) {
      setForm(initial);
      setError("");
    }
  }, [isOpen, initial]);
  if (!viagem || !form) return null;
  const finalizada = viagem.status === "finalizada";
  const planejada = viagem.status === "planejada";
  const financeiro = Boolean(viagem.financeiro_visivel);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    const body = {};
    const put = (k, v, orig) => {
      if (String(v ?? "") !== String(orig ?? "")) body[k] = v;
    };
    if (planejada) put("caminhao_id", Number(form.caminhao_id), viagem.caminhao?.id);
    put("motorista_id", Number(form.motorista_id), viagem.motorista?.id);
    put("origem", form.origem.trim(), viagem.origem);
    put("destino", form.destino.trim(), viagem.destino);
    if (fromLocalInput(form.saida_em) !== toIsoMinute(viagem.saida_em)) body.saida_em = fromLocalInput(form.saida_em);
    put("km_inicial", Number(form.km_inicial), viagem.km_inicial);
    put("observacoes", form.observacoes.trim() || null, viagem.observacoes);
    const cf = cargaFretePayload(form, financeiro, vencimento);
    for (const [k, v] of Object.entries(cf)) put(k, v, viagem[k]);
    if (financeiro) {
      const pct = String(form.comissao_pct).trim() === "" ? null : Number(form.comissao_pct);
      if ((pct ?? null) !== (viagem.comissao_pct ?? null)) body.comissao_pct = pct;
    }
    const trechosNovos = trechosPayload(form.trechos, financeiro);
    const trechosAntes = trechosPayload(trechosDoServidor(viagem.trechos), financeiro);
    if (JSON.stringify(trechosNovos) !== JSON.stringify(trechosAntes)) body.trechos = trechosNovos;
    if (finalizada) {
      if (fromLocalInput(form.chegada_em) !== toIsoMinute(viagem.chegada_em)) body.chegada_em = fromLocalInput(form.chegada_em);
      put("km_final", Number(form.km_final), viagem.km_final);
      put("ocorrencias", form.ocorrencias.trim() || null, viagem.ocorrencias);
      put("observacoes_encerramento", form.observacoes_encerramento.trim() || null, viagem.observacoes_encerramento);
    }
    if (!Object.keys(body).length) {
      onClose();
      return;
    }
    if (form.motivo.trim()) body.motivo = form.motivo.trim();
    else if (finalizada && Object.keys(body).some((k) => k !== "frete_vencimento")) {
      setError("Informe o motivo para alterar uma viagem já finalizada.");
      return;
    }
    try {
      await mutation.mutateAsync({ method: "PATCH", url: `/viagens/${viagem.id}`, data: body });
      toast.success("Viagem atualizada");
      onClose();
    } catch (err) {
      setError((await parseApiError(err)).message);
    }
  };

  return (
    <Portal>
      <Modal isOpen={isOpen} onClose={mutation.isPending ? undefined : onClose} title={`Editar viagem nº ${viagem.numero}`} size="lg">
        <form onSubmit={submit} className="space-y-4">
          {error ? <Alert type="error" message={error} /> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            {planejada ? (
              <FormField
                label="Caminhão"
                name="caminhao_id"
                type="searchable"
                value={form.caminhao_id}
                onChange={set("caminhao_id")}
                options={caminhoes.map((c) => ({ value: String(c.id), label: c.placa }))}
                required
              />
            ) : null}
            <FormField
              label="Motorista responsável"
              name="motorista_id"
              type="searchable"
              value={form.motorista_id}
              onChange={set("motorista_id")}
              options={[
                ...motoristas.map((m) => ({ value: String(m.id), label: m.nome })),
                ...(viagem.motorista?.id && !motoristas.some((m) => m.id === viagem.motorista.id)
                  ? [{ value: String(viagem.motorista.id), label: viagem.motorista.nome }]
                  : []),
              ]}
              required
            />
            <FormField label="Origem" name="origem" value={form.origem} onChange={set("origem")} maxLength={160} required />
            <FormField label="Destino" name="destino" value={form.destino} onChange={set("destino")} maxLength={160} required />
            <FormField label="Saída" name="saida_em" type="datetime-local" value={form.saida_em} onChange={set("saida_em")} required />
            <FormField label="Km inicial" name="km_inicial" type="number" min={0} value={form.km_inicial} onChange={set("km_inicial")} required />
            {finalizada ? (
              <>
                <FormField label="Chegada" name="chegada_em" type="datetime-local" value={form.chegada_em} onChange={set("chegada_em")} required />
                <FormField label="Km final" name="km_final" type="number" min={0} value={form.km_final} onChange={set("km_final")} required />
              </>
            ) : null}
          </div>
          <CargaFreteFields form={form} set={set} financeiro={financeiro} enabled={isOpen} vencimento={vencimento} />
          <TrechosFields form={form} setForm={setForm} financeiro={financeiro} />
          <FormField label="Observações" name="observacoes" type="textarea" rows={2} value={form.observacoes} onChange={set("observacoes")} maxLength={2000} />
          {finalizada ? (
            <>
              <FormField label="Ocorrências" name="ocorrencias" type="textarea" rows={2} value={form.ocorrencias} onChange={set("ocorrencias")} maxLength={2000} />
              <FormField
                label="Observações do encerramento"
                name="observacoes_encerramento"
                type="textarea"
                rows={2}
                value={form.observacoes_encerramento}
                onChange={set("observacoes_encerramento")}
                maxLength={2000}
              />
            </>
          ) : null}
          <FormField
            label={finalizada ? "Motivo da alteração (só o vencimento do frete não precisa)" : "Motivo da alteração (opcional)"}
            name="motivo"
            value={form.motivo}
            onChange={set("motivo")}
            helperText="Fica registrado no histórico da viagem."
            maxLength={500}
          />
          <ModalActions onCancel={onClose} busy={mutation.isPending} submitLabel="Salvar alterações" />
        </form>
      </Modal>
    </Portal>
  );
}

EditarViagemModal.propTypes = { viagem: PropTypes.object, isOpen: PropTypes.bool, onClose: PropTypes.func.isRequired };

function toIsoMinute(iso) {
  if (!iso) return null;
  return fromLocalInput(toLocalInput(iso));
}

/** Etapa 2: despesa (registrar ou editar). */
export function DespesaModal({ viagem, despesa, isOpen, onClose, financeiroVisivel }) {
  const toast = useToast();
  const mutation = useViagemMutation();
  const tipos = useTiposGasto(isOpen);
  const editing = Boolean(despesa);
  const initial = () => ({
    tipo_gasto_id: despesa?.tipo_gasto_id ? String(despesa.tipo_gasto_id) : "",
    descricao: despesa?.descricao || "",
    valor: despesa?.valor != null ? String(despesa.valor) : "",
    registrado_em: toLocalInput(despesa?.registrado_em || new Date()),
    quantidade_combustivel: despesa?.quantidade_combustivel != null ? String(despesa.quantidade_combustivel) : "",
    km_registro: despesa?.km_registro != null ? String(despesa.km_registro) : "",
    motivo: "",
  });
  const [form, setForm] = useState(initial);
  const [file, setFile] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (isOpen) {
      setForm(initial());
      setFile(null);
      setError("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, despesa]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const tipoNome = (tipos.data || []).find((t) => String(t.id) === form.tipo_gasto_id)?.nome_tipo || "";
  const isCombustivel = /combust/i.test(tipoNome);
  // Sem acesso financeiro, quem edita não vê o valor atual: só troca se digitar um novo.
  const valorOculto = editing && despesa?.valor == null;

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    const values = { ...form, registrado_em: fromLocalInput(form.registrado_em) };
    if (!isCombustivel) values.quantidade_combustivel = "";
    try {
      const { data, headers } = despesaPayload(values, file);
      if (editing && valorOculto && !form.valor) {
        if (data instanceof FormData) data.delete("valor");
        else delete data.valor;
      }
      await mutation.mutateAsync({
        method: editing ? "PATCH" : "POST",
        url: editing ? `/viagens/${viagem.id}/despesas/${despesa.id}` : `/viagens/${viagem.id}/despesas`,
        data,
        headers,
      });
      toast.success(editing ? "Despesa atualizada" : "Despesa registrada");
      onClose();
    } catch (err) {
      setError((await parseApiError(err)).message);
    }
  };

  if (!viagem) return null;
  return (
    <Portal>
      <Modal
        isOpen={isOpen}
        onClose={mutation.isPending ? undefined : onClose}
        title={editing ? "Editar despesa" : `Registrar despesa — viagem nº ${viagem.numero}`}
        size="lg"
      >
        <form onSubmit={submit} className="space-y-4">
          {error ? <Alert type="error" message={error} /> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Categoria"
              name="tipo_gasto_id"
              type="select"
              value={form.tipo_gasto_id}
              onChange={set("tipo_gasto_id")}
              options={(tipos.data || []).map((t) => ({ value: String(t.id), label: t.nome_tipo }))}
              placeholder={tipos.isLoading ? "Carregando…" : "Selecione"}
              required
            />
            <FormField
              label="Valor (R$)"
              name="valor"
              type="number"
              decimals={2}
              min={0}
              value={form.valor}
              onChange={set("valor")}
              placeholder={valorOculto ? "Valor oculto — digite para trocar" : "0,00"}
              helperText={!financeiroVisivel && !editing ? "Depois de salvo, o valor só aparece para quem tem acesso financeiro." : undefined}
              required={!valorOculto}
            />
            <FormField label="Data e hora" name="registrado_em" type="datetime-local" value={form.registrado_em} onChange={set("registrado_em")} required />
            {isCombustivel ? (
              <FormField
                label="Litros (opcional)"
                name="quantidade_combustivel"
                type="number"
                decimals={2}
                min={0}
                value={form.quantidade_combustivel}
                onChange={set("quantidade_combustivel")}
              />
            ) : null}
            <FormField
              label="Km no lançamento (opcional)"
              name="km_registro"
              type="number"
              min={0}
              value={form.km_registro}
              onChange={set("km_registro")}
              helperText="Se maior, atualiza o odômetro do caminhão."
            />
          </div>
          <FormField
            label="Descrição"
            name="descricao"
            value={form.descricao}
            onChange={set("descricao")}
            placeholder="Ex.: Diesel S10 posto BR-116, pedágio Régis Bittencourt"
            maxLength={500}
            required
          />
          <div>
            <label htmlFor="comprovante" className="mb-1.5 block text-sm font-medium text-text-primary">
              Comprovante {editing && despesa?.tem_comprovante ? "(enviar outro substitui o atual)" : "(opcional)"}
            </label>
            <input
              id="comprovante"
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/*"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="block w-full text-sm text-text-secondary file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-text-primary hover:file:bg-slate-200"
            />
            <p className="mt-1 text-xs text-text-light">PDF ou foto (JPG, PNG, WEBP), até 10 MB.</p>
            {file && file.size > 10 * 1024 * 1024 ? (
              <p className="mt-1 text-xs text-red-700">Arquivo maior que 10 MB.</p>
            ) : null}
          </div>
          {editing ? (
            <FormField
              label="Motivo da alteração (opcional)"
              name="motivo"
              value={form.motivo}
              onChange={set("motivo")}
              helperText="Fica registrado no histórico da viagem."
              maxLength={500}
            />
          ) : null}
          <ModalActions
            onCancel={onClose}
            busy={mutation.isPending}
            submitLabel={editing ? "Salvar despesa" : "Registrar despesa"}
            disabled={Boolean(file && file.size > 10 * 1024 * 1024)}
          />
        </form>
      </Modal>
    </Portal>
  );
}

DespesaModal.propTypes = {
  viagem: PropTypes.object,
  despesa: PropTypes.object,
  isOpen: PropTypes.bool,
  onClose: PropTypes.func.isRequired,
  financeiroVisivel: PropTypes.bool,
};

/** Ação que exige motivo (cancelar viagem, excluir despesa). */
export function MotivoModal({ isOpen, onClose, title, description, confirmLabel, request, successMessage, onDone }) {
  const toast = useToast();
  const mutation = useViagemMutation();
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (isOpen) {
      setMotivo("");
      setError("");
    }
  }, [isOpen]);
  const submit = async (e) => {
    e.preventDefault();
    setError("");
    try {
      await mutation.mutateAsync({ ...request, data: { motivo: motivo.trim() } });
      toast.success(successMessage);
      onClose();
      onDone?.();
    } catch (err) {
      setError((await parseApiError(err)).message);
    }
  };
  return (
    <Portal>
      <Modal isOpen={isOpen} onClose={mutation.isPending ? undefined : onClose} title={title} size="md">
        <form onSubmit={submit} className="space-y-4">
          {error ? <Alert type="error" message={error} /> : null}
          <p className="text-sm text-text-secondary">{description}</p>
          <FormField
            label="Motivo"
            name="motivo"
            type="textarea"
            rows={2}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            maxLength={500}
            required
          />
          <ModalActions onCancel={onClose} busy={mutation.isPending} submitLabel={confirmLabel} disabled={motivo.trim().length < 3} danger />
        </form>
      </Modal>
    </Portal>
  );
}

MotivoModal.propTypes = {
  isOpen: PropTypes.bool,
  onClose: PropTypes.func.isRequired,
  title: PropTypes.string.isRequired,
  description: PropTypes.node,
  confirmLabel: PropTypes.string.isRequired,
  request: PropTypes.object,
  successMessage: PropTypes.string,
  onDone: PropTypes.func,
};

/** Exclusão da viagem inteira (com as despesas), com motivo para a auditoria. */
export function ExcluirViagemModal({ viagem, isOpen, onClose, onDone }) {
  if (!viagem) return null;
  const qtd = viagem.qtd_despesas;
  return (
    <MotivoModal
      isOpen={isOpen}
      onClose={onClose}
      onDone={onDone}
      title={`Excluir viagem nº ${viagem.numero}`}
      description={
        <>
          A viagem {viagem.caminhao?.placa ? `do ${viagem.caminhao.placa} ` : ""}({viagem.origem} → {viagem.destino}) será
          apagada{qtd ? <> junto com <b>{qtd} despesa{qtd === 1 ? "" : "s"}</b>, que também saem de Manutenção e gastos</> : null}.
          Não dá para desfazer. Para só interromper uma viagem, use Cancelar.
        </>
      }
      confirmLabel="Excluir viagem"
      request={{ method: "DELETE", url: `/viagens/${viagem.id}` }}
      successMessage={`Viagem nº ${viagem.numero} excluída`}
    />
  );
}

ExcluirViagemModal.propTypes = {
  viagem: PropTypes.object,
  isOpen: PropTypes.bool,
  onClose: PropTypes.func.isRequired,
  onDone: PropTypes.func,
};

/** Registra o recebimento do frete (data em que o cliente pagou). */
export function RecebimentoFreteModal({ viagem, isOpen, onClose }) {
  const toast = useToast();
  const mutation = useViagemMutation();
  const [data, setData] = useState(hojeIso());
  const [error, setError] = useState("");
  useEffect(() => {
    if (isOpen) {
      setData(hojeIso());
      setError("");
    }
  }, [isOpen]);
  if (!viagem) return null;
  const submit = async (e) => {
    e.preventDefault();
    setError("");
    try {
      // Cobrança de um trecho de volta (Fretes a receber traz trecho_id) ou da ida.
      const url = viagem.trecho_id
        ? `/viagens/${viagem.id}/trechos/${viagem.trecho_id}/recebimento`
        : `/viagens/${viagem.id}/recebimento`;
      await mutation.mutateAsync({ method: "POST", url, data: { recebido_em: data } });
      toast.success("Frete marcado como recebido");
      onClose();
    } catch (err) {
      setError((await parseApiError(err)).message);
    }
  };
  const valor = viagem.valor_frete != null
    ? Number(viagem.valor_frete).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    : "—";
  return (
    <Portal>
      <Modal isOpen={isOpen} onClose={mutation.isPending ? undefined : onClose} title={viagem.trecho_id ? `Receber frete da volta · viagem nº ${viagem.numero}` : `Receber frete da viagem nº ${viagem.numero}`} size="md">
        <form onSubmit={submit} className="space-y-4">
          {error ? <Alert type="error" message={error} /> : null}
          <p className="text-sm text-text-secondary">
            {viagem.trecho_id ? `${viagem.origem} → ${viagem.destino} · ` : ""}
            {viagem.cliente_nome ? `${viagem.cliente_nome} · ` : ""}
            <span className="font-semibold tabular-nums text-text-primary">{valor}</span>
          </p>
          <FormField
            label="Data do recebimento"
            name="recebido_em"
            type="date"
            value={data}
            max={hojeIso()}
            onChange={(e) => setData(e.target.value)}
            required
          />
          <ModalActions onCancel={onClose} busy={mutation.isPending} submitLabel="Marcar como recebido" disabled={!data} />
        </form>
      </Modal>
    </Portal>
  );
}

RecebimentoFreteModal.propTypes = { viagem: PropTypes.object, isOpen: PropTypes.bool, onClose: PropTypes.func.isRequired };
