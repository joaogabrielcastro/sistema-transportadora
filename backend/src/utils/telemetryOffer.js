/**
 * Oferta comercial da telemetria com rastreador emprestado (comodato).
 *
 * Os valores cobrados de verdade são os dos preços cadastrados no Stripe
 * (STRIPE_PRICE_TELEMETRIA_MENSAL e STRIPE_PRICE_TELEMETRIA_ADESAO). Estes
 * números servem para exibir a oferta e precisam bater com o Stripe.
 */
export const TELEMETRY_COMODATO = Object.freeze({
  modalidade: "comodato",
  mensalPorCaminhaoBrl: 150,
  adesaoPorCaminhaoBrl: 500,
  /** Gestão Total: adesão pela metade. */
  adesaoGestaoTotalBrl: 250,
  fidelidadeMeses: 12,
  maxCaminhoes: 50,
});

/** Statuses da assinatura de telemetria que mantêm o módulo ligado. */
export const TELEMETRY_ACTIVE_STATUSES = Object.freeze(["active", "past_due"]);

/**
 * Mapeia status do Stripe para o status do contrato de telemetria.
 * @param {string | null | undefined} stripeStatus
 */
export function mapTelemetryStatus(stripeStatus) {
  switch (stripeStatus) {
    case "active":
    case "trialing":
      return "active";
    case "past_due":
    case "unpaid":
      return "past_due";
    case "canceled":
    case "incomplete_expired":
      return "canceled";
    default:
      return "pending";
  }
}

/**
 * Fim da fidelidade: início + N meses (mesmo dia do mês, limitado ao último dia).
 * @param {Date} start
 * @param {number} [meses]
 */
export function contractEndsAt(start, meses = TELEMETRY_COMODATO.fidelidadeMeses) {
  const d = new Date(start.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + meses);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d;
}

/** Assinatura Stripe é de telemetria (e não do plano)? */
export function isTelemetryStripeObject(obj, monthlyPriceId) {
  if (obj?.metadata?.kind === "telemetria") return true;
  if (!monthlyPriceId) return false;
  const items = obj?.items?.data ?? [];
  return items.some((it) => it?.price?.id === monthlyPriceId);
}

/** Adicional fiscal do plano Gestão: CT-e, MDF-e, contrato de frete e CIOT. */
export const FISCAL_ADDON = Object.freeze({
  mensalBrl: 149,
});

/** Assinatura Stripe é do adicional fiscal? */
export function isFiscalAddonStripeObject(obj, priceId) {
  if (obj?.metadata?.kind === "adicional_fiscal") return true;
  if (!priceId) return false;
  const items = obj?.items?.data ?? [];
  return items.some((it) => it?.price?.id === priceId);
}
