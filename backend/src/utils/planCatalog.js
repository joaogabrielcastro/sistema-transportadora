import {
  PLANS,
  PLAN_FEATURES,
  PUBLIC_BILLING_PLANS,
  isPublicBillingPlan,
} from "./tenantFeatures.js";
import { PLAN_QUOTAS } from "./planQuotas.js";

export const PLAN_UNAVAILABLE_MESSAGE =
  "Este plano não está disponível para contratação. Escolha um plano válido na página de planos.";

export const LID_MISSING_MESSAGE =
  "Selecione um plano para continuar a contratação.";

/**
 * Catálogo comercial dos planos (preços de referência em BRL/mês).
 * Ordem de coleta não é vendida — exclusiva do tenant ABroto.
 */
export const PLAN_CATALOG = Object.freeze([
  {
    id: PLANS.starter,
    name: "Gestão",
    tagline: "Frota pequena",
    description:
      "Frota, gastos, manutenção e viagens num lugar só. Para quem tem até 5 caminhões e quer sair da planilha.",
    priceMonthlyBrl: 249,
    highlights: [
      "Até 5 caminhões e 2 usuários",
      "Frota, motoristas, documentos e pneus",
      "Gastos, manutenção e alertas",
      "Viagens com frete e lucro",
      "Relatórios de custo por km",
      "CT-e e MDF-e com o adicional fiscal (+ R$ 149/mês)",
      "Suporte por WhatsApp",
    ],
    modules: [],
    trialEligible: true,
  },
  {
    id: PLANS.fiscal,
    name: "Gestão Pro",
    tagline: "Frota em crescimento",
    description:
      "Tudo do Gestão para frotas a partir de 6 caminhões, com emissão fiscal, NF-e e implantação assistida.",
    priceMonthlyBrl: 749,
    highlights: [
      "Até 40 caminhões e 8 usuários",
      "Tudo do Gestão",
      "CT-e, MDF-e, contrato de frete com CIOT e averbação",
      "NF-e e estoque de peças",
      "Contas a pagar com parcelas e vencimentos",
      "Pacote mensal para o contador (XML e gastos)",
      "Importamos sua planilha de veículos e gastos",
      "Suporte por WhatsApp",
    ],
    modules: ["notas_estoque", "transporte_fiscal"],
    popular: true,
  },
  {
    id: PLANS.complete,
    name: "Gestão Total",
    tagline: "Operação maior",
    description:
      "Tudo do Gestão Pro para operações grandes, com atendimento prioritário e telemetria com desconto.",
    priceMonthlyBrl: 1490,
    highlights: [
      "Até 100 caminhões e 20 usuários",
      "Tudo do Gestão Pro",
      "Fretes a receber por cliente, com vencidos",
      "Ranking de motoristas (com telemetria)",
      "Suporte prioritário por WhatsApp",
      "Treinamento da equipe",
      "Emissão com até 5 CNPJs (várias empresas)",
      "Telemetria com adesão pela metade (R$ 250 por caminhão)",
    ],
    modules: ["notas_estoque", "transporte_fiscal"],
    bestValue: true,
  },
]);

/**
 * LID público da oferta = id do catálogo (starter | fiscal | complete).
 * Não usar o nome comercial nem o Price ID do Stripe no frontend.
 * @param {string | null | undefined} planId
 */
export function lidForPlan(planId) {
  return isPublicBillingPlan(planId) ? planId : null;
}

/**
 * Normaliza o identificador recebido do frontend (query, body ou slug).
 * @param {unknown} value
 */
export function normalizeLid(value) {
  if (typeof value !== "string") return "";
  return value.trim().toLowerCase();
}

/**
 * Resolve um LID público para o plano do catálogo.
 * O Stripe Price ID nunca é o LID — o backend mapeia lid → plan → preço.
 *
 * @param {unknown} lid
 * @returns {{ ok: true, plan: (typeof PLAN_CATALOG)[number], lid: string } | { ok: false, code: string, message: string }}
 */
export function resolvePublicPlanByLid(lid) {
  const normalized = normalizeLid(lid);
  if (!normalized) {
    return {
      ok: false,
      code: "LID_MISSING",
      message: LID_MISSING_MESSAGE,
    };
  }

  const plan = PLAN_CATALOG.find((item) => item.id === normalized);
  if (!plan || !PUBLIC_BILLING_PLANS.includes(plan.id)) {
    return {
      ok: false,
      code: "LID_INVALID",
      message: PLAN_UNAVAILABLE_MESSAGE,
    };
  }

  return { ok: true, plan, lid: plan.id };
}

/**
 * Erro HTTP amigável para LID inválido / plano indisponível.
 * @param {{ code?: string, message?: string, statusCode?: number }} [opts]
 */
export function planUnavailableError(opts = {}) {
  const err = new Error(opts.message || PLAN_UNAVAILABLE_MESSAGE);
  err.statusCode = opts.statusCode ?? 400;
  err.code = opts.code || "LID_INVALID";
  return err;
}

/** Payload para API / billing status e catálogo público. */
export function buildPlansPublic({ priceConfiguredFor } = {}) {
  const configured =
    typeof priceConfiguredFor === "function"
      ? priceConfiguredFor
      : () => false;

  return PLAN_CATALOG.filter((plan) => PUBLIC_BILLING_PLANS.includes(plan.id)).map(
    (plan) => ({
      id: plan.id,
      lid: lidForPlan(plan.id),
      name: plan.name,
      tagline: plan.tagline,
      description: plan.description,
      priceMonthlyBrl: plan.priceMonthlyBrl,
      priceLabel: formatPlanPrice(plan.priceMonthlyBrl),
      highlights: plan.highlights,
      quotas: PLAN_QUOTAS[plan.id] ?? null,
      modules: plan.modules,
      features: PLAN_FEATURES[plan.id],
      popular: Boolean(plan.popular),
      bestValue: Boolean(plan.bestValue),
      trialEligible: Boolean(plan.trialEligible),
      available: true,
      priceConfigured: configured(plan.id),
    }),
  );
}

/** @param {number} value */
export function formatPlanPrice(value) {
  return Number(value).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}
