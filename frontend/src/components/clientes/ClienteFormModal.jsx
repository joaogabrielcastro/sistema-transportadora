import React, { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { Alert, Button, FormField, Modal } from "../ui";
import { parseApiError } from "../../lib/apiClient.js";
import { useToast } from "../ui/useToast.js";
import { useClienteMutation } from "../../hooks/queries/useClientesQueries.js";
import { maskCpfCnpjInput, maskPhoneInput } from "../../utils/inputMasks.js";

const UFS = "AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO".split(" ");

const vazio = {
  razao_social: "",
  nome_fantasia: "",
  cnpj_cpf: "",
  telefone: "",
  email: "",
  cidade: "",
  uf: "",
  endereco: "",
  prazo_pagamento_dias: "",
  observacoes: "",
};

function doCliente(c) {
  if (!c) return vazio;
  return Object.fromEntries(
    Object.keys(vazio).map((k) => {
      const v = c[k];
      if (v == null) return [k, ""];
      if (k === "cnpj_cpf") return [k, maskCpfCnpjInput(v)];
      if (k === "telefone") return [k, maskPhoneInput(v)];
      return [k, String(v)];
    }),
  );
}

/** Cadastro e edição de cliente. `cliente` null = novo. */
export default function ClienteFormModal({ isOpen, onClose, cliente = null, onSaved }) {
  const toast = useToast();
  const mutation = useClienteMutation();
  const [form, setForm] = useState(vazio);
  const [erro, setErro] = useState("");

  useEffect(() => {
    if (isOpen) {
      setForm(doCliente(cliente));
      setErro("");
    }
  }, [isOpen, cliente]);

  const set = (campo) => (e) => setForm((f) => ({ ...f, [campo]: e.target.value }));

  const salvar = async (e) => {
    e.preventDefault();
    setErro("");
    const data = { ...form, prazo_pagamento_dias: form.prazo_pagamento_dias === "" ? null : form.prazo_pagamento_dias };
    try {
      const salvo = await mutation.mutateAsync(
        cliente
          ? { method: "PATCH", url: `/clientes/${cliente.id}`, data }
          : { method: "POST", url: "/clientes", data },
      );
      toast.success(cliente ? "Cliente atualizado" : "Cliente cadastrado");
      onSaved?.(salvo);
      onClose();
    } catch (err) {
      setErro((await parseApiError(err)).message);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={cliente ? "Editar cliente" : "Novo cliente"} size="lg">
      <form onSubmit={salvar} className="space-y-4">
        {erro ? <Alert type="error" message={erro} /> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Nome ou razão social" required value={form.razao_social} onChange={set("razao_social")} maxLength={160} />
          <FormField label="Nome fantasia" value={form.nome_fantasia} onChange={set("nome_fantasia")} maxLength={160} helperText="É o nome que aparece nas viagens." />
          <FormField
            label="CNPJ ou CPF"
            value={form.cnpj_cpf}
            onChange={(e) => setForm((f) => ({ ...f, cnpj_cpf: maskCpfCnpjInput(e.target.value) }))}
            inputMode="numeric"
            helperText="Obrigatório para emitir CT-e para este cliente."
          />
          <FormField
            label="Prazo para pagar o frete (dias)"
            type="number"
            decimals={0}
            useGrouping={false}
            min={0}
            max={365}
            value={form.prazo_pagamento_dias}
            onChange={set("prazo_pagamento_dias")}
            helperText="Sugere o vencimento do frete nas viagens."
          />
          <FormField
            label="Telefone"
            value={form.telefone}
            onChange={(e) => setForm((f) => ({ ...f, telefone: maskPhoneInput(e.target.value) }))}
            inputMode="tel"
          />
          <FormField label="E-mail" type="email" value={form.email} onChange={set("email")} maxLength={160} />
          <FormField label="Cidade" value={form.cidade} onChange={set("cidade")} maxLength={120} />
          <FormField
            label="UF"
            type="select"
            value={form.uf}
            onChange={set("uf")}
            options={[{ value: "", label: "—" }, ...UFS.map((u) => ({ value: u, label: u }))]}
          />
        </div>
        <FormField label="Endereço" value={form.endereco} onChange={set("endereco")} maxLength={255} />
        <FormField label="Observações" type="textarea" rows={3} value={form.observacoes} onChange={set("observacoes")} maxLength={2000} />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
          <Button type="submit" loading={mutation.isPending}>{cliente ? "Salvar alterações" : "Cadastrar cliente"}</Button>
        </div>
      </form>
    </Modal>
  );
}

ClienteFormModal.propTypes = {
  isOpen: PropTypes.bool,
  onClose: PropTypes.func.isRequired,
  cliente: PropTypes.object,
  onSaved: PropTypes.func,
};
