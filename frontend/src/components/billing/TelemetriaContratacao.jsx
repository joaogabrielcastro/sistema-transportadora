import React, { useState } from "react";
import PropTypes from "prop-types";
import TelemetryAddonBlock from "../site/TelemetryAddonBlock.jsx";
import SalesContactButton from "../site/SalesContactButton.jsx";
import { Alert, Button } from "../ui";
import { apiFetch, parseApiError } from "../../lib/apiClient.js";
import { TELEMETRY_COMODATO, TELEMETRY_TERMS } from "../../commercial.js";
import { formatPlanPrice } from "../../utils/billing.js";

const STATUS_LABEL = {
  active: { text: "Ativa", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  past_due: { text: "Pagamento pendente", cls: "bg-amber-50 text-amber-800 ring-amber-200" },
  pending: { text: "Aguardando pagamento", cls: "bg-slate-100 text-slate-700 ring-slate-200" },
};

function fmtData(iso) {
  return iso ? new Date(iso).toLocaleDateString("pt-BR") : "—";
}

function fmtBrl(v) {
  return Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** Contrato vigente: quantidade, mensalidade e fim da fidelidade. */
function ContratoAtual({ contrato, onPortal, portalLoading, isAdmin }) {
  const st = STATUS_LABEL[contrato.status] || STATUS_LABEL.pending;
  const mensal = contrato.mensalPorCaminhao ?? TELEMETRY_COMODATO.mensalPorCaminhaoBrl;
  return (
    <section className="rounded-2xl border border-secondary/25 bg-white p-6 shadow-card sm:p-8" aria-labelledby="telemetria-contrato">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-secondary">Telemetria</p>
          <h2 id="telemetria-contrato" className="mt-1 text-xl font-bold text-primary-dark">
            Telemetria com rastreador emprestado
          </h2>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${st.cls}`}>{st.text}</span>
      </div>
      <dl className="mt-5 grid gap-4 sm:grid-cols-3">
        <div>
          <dt className="text-xs text-text-secondary">Caminhões</dt>
          <dd className="text-lg font-semibold tabular-nums text-text-primary">{contrato.caminhoes}</dd>
        </div>
        <div>
          <dt className="text-xs text-text-secondary">Mensalidade</dt>
          <dd className="text-lg font-semibold tabular-nums text-text-primary">
            {fmtBrl(mensal * contrato.caminhoes)}
            <span className="block text-xs font-normal text-text-secondary">{fmtBrl(mensal)} por caminhão</span>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-text-secondary">Contrato mínimo até</dt>
          <dd className="text-lg font-semibold tabular-nums text-text-primary">{fmtData(contrato.fidelidadeAte)}</dd>
        </div>
      </dl>
      {contrato.status === "past_due" ? (
        <Alert type="warning" className="mt-4">
          O último pagamento da telemetria não foi aprovado. Atualize a forma de pagamento para não perder o acesso.
        </Alert>
      ) : null}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        {isAdmin ? (
          <Button variant="secondary" onClick={onPortal} loading={portalLoading}>
            Gerenciar pagamento
          </Button>
        ) : null}
        <p className="text-sm text-text-secondary">
          Para aumentar ou diminuir a quantidade de caminhões, fale com o suporte.
        </p>
      </div>
    </section>
  );
}

ContratoAtual.propTypes = {
  contrato: PropTypes.object.isRequired,
  onPortal: PropTypes.func,
  portalLoading: PropTypes.bool,
  isAdmin: PropTypes.bool,
};

/** Quadro de contratação: escolhe a quantidade e vai para o pagamento. */
function Contratar({ telemetry, isAdmin }) {
  const T = TELEMETRY_COMODATO;
  const max = telemetry?.offer?.maxCaminhoes ?? T.maxCaminhoes;
  const mensal = telemetry?.offer?.mensalPorCaminhaoBrl ?? T.mensalPorCaminhaoBrl;
  const adesao = telemetry?.offer?.adesaoPorCaminhaoBrl ?? T.adesaoPorCaminhaoBrl;
  const [qtd, setQtd] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const n = Math.min(max, Math.max(1, Number(qtd) || 1));
  const disponivel = Boolean(telemetry?.offer?.disponivel);
  const pode = isAdmin && Boolean(telemetry?.podeContratar);

  const contratar = async () => {
    setError("");
    setLoading(true);
    try {
      const res = await apiFetch({ method: "POST", url: "/billing/telemetry-checkout", data: { caminhoes: n } });
      const url = res.data?.url;
      if (!url) throw new Error("URL de pagamento não retornada");
      window.location.href = url;
    } catch (err) {
      setError((await parseApiError(err)).message || "Não foi possível iniciar a contratação.");
      setLoading(false);
    }
  };

  let bloqueio = null;
  if (!isAdmin) bloqueio = "Apenas administradores podem contratar a telemetria.";
  else if (telemetry?.motivo) bloqueio = telemetry.motivo;
  else if (!disponivel) bloqueio = "A contratação online da telemetria ainda não está disponível. Fale com a gente para contratar.";

  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-text-light">Contratar</p>
      <label htmlFor="telemetria-qtd" className="mt-3 block text-sm font-medium text-text-primary">
        Quantos caminhões?
      </label>
      <div className="mt-1 flex items-center gap-2">
        <button type="button" className="h-10 w-10 rounded-lg border border-border text-lg font-semibold hover:bg-slate-50 disabled:opacity-40" onClick={() => setQtd(Math.max(1, n - 1))} disabled={!pode || n <= 1} aria-label="Menos um caminhão">−</button>
        <input
          id="telemetria-qtd"
          type="number"
          min={1}
          max={max}
          inputMode="numeric"
          value={qtd}
          onChange={(e) => setQtd(e.target.value)}
          onBlur={() => setQtd(n)}
          disabled={!pode}
          className="h-10 w-20 rounded-lg border border-border text-center text-base font-semibold tabular-nums disabled:bg-slate-50"
        />
        <button type="button" className="h-10 w-10 rounded-lg border border-border text-lg font-semibold hover:bg-slate-50 disabled:opacity-40" onClick={() => setQtd(Math.min(max, n + 1))} disabled={!pode || n >= max} aria-label="Mais um caminhão">+</button>
      </div>

      <dl className="mt-4 space-y-1.5 text-sm">
        <div className="flex justify-between gap-2">
          <dt className="text-text-secondary">Adesão (uma vez)</dt>
          <dd className="font-semibold tabular-nums text-text-primary">{formatPlanPrice(adesao * n)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-text-secondary">Mensalidade</dt>
          <dd className="font-semibold tabular-nums text-text-primary">{formatPlanPrice(mensal * n)}/mês</dd>
        </div>
      </dl>
      <ul className="mt-3 space-y-1 text-xs leading-5 text-text-secondary">
        {TELEMETRY_TERMS.map((t) => (
          <li key={t}>• {t}</li>
        ))}
      </ul>

      {error ? <Alert type="error" className="mt-3">{error}</Alert> : null}

      {bloqueio ? (
        <>
          <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-text-secondary">{bloqueio}</p>
          {isAdmin && !disponivel ? (
            <div className="mt-3">
              <SalesContactButton location="telemetry_assinatura" variant="secondary" size="md" className="w-full" label="Falar com a gente" />
            </div>
          ) : null}
        </>
      ) : (
        <Button className="mt-4 w-full" onClick={contratar} loading={loading}>
          Contratar telemetria
        </Button>
      )}
    </div>
  );
}

Contratar.propTypes = {
  telemetry: PropTypes.object,
  isAdmin: PropTypes.bool,
};

/**
 * Telemetria na tela de Assinatura: mostra o contrato vigente ou a oferta para contratar.
 */
export default function TelemetriaContratacao({ telemetry, isAdmin, onPortal, portalLoading }) {
  if (telemetry?.contrato) {
    return (
      <ContratoAtual contrato={telemetry.contrato} isAdmin={isAdmin} onPortal={onPortal} portalLoading={portalLoading} />
    );
  }
  return <TelemetryAddonBlock action={<Contratar telemetry={telemetry} isAdmin={isAdmin} />} />;
}

TelemetriaContratacao.propTypes = {
  telemetry: PropTypes.object,
  isAdmin: PropTypes.bool,
  onPortal: PropTypes.func,
  portalLoading: PropTypes.bool,
};
