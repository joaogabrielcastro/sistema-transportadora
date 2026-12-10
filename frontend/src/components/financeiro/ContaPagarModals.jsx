import React, { useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { Alert, Button, FormField, Modal } from "../ui";
import { parseApiError } from "../../lib/apiClient.js";
import { useToast } from "../ui/useToast.js";
import {
  useContaPagarMutation,
  useFornecedoresQuery,
  useTiposGastosQuery,
} from "../../hooks/queries/useContasPagarQueries.js";
import { useCaminhoesListQuery } from "../../hooks/queries/useCaminhoesQuery.js";
import { fmtDia, fmtMoney, hojeIso } from "../../utils/viagens.js";

const vazio = {
  descricao: "",
  fornecedor: "",
  tipo_gasto_id: "",
  caminhao_id: "",
  valor: "",
  vencimento: "",
  parcelas: "1",
  observacoes: "",
};

function somarMeses(iso, meses) {
  const [y, m, d] = iso.split("-").map(Number);
  const alvo = new Date(Date.UTC(y, m - 1 + meses, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  alvo.setUTCDate(Math.min(d, ultimo));
  return alvo.toISOString().slice(0, 10);
}

/** Lança uma conta a pagar, à vista ou em parcelas mensais. */
export function NovaContaModal({ isOpen, onClose }) {
  const toast = useToast();
  const mutation = useContaPagarMutation();
  const [form, setForm] = useState(vazio);
  const [erro, setErro] = useState("");
  const tipos = useTiposGastosQuery({ enabled: isOpen });
  const fornecedores = useFornecedoresQuery({ enabled: isOpen });
  const caminhoes = useCaminhoesListQuery({}, { enabled: isOpen });

  useEffect(() => {
    if (isOpen) {
      setForm(vazio);
      setErro("");
    }
  }, [isOpen]);

  const set = (campo) => (e) => setForm((f) => ({ ...f, [campo]: e.target.value }));
  const parcelas = Math.max(1, Math.min(60, Number(form.parcelas) || 1));
  const valor = Number(form.valor) || 0;
  const resumo = useMemo(() => {
    if (!form.vencimento || !valor) return null;
    if (parcelas === 1) return `1 conta de ${fmtMoney(valor)}, vence ${fmtDia(form.vencimento)}.`;
    const ultima = somarMeses(form.vencimento, parcelas - 1);
    return `${parcelas} parcelas de ${fmtMoney(valor)} (total ${fmtMoney(valor * parcelas)}), de ${fmtDia(form.vencimento)} a ${fmtDia(ultima)}.`;
  }, [form.vencimento, valor, parcelas]);

  const salvar = async (e) => {
    e.preventDefault();
    setErro("");
    try {
      const r = await mutation.mutateAsync({
        url: "/contas-pagar",
        data: {
          ...form,
          valor,
          parcelas,
          caminhao_id: form.caminhao_id || null,
        },
      });
      toast.success(r.criadas > 1 ? `${r.criadas} parcelas lançadas` : "Conta lançada");
      onClose();
    } catch (err) {
      setErro((await parseApiError(err)).message);
    }
  };

  const tiposOpts = [
    { value: "", label: "Escolha…" },
    ...(tipos.data || []).map((t) => ({ value: String(t.id), label: t.nome_tipo })),
  ];
  const caminhoesOpts = [
    { value: "", label: "Nenhum (conta da empresa)" },
    ...(caminhoes.data?.data || []).map((c) => ({ value: String(c.id), label: c.placa })),
  ];

  return (
    <Modal isOpen={isOpen} onClose={mutation.isPending ? undefined : onClose} title="Nova conta a pagar" size="lg">
      <form onSubmit={salvar} className="space-y-4">
        {erro ? <Alert type="error" message={erro} /> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            label="Descrição"
            required
            value={form.descricao}
            onChange={set("descricao")}
            maxLength={200}
            placeholder="Ex.: Parcela do caminhão, aluguel do pátio"
          />
          <FormField
            label="Fornecedor (opcional)"
            value={form.fornecedor}
            onChange={set("fornecedor")}
            maxLength={160}
            list="contas-fornecedores"
            autoComplete="off"
            placeholder="A quem a empresa paga"
          />
          <FormField label="Categoria" type="select" required value={form.tipo_gasto_id} onChange={set("tipo_gasto_id")} options={tiposOpts} />
          <FormField
            label="Veículo (opcional)"
            type="select"
            value={form.caminhao_id}
            onChange={set("caminhao_id")}
            options={caminhoesOpts}
            helperText="Ligue ao veículo para entrar no custo dele."
          />
          <FormField
            label={parcelas > 1 ? "Valor de cada parcela (R$)" : "Valor (R$)"}
            type="number"
            decimals={2}
            min={0}
            required
            value={form.valor}
            onChange={set("valor")}
            placeholder="0,00"
          />
          <FormField
            label={parcelas > 1 ? "Vencimento da 1ª parcela" : "Vencimento"}
            type="date"
            required
            value={form.vencimento}
            onChange={set("vencimento")}
          />
          <FormField
            label="Parcelas"
            type="number"
            decimals={0}
            useGrouping={false}
            min={1}
            max={60}
            value={form.parcelas}
            onChange={set("parcelas")}
            helperText="Uma por mês, no mesmo dia. Até 60."
          />
        </div>
        <FormField label="Observações (opcional)" type="textarea" rows={2} value={form.observacoes} onChange={set("observacoes")} maxLength={500} />
        {resumo ? <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-text-secondary">{resumo}</p> : null}
        <datalist id="contas-fornecedores">
          {(fornecedores.data || []).map((f) => <option key={f} value={f} />)}
        </datalist>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose} disabled={mutation.isPending}>Cancelar</Button>
          <Button type="submit" loading={mutation.isPending} disabled={!form.descricao.trim() || !form.tipo_gasto_id || !valor || !form.vencimento}>
            {parcelas > 1 ? `Lançar ${parcelas} parcelas` : "Lançar conta"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

NovaContaModal.propTypes = { isOpen: PropTypes.bool, onClose: PropTypes.func.isRequired };

/** Marca a conta como paga, com a data do pagamento. */
export function PagarContaModal({ conta, isOpen, onClose }) {
  const toast = useToast();
  const mutation = useContaPagarMutation();
  const [data, setData] = useState(hojeIso());
  const [erro, setErro] = useState("");
  useEffect(() => {
    if (isOpen) {
      setData(hojeIso());
      setErro("");
    }
  }, [isOpen]);
  if (!conta) return null;
  const salvar = async (e) => {
    e.preventDefault();
    setErro("");
    try {
      await mutation.mutateAsync({ url: `/contas-pagar/${conta.id}/pagar`, data: { pago_em: data } });
      toast.success("Conta marcada como paga");
      onClose();
    } catch (err) {
      setErro((await parseApiError(err)).message);
    }
  };
  return (
    <Modal isOpen={isOpen} onClose={mutation.isPending ? undefined : onClose} title="Registrar pagamento" size="md">
      <form onSubmit={salvar} className="space-y-4">
        {erro ? <Alert type="error" message={erro} /> : null}
        <p className="text-sm text-text-secondary">
          {conta.descricao || conta.categoria}
          {conta.fornecedor ? ` · ${conta.fornecedor}` : ""} ·{" "}
          <span className="font-semibold tabular-nums text-text-primary">{fmtMoney(conta.valor)}</span>
        </p>
        <FormField label="Data do pagamento" type="date" value={data} max={hojeIso()} onChange={(e) => setData(e.target.value)} required />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose} disabled={mutation.isPending}>Cancelar</Button>
          <Button type="submit" loading={mutation.isPending} disabled={!data}>Marcar como paga</Button>
        </div>
      </form>
    </Modal>
  );
}

PagarContaModal.propTypes = { conta: PropTypes.object, isOpen: PropTypes.bool, onClose: PropTypes.func.isRequired };
