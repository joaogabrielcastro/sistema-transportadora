import React, { useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { Alert, Button, Card, FormField, SearchableSelect } from "../ui";
import { FiscalFormSteps, FiscalFormStepNav } from "./FiscalFormSteps.jsx";
import { formatCaminhaoOptions } from "../../utils/caminhaoOptions.js";
import { CpfCnpjField, MoneyField } from "./FiscalFields.jsx";
import { WEIGHT_CEILING_14_3 } from "../../utils/fiscalFieldMask.js";
import { empresasFiscaisAtivas, resolverEmpresaFiscalAtiva } from "../../utils/fiscalForms.js";
import { buscarSugestaoContratoDoCte } from "../../hooks";
import { parseApiError } from "../../lib/apiClient.js";
import {
  TIPO_OPERACAO_CIOT,
  IND_PAGAMENTO_CIOT,
  MEIO_PAGAMENTO_CIOT,
  meioPedeConta,
  meioPedePix,
  exigeDestinatarioCargaCiot,
  exigeIndicadoresCiot,
  montarPayloadCiot,
  errosDeclaracaoCiot,
} from "../../utils/ciotForms.js";

const CIOT_FASES = [
  "Dados da operação",
  "Partes",
  "Carga",
  "Transporte e pagamento",
];

function nowLocalInput() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

function todayDate() {
  return new Date().toISOString().slice(0, 10);
}

const novoVeiculo = () => ({ placa: "", rntrc_veiculo: "", numero_eixos: "" });
const novoPagamento = (valor = "") => ({
  meio_pagamento: "6",
  ind_pagamento: "0",
  valor,
  chave_pix: "",
  codigo_banco: "",
  numero_agencia: "",
  numero_conta: "",
  cpf_cnpj_creditado: "",
  data_vencimento: "",
});

const emptyForm = {
  fiscal_empresa_id: "",
  caminhao_id: "",
  motorista_id: "",
  mdfe_id: "",
  tipo_operacao: "1",
  cpf_cnpj_contratado: "",
  rntrc_contratado: "",
  cpf_cnpj_contratante: "",
  rntrc_contratante: "",
  cpf_cnpj_destinatario: "",
  valor_frete: "",
  valor_piso_minimo_frete: "",
  valor_vale_pedagio: "0",
  data_declaracao: nowLocalInput(),
  data_inicio_viagem: todayDate(),
  data_fim_viagem: todayDate(),
  codigo_municipio_origem: "",
  codigo_municipio_destino: "",
  cep_origem: "",
  cep_destino: "",
  distancia_percorrida: "",
  codigo_natureza_carga: "",
  peso_carga: "",
  codigo_tipo_carga: "1",
  carga_ncm: "",
  ind_alto_desempenho: false,
  ind_retorno_vazio: false,
};

/**
 * Formulário do Contrato de Frete (operação de transporte).
 * O CIOT é registrado depois, na ficha do contrato — não nesta etapa.
 */
export default function CiotForm({
  empresas = [],
  caminhoes = [],
  motoristas = [],
  mdfes = [],
  ctes = [],
  submitting = false,
  simulating = false,
  onSubmit,
  onSimular,
}) {
  const [form, setForm] = useState(emptyForm);
  const [cteOrigem, setCteOrigem] = useState("");
  const [cteAviso, setCteAviso] = useState("");
  const [veiculos, setVeiculos] = useState([novoVeiculo(), novoVeiculo()]);
  const [pagamentos, setPagamentos] = useState([novoPagamento()]);
  const [erroLocal, setErroLocal] = useState("");
  const [fase, setFase] = useState(0);

  const empresaAtiva = useMemo(
    () => resolverEmpresaFiscalAtiva(empresas),
    [empresas],
  );

  useEffect(() => {
    if (!empresaAtiva?.id) return;
    setForm((f) => {
      if (f.fiscal_empresa_id) return f;
      return {
        ...f,
        fiscal_empresa_id: String(empresaAtiva.id),
        // Pela API da ANTT a transportadora declara o transporte que ela
        // mesma faz: o CNPJ do certificado é o contratado.
        cpf_cnpj_contratado: f.cpf_cnpj_contratado || empresaAtiva.cnpj || "",
        rntrc_contratado: f.rntrc_contratado || empresaAtiva.rntrc || "",
      };
    });
  }, [empresaAtiva]);

  const set = (campo, valor) => setForm((f) => ({ ...f, [campo]: valor }));

  // Ao trocar o CNPJ emissor, o contratado acompanha (a transportadora declara
  // o próprio transporte) — só quando ainda estava com os dados da anterior.
  const trocarEmpresa = (id) => {
    setForm((f) => {
      const anterior = empresas.find((e) => String(e.id) === String(f.fiscal_empresa_id));
      const nova = empresas.find((e) => String(e.id) === String(id));
      const next = { ...f, fiscal_empresa_id: id };
      if (nova) {
        const digitos = (v) => String(v ?? "").replace(/\D/g, "");
        if (!f.cpf_cnpj_contratado || digitos(f.cpf_cnpj_contratado) === digitos(anterior?.cnpj))
          next.cpf_cnpj_contratado = nova.cnpj || "";
        if (!f.rntrc_contratado || digitos(f.rntrc_contratado) === digitos(anterior?.rntrc))
          next.rntrc_contratado = nova.rntrc || "";
      }
      return next;
    });
  };

  const empresaSelecionada = empresas.find(
    (e) => String(e.id) === String(form.fiscal_empresa_id),
  );
  const semCertificado =
    empresaSelecionada && empresaSelecionada.certificado_senha_set === false;
  const tipo = form.tipo_operacao;
  const mostraCarga = exigeDestinatarioCargaCiot(tipo);
  const mostraIndicadores = exigeIndicadoresCiot(tipo);

  const caminhaoOptions = useMemo(
    () => formatCaminhaoOptions(caminhoes),
    [caminhoes],
  );
  const motoristaOptions = useMemo(
    () =>
      motoristas.map((m) => ({
        value: String(m.id),
        label: m.nome || `#${m.id}`,
      })),
    [motoristas],
  );
  const empresaOptions = useMemo(
    () =>
      (empresasFiscaisAtivas(empresas).length > 0 ? empresasFiscaisAtivas(empresas) : empresas).map((e) => ({
        value: String(e.id),
        label: `${e.razao_social || "Empresa"} — ${e.cnpj || ""}`.trim(),
      })),
    [empresas],
  );
  const mdfeOptions = useMemo(
    () =>
      mdfes.map((m) => ({
        value: String(m.id),
        label: [m.numero, m.chave_acesso?.slice(-8)].filter(Boolean).join(" · ") ||
          `MDF-e #${m.id}`,
      })),
    [mdfes],
  );

  const onPickCaminhao = (id) => {
    set("caminhao_id", id);
    const caminhao = caminhoes.find((c) => String(c.id) === String(id));
    if (!caminhao?.placa) return;
    setVeiculos((vs) => {
      if (vs[0]?.placa) return vs;
      const next = [...vs];
      next[0] = { ...next[0], placa: String(caminhao.placa).toUpperCase() };
      return next;
    });
  };

  // Documentos encadeados: preenche destinatário, origem, destino, peso e
  // veículo a partir de um CT-e já autorizado (só os campos vazios).
  const preencherDoCte = async (id) => {
    setCteOrigem(id);
    setCteAviso("");
    if (!id) return;
    try {
      const sug = await buscarSugestaoContratoDoCte(id);
      const usados = [];
      setForm((f) => {
        const next = { ...f };
        const herda = (campo, valor, rotulo) => {
          if (valor == null || valor === "" || String(f[campo] ?? "").trim()) return;
          next[campo] = String(valor);
          usados.push(rotulo);
        };
        herda("cpf_cnpj_destinatario", sug.cpf_cnpj_destinatario, "destinatário");
        herda("codigo_municipio_origem", sug.codigo_municipio_origem, "município de origem");
        herda("codigo_municipio_destino", sug.codigo_municipio_destino, "município de destino");
        herda("peso_carga", sug.peso_carga, "peso");
        return next;
      });
      if (sug.caminhao_id && !form.caminhao_id) {
        onPickCaminhao(String(sug.caminhao_id));
        usados.push("veículo");
      }
      setCteAviso(
        usados.length
          ? `Preenchido a partir do CT-e: ${usados.join(", ")}. Confira antes de salvar.`
          : "Os campos que o CT-e traria já estavam preenchidos.",
      );
    } catch (err) {
      const parsed = await parseApiError(err);
      setCteAviso(parsed.message || "Não foi possível ler o CT-e.");
    }
  };

  const cteOptions = useMemo(
    () =>
      ctes.map((c) => ({
        value: String(c.id),
        label:
          [c.numero && `CT-e ${c.numero}`, c.chave_acesso?.slice(-8)].filter(Boolean).join(" · ") ||
          `CT-e #${c.id}`,
      })),
    [ctes],
  );

  const setVeiculo = (idx, campo, valor) =>
    setVeiculos((vs) => vs.map((v, i) => (i === idx ? { ...v, [campo]: valor } : v)));

  const setPagamento = (idx, campo, valor) =>
    setPagamentos((ps) =>
      ps.map((p, i) => (i === idx ? { ...p, [campo]: valor } : p)),
    );

  const payloadValidado = () => {
    const payload = montarPayloadCiot({ form, veiculos, pagamentos });
    const erros = errosDeclaracaoCiot(payload);
    if (erros.length) {
      setErroLocal(erros.join("\n"));
      return null;
    }
    setErroLocal("");
    return payload;
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    if (fase < CIOT_FASES.length - 1) {
      setFase((f) => f + 1);
      return;
    }
    const payload = payloadValidado();
    if (!payload) return;
    onSubmit?.(payload);
  };

  const handleSimular = () => {
    const payload = payloadValidado();
    if (!payload) return;
    onSimular?.(payload);
  };

  return (
    <Card className="p-6">
      <form onSubmit={handleSubmit} className="space-y-4">
        {erroLocal && (
          <Alert type="error">
            <span className="whitespace-pre-line">{erroLocal}</span>
          </Alert>
        )}
        {empresas.length === 0 && (
          <Alert
            type="warning"
            message="Cadastre a empresa fiscal (CNPJ emissor) antes de criar o contrato. Sem ela o certificado A1 não entra no registro do CIOT."
          />
        )}
        {semCertificado && (
          <Alert type="warning">
            A empresa fiscal selecionada está sem certificado digital (PFX +
            senha). Você pode salvar o contrato agora; o registro do CIOT só
            completa com o .pfx cadastrado.
          </Alert>
        )}

        <FiscalFormSteps
          steps={CIOT_FASES}
          current={fase}
          onSelect={setFase}
        />

        {fase === 0 && (
          <div className="space-y-4">
            <div>
              <p className="text-sm font-semibold text-text-primary">
                Dados da operação
              </p>
              <p className="text-xs text-text-secondary">
                Preencha a contratação de transporte. O CIOT (código da ANTT) é
                registrado depois, se a operação exigir.
              </p>
            </div>
            {cteOptions.length > 0 && (
              <div className="rounded-lg border border-border bg-slate-50/60 p-3">
                <SearchableSelect
                  label="Preencher a partir de um CT-e (opcional)"
                  value={cteOrigem}
                  onChange={preencherDoCte}
                  options={cteOptions}
                  placeholder="Número ou final da chave do CT-e"
                  allowEmpty
                  emptyLabel="Não usar CT-e"
                  helperText="Traz destinatário, origem, destino, peso e veículo do CT-e já emitido."
                />
                {cteAviso && <p className="mt-2 text-xs text-text-secondary">{cteAviso}</p>}
              </div>
            )}
            <div className="grid gap-4 md:grid-cols-2">
              <SearchableSelect
                label="Empresa fiscal (certificado)"
                required
                value={form.fiscal_empresa_id}
                onChange={trocarEmpresa}
                options={empresaOptions}
                placeholder="Selecione a empresa emissora"
                helperText="Pela ANTT, a transportadora declara as viagens que ela mesma faz: este CNPJ é o contratado."
              />
              <FormField
                label="Tipo de operação"
                type="select"
                required
                value={form.tipo_operacao}
                onChange={(e) => set("tipo_operacao", e.target.value)}
                options={TIPO_OPERACAO_CIOT}
              />
              <SearchableSelect
                label="Caminhão (opcional)"
                value={form.caminhao_id}
                onChange={onPickCaminhao}
                options={caminhaoOptions}
                allowEmpty
                emptyLabel="Nenhum"
              />
              <SearchableSelect
                label="Motorista (opcional)"
                value={form.motorista_id}
                onChange={(v) => set("motorista_id", v)}
                options={motoristaOptions}
                allowEmpty
                emptyLabel="Nenhum"
              />
              <SearchableSelect
                label="MDF-e vinculado (opcional)"
                value={form.mdfe_id}
                onChange={(v) => set("mdfe_id", v)}
                options={mdfeOptions}
                allowEmpty
                emptyLabel="Sem MDF-e"
              />
            </div>
          </div>
        )}

        {fase === 1 && (
          <div className="space-y-4">
            <p className="text-sm font-semibold text-text-primary">
              Contratante e transportador
            </p>
            <div className="grid gap-4 md:grid-cols-2">
              <CpfCnpjField
                label="CPF/CNPJ do contratado"
                required
                value={form.cpf_cnpj_contratado}
                onChange={(e) => set("cpf_cnpj_contratado", e.target.value)}
              />
              <FormField
                label="RNTRC do contratado"
                required
                inputMode="numeric"
                maxLength={9}
                value={form.rntrc_contratado}
                onChange={(e) =>
                  set("rntrc_contratado", e.target.value.replace(/\D/g, "").slice(0, 9))
                }
              />
              <CpfCnpjField
                label="CPF/CNPJ do contratante (quem paga o frete)"
                required
                value={form.cpf_cnpj_contratante}
                onChange={(e) => set("cpf_cnpj_contratante", e.target.value)}
              />
              <FormField
                label="RNTRC do contratante"
                inputMode="numeric"
                maxLength={9}
                value={form.rntrc_contratante}
                onChange={(e) =>
                  set("rntrc_contratante", e.target.value.replace(/\D/g, "").slice(0, 9))
                }
              />
              {mostraCarga && (
                <CpfCnpjField
                  label="CPF/CNPJ do destinatário"
                  required
                  value={form.cpf_cnpj_destinatario}
                  onChange={(e) => set("cpf_cnpj_destinatario", e.target.value)}
                />
              )}
            </div>
          </div>
        )}

        {fase === 2 && (
          <div className="space-y-6">
            <div className="space-y-4">
              <p className="text-sm font-semibold text-text-primary">
                Valores e datas
              </p>
              <div className="grid gap-4 md:grid-cols-3">
                <MoneyField
                  label="Valor do frete"
                  required
                  value={form.valor_frete}
                  onChange={(e) => set("valor_frete", e.target.value)}
                />
                <MoneyField
                  label="Piso mínimo ANTT"
                  required
                  helperText="Informe o valor da tabela vigente."
                  value={form.valor_piso_minimo_frete}
                  onChange={(e) => set("valor_piso_minimo_frete", e.target.value)}
                />
                <MoneyField
                  label="Vale-pedágio"
                  required
                  helperText="0 se não houver pedágio."
                  value={form.valor_vale_pedagio}
                  onChange={(e) => set("valor_vale_pedagio", e.target.value)}
                />
                <FormField
                  label="Data da operação"
                  type="datetime-local"
                  value={form.data_declaracao}
                  onChange={(e) => set("data_declaracao", e.target.value)}
                />
                <FormField
                  label="Início da viagem"
                  type="date"
                  required
                  value={form.data_inicio_viagem}
                  onChange={(e) => set("data_inicio_viagem", e.target.value)}
                />
                <FormField
                  label="Fim da viagem"
                  type="date"
                  required
                  value={form.data_fim_viagem}
                  onChange={(e) => set("data_fim_viagem", e.target.value)}
                />
              </div>
            </div>

            {mostraCarga && (
              <div className="space-y-4">
                <p className="text-sm font-semibold text-text-primary">
                  Origem, destino e carga
                </p>
                <div className="grid gap-4 md:grid-cols-3">
                  <FormField
                    label="Município origem (IBGE)"
                    required
                    inputMode="numeric"
                    maxLength={7}
                    value={form.codigo_municipio_origem}
                    onChange={(e) =>
                      set(
                        "codigo_municipio_origem",
                        e.target.value.replace(/\D/g, "").slice(0, 7),
                      )
                    }
                  />
                  <FormField
                    label="Município destino (IBGE)"
                    required
                    inputMode="numeric"
                    maxLength={7}
                    value={form.codigo_municipio_destino}
                    onChange={(e) =>
                      set(
                        "codigo_municipio_destino",
                        e.target.value.replace(/\D/g, "").slice(0, 7),
                      )
                    }
                  />
                  <FormField
                    label="Distância (km)"
                    type="number"
                    required
                    min={1}
                    step="1"
                    useGrouping={false}
                    value={form.distancia_percorrida}
                    onChange={(e) => set("distancia_percorrida", e.target.value)}
                  />
                  <FormField
                    label="CEP origem (opcional)"
                    inputMode="numeric"
                    maxLength={9}
                    helperText="Obrigatório se origem e destino forem no mesmo município."
                    value={form.cep_origem}
                    onChange={(e) => set("cep_origem", e.target.value.replace(/[^\d-]/g, "").slice(0, 9))}
                  />
                  <FormField
                    label="CEP destino (opcional)"
                    inputMode="numeric"
                    maxLength={9}
                    value={form.cep_destino}
                    onChange={(e) => set("cep_destino", e.target.value.replace(/[^\d-]/g, "").slice(0, 9))}
                  />
                  <FormField
                    label="Natureza da carga"
                    required
                    maxLength={20}
                    value={form.codigo_natureza_carga}
                    onChange={(e) => set("codigo_natureza_carga", e.target.value)}
                  />
                  <FormField
                    label="Peso da carga (kg)"
                    type="number"
                    required
                    min={0}
                    max={WEIGHT_CEILING_14_3}
                    step="0.001"
                    useGrouping={false}
                    value={form.peso_carga}
                    onChange={(e) => set("peso_carga", e.target.value)}
                  />
                  <FormField
                    label="Tipo da carga"
                    type="number"
                    required
                    min={0}
                    step="1"
                    value={form.codigo_tipo_carga}
                    onChange={(e) => set("codigo_tipo_carga", e.target.value)}
                  />
                  <FormField
                    label="NCM (opcional)"
                    inputMode="numeric"
                    maxLength={8}
                    value={form.carga_ncm}
                    onChange={(e) =>
                      set("carga_ncm", e.target.value.replace(/\D/g, "").slice(0, 8))
                    }
                  />
                </div>
              </div>
            )}

            {mostraIndicadores && (
              <div className="space-y-3">
                <p className="text-sm font-semibold text-text-primary">
                  Indicadores operacionais
                </p>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={form.ind_retorno_vazio}
                    onChange={(e) => set("ind_retorno_vazio", e.target.checked)}
                  />
                  O caminhão volta vazio
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={form.ind_alto_desempenho}
                    onChange={(e) => set("ind_alto_desempenho", e.target.checked)}
                  />
                  Operação de alto desempenho
                </label>
                <p className="text-xs text-text-secondary">
                  Composição veicular (cavalo + carreta) é marcada sozinha quando há mais de um veículo.
                </p>
              </div>
            )}

            {!mostraCarga && (
              <p className="text-xs text-text-secondary">
                TAC-Agregado não exige destinatário, origem/destino nem carga.
              </p>
            )}
          </div>
        )}

        {fase === 3 && (
          <div className="space-y-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-semibold text-text-primary">
                  Veículos (1 a 5, o primeiro é o caminhão ou cavalo)
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={veiculos.length >= 5}
                  onClick={() => setVeiculos((vs) => [...vs, novoVeiculo()])}
                >
                  Adicionar veículo
                </Button>
              </div>
              {veiculos.map((v, idx) => (
                <div key={idx} className="grid gap-3 md:grid-cols-4">
                  <FormField
                    label={`Placa ${idx + 1}`}
                    required
                    mask="placa"
                    value={v.placa}
                    onChange={(e) => setVeiculo(idx, "placa", e.target.value)}
                  />
                  <FormField
                    label="RNTRC do veículo"
                    required
                    inputMode="numeric"
                    maxLength={9}
                    value={v.rntrc_veiculo}
                    onChange={(e) =>
                      setVeiculo(
                        idx,
                        "rntrc_veiculo",
                        e.target.value.replace(/\D/g, "").slice(0, 9),
                      )
                    }
                  />
                  <FormField
                    label="Eixos"
                    type="number"
                    required
                    min={1}
                    step="1"
                    value={v.numero_eixos}
                    onChange={(e) => setVeiculo(idx, "numero_eixos", e.target.value)}
                  />
                  {veiculos.length > 1 && (
                    <div className="flex items-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setVeiculos((vs) => vs.filter((_, i) => i !== idx))
                        }
                      >
                        Remover
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-semibold text-text-primary">Pagamento</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setPagamentos((ps) => [...ps, novoPagamento(form.valor_frete)])
                  }
                >
                  Adicionar parcela
                </Button>
              </div>
              {pagamentos.map((p, idx) => (
                <div key={idx} className="grid gap-3 rounded-lg border border-border p-3 md:grid-cols-3">
                  <FormField
                    label="Meio de pagamento"
                    type="select"
                    required
                    value={p.meio_pagamento}
                    onChange={(e) => setPagamento(idx, "meio_pagamento", e.target.value)}
                    options={MEIO_PAGAMENTO_CIOT}
                  />
                  <FormField
                    label="Quando"
                    type="select"
                    required
                    value={p.ind_pagamento}
                    onChange={(e) => setPagamento(idx, "ind_pagamento", e.target.value)}
                    options={IND_PAGAMENTO_CIOT}
                  />
                  <MoneyField
                    label="Valor"
                    required
                    value={p.valor}
                    onChange={(e) => setPagamento(idx, "valor", e.target.value)}
                  />
                  {meioPedePix(p.meio_pagamento) && (
                    <FormField
                      label="Chave PIX"
                      required
                      maxLength={77}
                      value={p.chave_pix}
                      onChange={(e) => setPagamento(idx, "chave_pix", e.target.value)}
                    />
                  )}
                  {meioPedeConta(p.meio_pagamento) && (
                    <>
                      <FormField
                        label="Banco (código)"
                        required
                        inputMode="numeric"
                        maxLength={3}
                        helperText="Ex.: 001, 237, 341"
                        value={p.codigo_banco}
                        onChange={(e) =>
                          setPagamento(idx, "codigo_banco", e.target.value.replace(/\D/g, "").slice(0, 3))
                        }
                      />
                      <FormField
                        label="Agência"
                        required
                        maxLength={10}
                        value={p.numero_agencia}
                        onChange={(e) => setPagamento(idx, "numero_agencia", e.target.value)}
                      />
                      <FormField
                        label="Conta"
                        required
                        maxLength={20}
                        value={p.numero_conta}
                        onChange={(e) => setPagamento(idx, "numero_conta", e.target.value)}
                      />
                    </>
                  )}
                  {String(p.ind_pagamento) === "1" && (
                    <FormField
                      label="Vencimento"
                      type="date"
                      required
                      value={p.data_vencimento}
                      onChange={(e) => setPagamento(idx, "data_vencimento", e.target.value)}
                    />
                  )}
                  <CpfCnpjField
                    label="Quem recebe (opcional)"
                    helperText="Em branco = o contratado."
                    value={p.cpf_cnpj_creditado}
                    onChange={(e) => setPagamento(idx, "cpf_cnpj_creditado", e.target.value)}
                  />
                  {pagamentos.length > 1 && (
                    <div className="flex items-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setPagamentos((ps) => ps.filter((_, i) => i !== idx))
                        }
                      >
                        Remover
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <FiscalFormStepNav
          current={fase}
          total={CIOT_FASES.length}
          onPrev={() => setFase((f) => Math.max(0, f - 1))}
          onNext={() => setFase((f) => Math.min(CIOT_FASES.length - 1, f + 1))}
        >
          {fase === CIOT_FASES.length - 1 && (
            <>
              {typeof onSimular === "function" && (
                <Button
                  type="button"
                  variant="outline"
                  loading={simulating}
                  disabled={!form.fiscal_empresa_id}
                  onClick={handleSimular}
                >
                  Simular registro de CIOT
                </Button>
              )}
              <Button type="submit" variant="primary" loading={submitting}>
                Salvar contrato
              </Button>
            </>
          )}
        </FiscalFormStepNav>
      </form>
    </Card>
  );
}

CiotForm.propTypes = {
  empresas: PropTypes.array,
  caminhoes: PropTypes.array,
  motoristas: PropTypes.array,
  mdfes: PropTypes.array,
  ctes: PropTypes.array,
  submitting: PropTypes.bool,
  simulating: PropTypes.bool,
  onSubmit: PropTypes.func,
  onSimular: PropTypes.func,
};
