import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useApiMutation } from "../hooks";
import PageLayout from "../components/layout/PageLayout.jsx";
import Breadcrumbs from "../components/layout/Breadcrumbs.jsx";
import {
  Card,
  Button,
  FormField,
  PageHeader,
  Alert,
  SearchableSelect,
} from "../components/ui";
import { TIPO_VEICULO_OPTIONS } from "../utils/caminhaoOptions.js";
import { FIELD_LIMITS } from "../utils/fieldLimits.js";
import {
  maskDigitsInput,
  maskPersonNameInput,
} from "../utils/inputMasks.js";
import { apiFetch } from "../lib/apiClient.js";
import Icon from "../components/ui/Icon.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { isVehicleQuotaReached } from "../utils/billing.js";
import PlanQuotaBanner from "../components/PlanQuotaBanner.jsx";

const CadastroCaminhao = () => {
  const navigate = useNavigate();
  const { post } = useApiMutation();
  const { user, refreshProfile } = useAuth();
  const vehicleQuotaReached = isVehicleQuotaReached(user);

  const [form, setForm] = useState({
    placa: "",
    qtd_pneus: "",
    km_atual: "",
    numero_cavalo: "",
    motorista: "",
    motorista_id: "",
    marca: "",
    modelo: "",
    ano: "",
    tipo_veiculo: "truck",
    config_eixos: "",
    com_4_eixo: false,
    chassi: "",
    empresa: "",
  });

  const [motoristas, setMotoristas] = useState([]);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [maisDetalhes, setMaisDetalhes] = useState(false);

  const isCarreta = form.tipo_veiculo === "carreta";
  const podeVincularCarreta =
    form.tipo_veiculo === "cavalo" || form.tipo_veiculo === "truck";

  const motoristaOptions = useMemo(
    () =>
      motoristas.map((m) => ({
        value: String(m.id),
        label: m.nome,
        searchText: `${m.nome} ${m.cpf || ""} ${m.cnh || ""}`,
      })),
    [motoristas],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch({ url: "/motoristas" });
        if (!cancelled) setMotoristas(res.data || []);
      } catch {
        if (!cancelled) setMotoristas([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const validatePlaca = (placa) => {
    if (!placa) return true;
    const placaRegex = /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/i;
    return placaRegex.test(placa.replace(/-/g, ""));
  };

  const validateForm = () => {
    const newErrors = {};

    if (!form.placa.trim()) {
      newErrors.placa = "Placa é obrigatória";
    } else if (!validatePlaca(form.placa)) {
      newErrors.placa = "Formato inválido (ex: ABC1D23)";
    }

    if (!form.qtd_pneus || parseInt(form.qtd_pneus) <= 0) {
      newErrors.qtd_pneus = "Qtd. inválida";
    }

    if (!isCarreta && (!form.km_atual || parseInt(form.km_atual) < 0)) {
      newErrors.km_atual = "KM inválido";
    }

    if (form.numero_cavalo && form.numero_cavalo.trim() !== "") {
      const numeroCavalo = parseInt(form.numero_cavalo);
      if (isNaN(numeroCavalo) || numeroCavalo < 0) {
        newErrors.numero_cavalo = "Deve ser positivo";
      } else if (numeroCavalo > 9999) {
        newErrors.numero_cavalo = "Máximo 9999";
      }
    }

    // Motorista é opcional; se digitar o nome, pede ao menos 3 letras.
    if (!isCarreta && !form.motorista_id && form.motorista.trim() && form.motorista.trim().length < 3) {
      newErrors.motorista = "Mínimo 3 caracteres";
    }
    if (newErrors.numero_cavalo) setMaisDetalhes(true);

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleInputChange = (field, value) => {
    let formattedValue = value;

    if (field === "motorista") {
      formattedValue = maskPersonNameInput(value, FIELD_LIMITS.MOTORISTA_TEXTO);
    } else if (field === "ano") {
      formattedValue = maskDigitsInput(value, 4);
    } else if (["qtd_pneus", "km_atual", "numero_cavalo"].includes(field)) {
      formattedValue = maskDigitsInput(value, 8);
    }

    setForm((prev) => ({ ...prev, [field]: formattedValue }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: "" }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (vehicleQuotaReached) return;
    setLoading(true);
    setFieldErrors({});

    if (!validateForm()) {
      setLoading(false);
      return;
    }

    try {
      const selected = motoristas.find(
        (m) => String(m.id) === String(form.motorista_id),
      );
      const payload = {
        placa: form.placa.replace(/-/g, ""),
        qtd_pneus: parseInt(form.qtd_pneus),
        km_atual: form.km_atual ? parseInt(form.km_atual) : 0,
        numero_cavalo: form.numero_cavalo?.trim()
          ? parseInt(form.numero_cavalo, 10)
          : null,
        motorista_id: form.motorista_id ? Number(form.motorista_id) : null,
        motorista: selected?.nome || form.motorista.trim() || null,
        marca: form.marca.trim() || null,
        modelo: form.modelo.trim() || null,
        ano: form.ano ? parseInt(form.ano) : null,
        tipo_veiculo: form.tipo_veiculo,
        config_eixos: form.config_eixos.trim() || null,
        com_4_eixo: Boolean(form.com_4_eixo),
        chassi: form.chassi.trim() || null,
        empresa: form.empresa.trim() || null,
      };

      await post("/caminhoes", payload);
      await refreshProfile?.();
      setTimeout(() => {
        navigate("/");
      }, 1500);
    } catch (err) {
      if (err?.fieldErrors) {
        setFieldErrors(err.fieldErrors);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <PageLayout narrow className="space-y-6">
      <Breadcrumbs
        items={[
          { label: "Início", to: "/" },
          { label: "Novo caminhão" },
        ]}
      />
      <PageHeader
        title="Cadastrar veículo"
        subtitle="Truck, cavalo ou carreta — cada placa é um cadastro próprio"
      />

      <PlanQuotaBanner user={user} resource="vehicles" />

      <Card>
        <form onSubmit={handleSubmit} className="space-y-6">
          <div>
            <p className="section-label">Classificação</p>
            <h2 className="text-base font-semibold text-text-primary">Tipo e identificação</h2>
          </div>
          <FormField
            label="Tipo do veículo"
            name="tipo_veiculo"
            type="typeahead"
            value={form.tipo_veiculo}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                tipo_veiculo: e.target.value || "truck",
              }))
            }
            options={TIPO_VEICULO_OPTIONS}
            required
            placeholder="Digite: truck, cavalo ou carreta..."
            helperText={
              isCarreta
                ? "Cadastre a carreta com a placa dela. Depois vincule no cavalo/truck pela ficha do veículo."
                : "Após salvar, abra a ficha do veículo para vincular carreta(s) cadastradas — a troca não fica fixa."
            }
          />

          {podeVincularCarreta && (
            <Alert
              type="info"
              message="Cadastre cada carreta como tipo «Carreta». Na ficha deste cavalo/truck você faz o vínculo (composição)."
            />
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <FormField
              label="Placa"
              name="placa"
              value={form.placa}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, placa: e.target.value }))
              }
              required
              placeholder="ABC1D23"
              mask="placa"
              error={errors.placa || fieldErrors.placa}
            />
            <FormField
              label="Quantidade de pneus"
              name="qtd_pneus"
              type="number"
              value={form.qtd_pneus}
              onChange={(e) => handleInputChange("qtd_pneus", e.target.value)}
              required
              placeholder={isCarreta ? "Ex: 12" : "Ex: 6"}
              min={1}
              max={30}
              error={errors.qtd_pneus || fieldErrors.qtd_pneus}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <FormField
              label="Quilometragem atual"
              name="km_atual"
              type="number"
              value={form.km_atual}
              onChange={(e) => handleInputChange("km_atual", e.target.value)}
              required={!isCarreta}
              placeholder="Ex: 150000"
              min={0}
              max={FIELD_LIMITS.KM_MAX}
              error={errors.km_atual || fieldErrors.km_atual}
            />

            {!isCarreta && (
              <div className="space-y-1">
                {motoristas.length > 0 ? (
                  <SearchableSelect
                    label="Motorista (opcional)"
                    name="motorista_id"
                    value={form.motorista_id}
                    onChange={(id) => {
                      const selected = motoristas.find(
                        (m) => String(m.id) === String(id),
                      );
                      setForm((prev) => ({
                        ...prev,
                        motorista_id: id,
                        motorista: selected?.nome || "",
                      }));
                    }}
                    options={motoristaOptions}
                    allowEmpty
                    emptyLabel="Nenhum motorista"
                    placeholder="Buscar motorista cadastrado..."
                    error={fieldErrors.motorista_id}
                  />
                ) : (
                  <FormField
                    label="Motorista (opcional)"
                    name="motorista"
                    value={form.motorista}
                    onChange={(e) =>
                      handleInputChange("motorista", e.target.value)
                    }
                    placeholder="Nome de quem dirige"
                    maxLength={FIELD_LIMITS.MOTORISTA_TEXTO}
                    error={errors.motorista || fieldErrors.motorista}
                    helperText="Pode deixar em branco e vincular depois."
                  />
                )}
                <p className="text-xs text-text-secondary">
                  Cadastros completos ficam em{" "}
                  <Link to="/motoristas" className="text-secondary underline">
                    Motoristas
                  </Link>
                  .
                </p>
              </div>
            )}
          </div>

          <div className="border-t border-border pt-4">
            <button
              type="button"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-secondary hover:underline"
              aria-expanded={maisDetalhes}
              onClick={() => setMaisDetalhes((v) => !v)}
            >
              <Icon name="chevronDown" className={`h-4 w-4 transition-transform ${maisDetalhes ? "rotate-180" : ""}`} />
              {maisDetalhes ? "Menos detalhes" : "Mais detalhes"}
              <span className="font-normal text-text-secondary">(marca, modelo, ano, eixos, chassi…)</span>
            </button>
          </div>

          {maisDetalhes && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {!isCarreta && (
                  <FormField
                    label="Número do Cavalo"
                    name="numero_cavalo"
                    type="number"
                    value={form.numero_cavalo}
                    onChange={(e) =>
                      handleInputChange("numero_cavalo", e.target.value)
                    }
                    placeholder="Opcional"
                    min={0}
                    max={FIELD_LIMITS.NUMERO_CAVALO_MAX}
                    error={errors.numero_cavalo || fieldErrors.numero_cavalo}
                    useGrouping={false}
                  />
                )}
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <FormField
                  label="Marca"
                  name="marca"
                  value={form.marca}
                  onChange={(e) => handleInputChange("marca", e.target.value)}
                  placeholder="Ex: Volvo, Iveco"
                  maxLength={FIELD_LIMITS.MARCA}
                />
                <FormField
                  label="Modelo"
                  name="modelo"
                  value={form.modelo}
                  onChange={(e) => handleInputChange("modelo", e.target.value)}
                  placeholder="Ex: FH 460 6x2T"
                  maxLength={FIELD_LIMITS.MODELO}
                />
                <FormField
                  label="Ano"
                  name="ano"
                  type="number"
                  value={form.ano}
                  onChange={(e) => handleInputChange("ano", e.target.value)}
                  placeholder="Ex: 2020"
                  min={FIELD_LIMITS.ANO_MIN}
                  max={FIELD_LIMITS.ANO_MAX}
                  useGrouping={false}
                  />
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <FormField
                  label="Config. eixos"
                  name="config_eixos"
                  value={form.config_eixos}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, config_eixos: e.target.value }))
                  }
                  placeholder="Ex: 6x2, 6x4, 8x2"
                  maxLength={FIELD_LIMITS.CONFIG_EIXOS}
                />
                <FormField
                  label="Chassi"
                  name="chassi"
                  value={form.chassi}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, chassi: e.target.value }))
                  }
                  placeholder="Opcional"
                  mask="chassi"
                />
                <FormField
                  label="Empresa / frota"
                  name="empresa"
                  value={form.empresa}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, empresa: e.target.value }))
                  }
                  placeholder="Ex.: filial ou frota a que pertence"
                  maxLength={FIELD_LIMITS.EMPRESA}
                />
              </div>
              <label className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg border border-border bg-slate-50 px-3 text-sm font-medium text-text-primary">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-border text-secondary focus:ring-secondary"
                  checked={form.com_4_eixo}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      com_4_eixo: e.target.checked,
                    }))
                  }
                />
                Possui 4º eixo
              </label>
            </div>
          )}

          <div className="sticky bottom-0 -mx-4 flex gap-3 border-t border-border bg-white/95 px-4 py-4 backdrop-blur sm:-mx-5 sm:px-5">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => navigate(-1)}
              disabled={loading}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="primary"
              className="flex-1"
              loading={loading}
              disabled={vehicleQuotaReached}
            >
              Cadastrar veículo
            </Button>
          </div>
        </form>
      </Card>
    </PageLayout>
  );
};

export default CadastroCaminhao;
