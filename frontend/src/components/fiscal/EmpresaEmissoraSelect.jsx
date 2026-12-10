import React from "react";
import PropTypes from "prop-types";
import { FormField } from "../ui";

/**
 * Escolha do CNPJ emissor quando a empresa tem mais de uma empresa fiscal
 * ativa. Com uma só, não aparece: o backend usa a única ativa.
 */
export default function EmpresaEmissoraSelect({ empresas, value, onChange, disabled = false }) {
  if (!Array.isArray(empresas) || empresas.length < 2) return null;
  return (
    <FormField
      label="CNPJ emissor"
      type="select"
      required
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      placeholder="Escolha qual CNPJ emite este documento"
      helperText="Há mais de um CNPJ ativo. O documento sai com o certificado e o token deste CNPJ."
      options={empresas.map((e) => ({
        value: String(e.id),
        label: `${e.razao_social || "Empresa"} — ${formatarCnpj(e.cnpj)}`,
      }))}
    />
  );
}

function formatarCnpj(cnpj) {
  const d = String(cnpj ?? "").replace(/\D/g, "");
  if (d.length !== 14) return String(cnpj ?? "");
  return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}

EmpresaEmissoraSelect.propTypes = {
  empresas: PropTypes.array,
  value: PropTypes.string,
  onChange: PropTypes.func.isRequired,
  disabled: PropTypes.bool,
};
