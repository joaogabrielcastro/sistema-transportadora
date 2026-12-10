import React, { useState } from "react";
import PropTypes from "prop-types";
import { Alert, Button } from "../ui";
import { apiFetch, parseApiError } from "../../lib/apiClient.js";
import { formatPlanPrice } from "../../utils/billing.js";

const STATUS_LABEL = {
  active: { text: "Ativo", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  past_due: { text: "Pagamento pendente", cls: "bg-amber-50 text-amber-800 ring-amber-200" },
  pending: { text: "Aguardando pagamento", cls: "bg-slate-100 text-slate-700 ring-slate-200" },
};

/** Adicional fiscal do plano Gestão: CT-e, MDF-e, contrato de frete e averbação. */
export default function AdicionalFiscal({ addon, isAdmin, onPortal, portalLoading }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  if (!addon) return null;

  const st = addon.status ? STATUS_LABEL[addon.status] : null;

  const contratar = async () => {
    setError("");
    setLoading(true);
    try {
      const res = await apiFetch({ method: "POST", url: "/billing/fiscal-addon-checkout" });
      const url = res.data?.url;
      if (!url) throw new Error("URL de pagamento não retornada");
      window.location.href = url;
    } catch (err) {
      setError((await parseApiError(err)).message || "Não foi possível iniciar a contratação.");
      setLoading(false);
    }
  };

  return (
    <section
      className="rounded-2xl border border-border bg-white p-6 shadow-card sm:p-8"
      aria-labelledby="adicional-fiscal"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-secondary">Adicional do plano Gestão</p>
          <h2 id="adicional-fiscal" className="mt-1 text-xl font-bold text-primary-dark">
            Emissão fiscal
          </h2>
          <p className="mt-1 max-w-xl text-sm text-text-secondary">
            CT-e, MDF-e, contrato de frete com CIOT e averbação de seguro, sem trocar de plano.
          </p>
        </div>
        <div className="text-right">
          <p className="text-2xl font-bold tabular-nums text-text-primary">
            + {formatPlanPrice(addon.mensalBrl)}
          </p>
          {st ? (
            <span className={`mt-1 inline-block rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${st.cls}`}>
              {st.text}
            </span>
          ) : null}
        </div>
      </div>

      {addon.status === "past_due" ? (
        <Alert type="warning" className="mt-4">
          O último pagamento do adicional fiscal não foi aprovado. Atualize a forma de pagamento para continuar emitindo.
        </Alert>
      ) : null}
      {error ? <Alert type="error" className="mt-4">{error}</Alert> : null}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        {addon.ativo ? (
          isAdmin ? (
            <Button variant="secondary" onClick={onPortal} loading={portalLoading}>
              Gerenciar pagamento
            </Button>
          ) : null
        ) : addon.podeContratar && isAdmin ? (
          <Button onClick={contratar} loading={loading}>
            Contratar adicional fiscal
          </Button>
        ) : (
          <p className="text-sm text-text-secondary">
            {!isAdmin
              ? "Peça ao administrador da empresa para contratar."
              : addon.motivo || "Contratação indisponível no momento. Fale com o suporte."}
          </p>
        )}
        <p className="text-sm text-text-secondary">
          Precisa do certificado digital A1 da empresa. Mais de 5 caminhões? O Gestão Pro já inclui a emissão.
        </p>
      </div>
    </section>
  );
}

AdicionalFiscal.propTypes = {
  addon: PropTypes.shape({
    mensalBrl: PropTypes.number,
    status: PropTypes.string,
    ativo: PropTypes.bool,
    podeContratar: PropTypes.bool,
    motivo: PropTypes.string,
  }),
  isAdmin: PropTypes.bool,
  onPortal: PropTypes.func,
  portalLoading: PropTypes.bool,
};
