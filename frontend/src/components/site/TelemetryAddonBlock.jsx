import React from "react";
import PropTypes from "prop-types";
import SalesContactButton from "./SalesContactButton.jsx";
import { SALES_CONTACT_ENABLED, TELEMETRY_COMODATO, TELEMETRY_TERMS } from "../../commercial.js";
import { formatPlanPrice } from "../../utils/billing.js";

const HIGHLIGHTS = [
  "Mapa em tempo real, trajetos, paradas e geocercas",
  "Condução: frenagens, acelerações, curvas e excesso de velocidade",
  "Consumo real (km/l) e alerta de queda de combustível",
  "Bloqueio remoto, identificação do motorista e dados do caminhão (FMS)",
  "Contrata junto a qualquer plano: Gestão, Gestão Pro ou Gestão Total",
];

const T = TELEMETRY_COMODATO;

/**
 * Oferta da telemetria com rastreador emprestado (comodato).
 * `action` substitui o quadro "Como contratar" (ex.: contratação na Assinatura).
 */
export default function TelemetryAddonBlock({ className = "", action = null }) {
  return (
    <section
      className={`rounded-2xl border border-secondary/25 bg-gradient-to-br from-slate-50 via-white to-cyan-50/40 p-6 sm:p-8 ${className}`}
      aria-labelledby="telemetry-addon-title"
    >
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-secondary">
            Módulo adicional
          </p>
          <h2
            id="telemetry-addon-title"
            className="mt-2 text-2xl font-bold tracking-tight text-primary-dark"
          >
            Telemetria com rastreador incluso
          </h2>
          <p className="mt-3 text-sm leading-6 text-text-secondary sm:text-base">
            Você não compra o aparelho: nós emprestamos o rastreador e você paga
            uma mensalidade por caminhão. Funciona junto com o plano de gestão da
            frota, no mesmo sistema.
          </p>
          <ul className="mt-5 space-y-2.5 text-sm text-text-secondary">
            {HIGHLIGHTS.map((item) => (
              <li key={item} className="flex gap-2">
                <span
                  className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-secondary/15 text-[10px] font-bold text-secondary"
                  aria-hidden
                >
                  ✓
                </span>
                <span className="leading-snug">{item}</span>
              </li>
            ))}
          </ul>

          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <article className="rounded-xl border border-border bg-white p-4 shadow-card">
              <p className="text-xs font-semibold uppercase tracking-wide text-secondary">
                Mensalidade
              </p>
              <p className="mt-1 text-2xl font-bold tracking-tight text-primary">
                {formatPlanPrice(T.mensalPorCaminhaoBrl)}
                <span className="ml-1 text-sm font-medium text-text-light">/mês por caminhão</span>
              </p>
              <p className="mt-1 text-sm text-text-secondary">Rastreador e sistema inclusos</p>
            </article>
            <article className="rounded-xl border border-border bg-white p-4 shadow-card">
              <p className="text-xs font-semibold uppercase tracking-wide text-secondary">
                Adesão
              </p>
              <p className="mt-1 text-2xl font-bold tracking-tight text-primary">
                {formatPlanPrice(T.adesaoPorCaminhaoBrl)}
                <span className="ml-1 text-sm font-medium text-text-light">por caminhão</span>
              </p>
              <p className="mt-1 text-sm text-text-secondary">Paga uma vez, na contratação</p>
            </article>
          </div>
        </div>

        <div className="shrink-0 rounded-xl border border-border bg-white p-5 shadow-card lg:w-72">
          {action || (
            <>
              <p className="text-xs font-semibold uppercase tracking-wide text-text-light">
                Como funciona
              </p>
              <ul className="mt-2 space-y-1.5 text-sm leading-6 text-text-secondary">
                {TELEMETRY_TERMS.map((t) => (
                  <li key={t}>• {t}</li>
                ))}
              </ul>
              <p className="mt-3 text-sm text-text-secondary">
                Assinantes contratam pela tela de Assinatura do sistema.
              </p>
              {SALES_CONTACT_ENABLED ? (
                <div className="mt-4">
                  <SalesContactButton location="telemetry_addon" variant="secondary" className="w-full" />
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </section>
  );
}

TelemetryAddonBlock.propTypes = {
  className: PropTypes.string,
  action: PropTypes.node,
};
