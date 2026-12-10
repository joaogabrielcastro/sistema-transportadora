/**
 * Helpers de billing no frontend (espelham a lógica do backend).
 */

export function hasBillingAccess(user, now = new Date()) {
  if (!user) return true;
  if (user.billingExempt === true) return true;
  if (user.hasBillingAccess === true) return true;
  if (user.hasBillingAccess === false) return false;

  const status = user.subscriptionStatus ?? "none";
  if (status === "active" || status === "past_due") return true;
  if (status === "trialing") {
    if (!user.trialEndsAt) return true;
    return new Date(user.trialEndsAt).getTime() > now.getTime();
  }
  return false;
}

export function trialDaysRemaining(user, now = new Date()) {
  if (!user?.trialEndsAt || user.billingExempt) return null;
  if (user.subscriptionStatus !== "trialing") return null;
  const ms = new Date(user.trialEndsAt).getTime() - now.getTime();
  if (ms <= 0) return 0;
  return Math.ceil(ms / (24 * 60 * 60 * 1000));
}

export function featureEnabled(user, featureKey) {
  const features = user?.features || {};
  return features[featureKey] === true;
}

/** Alinhar com BILLING_TRIAL_DAYS no backend (padrão 5). */
export const BILLING_TRIAL_DAYS = 5;

export function formatPlanPrice(value) {
  return Number(value).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}

/** Planos vendáveis — ordem de coleta não entra (exclusiva ABroto). */
export const PLAN_CARDS = [
  {
    id: "starter",
    lid: "starter",
    name: "Gestão",
    tagline: "Frota pequena",
    description:
      "Para quem tem até 5 caminhões e quer sair da planilha. Emissão de CT-e e MDF-e com o adicional fiscal.",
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
    trialEligible: true,
  },
  {
    id: "fiscal",
    lid: "fiscal",
    name: "Gestão Pro",
    tagline: "Frota em crescimento",
    description:
      "Tudo do Gestão, com mais caminhões, emissão fiscal inclusa, NF-e e estoque, e ajuda para começar.",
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
    popular: true,
  },
  {
    id: "complete",
    lid: "complete",
    name: "Gestão Total",
    tagline: "Operação maior",
    description:
      "Tudo do Gestão Pro para operação grande, com suporte prioritário, treinamento e telemetria com desconto.",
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
    bestValue: true,
  },
];

/** Mescla catálogo local com payload da API (fonte oficial quando disponível). */
export function resolvePlanCards(apiPlans) {
  if (Array.isArray(apiPlans) && apiPlans.length) {
    return apiPlans.map((p) => {
      const lid = p.lid || p.id;
      return {
        ...p,
        id: p.id || lid,
        lid,
        priceLabel: p.priceLabel ?? formatPlanPrice(p.priceMonthlyBrl ?? 0),
      };
    });
  }
  return PLAN_CARDS.map((p) => ({
    ...p,
    lid: p.lid || p.id,
    priceLabel: formatPlanPrice(p.priceMonthlyBrl),
  }));
}

export const PLAN_LABELS = {
  starter: "Gestão",
  ops: "Ops",
  fiscal: "Gestão Pro",
  complete: "Gestão Total",
};

export function planDisplayName(planId) {
  return PLAN_LABELS[planId] || planId || "—";
}

/** Espelha backend/src/utils/planQuotas.js */
export const PLAN_QUOTAS = {
  // Teto padrão; contas do Gestão anteriores a 11/12/2026 mantêm 8 (vem da API).
  starter: { maxVehicles: 5, maxUsers: 2 },
  ops: { maxVehicles: 40, maxUsers: 8 },
  fiscal: { maxVehicles: 40, maxUsers: 8 },
  complete: { maxVehicles: 100, maxUsers: 20 },
};

export function isQuotaReached(used, limit) {
  if (limit == null) return false;
  return Number(used) >= Number(limit);
}

export function isVehicleQuotaReached(user) {
  const quota = user?.quota;
  if (!quota || quota.unlimited) return false;
  return isQuotaReached(quota.vehicles?.used, quota.vehicles?.limit);
}

export function isUserQuotaReached(user) {
  const quota = user?.quota;
  if (!quota || quota.unlimited) return false;
  return isQuotaReached(quota.users?.used, quota.users?.limit);
}

export function formatQuotaUsage(part) {
  if (!part || part.limit == null) return "Ilimitado";
  return `${part.used}/${part.limit}`;
}
