const viteEnv =
  typeof import.meta !== "undefined" && import.meta.env ? import.meta.env : {};

function safeContactUrl(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  try {
    const url = new URL(value);
    return ["https:", "mailto:"].includes(url.protocol) ? value : "";
  } catch {
    return "";
  }
}

const configuredUrl = safeContactUrl(viteEnv.VITE_SALES_CONTACT_URL);
const salesEmail = String(
  viteEnv.VITE_SALES_EMAIL || "jwsoftware8@gmail.com",
).trim();

export const SALES_CONTACT_URL =
  configuredUrl ||
  (salesEmail
    ? `mailto:${encodeURIComponent(salesEmail)}?subject=${encodeURIComponent("Demonstração do ATrack")}`
    : "");

export const SALES_CONTACT_ENABLED = Boolean(SALES_CONTACT_URL);

/**
 * Telemetria com rastreador emprestado (comodato).
 * Os valores cobrados vêm dos preços do Stripe (STRIPE_PRICE_TELEMETRIA_MENSAL e
 * STRIPE_PRICE_TELEMETRIA_ADESAO) e precisam bater com estes números.
 */
export const TELEMETRY_COMODATO = Object.freeze({
  mensalPorCaminhaoBrl: 150,
  adesaoPorCaminhaoBrl: 500,
  /** Gestão Total paga metade da adesão. */
  adesaoGestaoTotalBrl: 250,
  fidelidadeMeses: 12,
  maxCaminhoes: 50,
});

/** Regras do empréstimo, mostradas junto da oferta. */
export const TELEMETRY_TERMS = Object.freeze([
  "Rastreador emprestado: continua sendo nosso",
  `Contrato mínimo de ${TELEMETRY_COMODATO.fidelidadeMeses} meses`,
  "Se cancelar, o rastreador é devolvido",
  `No Gestão Total, adesão de R$ ${TELEMETRY_COMODATO.adesaoGestaoTotalBrl} por caminhão`,
]);

/** Adicional fiscal do plano Gestão (espelha backend/src/utils/telemetryOffer.js). */
export const FISCAL_ADDON = Object.freeze({ mensalBrl: 149 });
