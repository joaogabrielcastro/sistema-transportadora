import { AUTH_TOKEN_PURPOSE } from "./authTokens.js";

/** Tetos por plano cobrado. `null` = ilimitado (tenants isentos). */
export const PLAN_QUOTAS = Object.freeze({
  // maxFiscalCnpj: CNPJs emissores ativos (cada um custa no provedor fiscal).
  starter: Object.freeze({ maxVehicles: 5, maxUsers: 2, maxFiscalCnpj: 1 }),
  ops: Object.freeze({ maxVehicles: 40, maxUsers: 8, maxFiscalCnpj: 1 }),
  fiscal: Object.freeze({ maxVehicles: 40, maxUsers: 8, maxFiscalCnpj: 1 }),
  complete: Object.freeze({ maxVehicles: 100, maxUsers: 20, maxFiscalCnpj: 5 }),
});

/**
 * Empresas cadastradas antes da mudança de dezembro/2026 mantêm o limite
 * antigo do plano Gestão (8 veículos).
 */
export const STARTER_LEGACY_CUTOFF = new Date("2026-12-11T03:00:00.000Z");
export const STARTER_LEGACY_MAX_VEHICLES = 8;

const PLAN_LABEL = Object.freeze({
  starter: "Gestão",
  ops: "Ops",
  fiscal: "Gestão Pro",
  complete: "Gestão Total",
});

function isStarterLegacy(tenant) {
  const created = tenant?.criado_em ?? tenant?.criadoEm;
  if (!created) return false;
  return new Date(created).getTime() < STARTER_LEGACY_CUTOFF.getTime();
}

export function isQuotaReached(used, limit) {
  if (limit == null) return false;
  return Number(used) >= Number(limit);
}

export function quotasForTenant(tenant) {
  if (!tenant || tenant.billing_exempt === true || tenant.billingExempt === true) {
    return {
      maxVehicles: null,
      maxUsers: null,
      maxFiscalCnpj: null,
      unlimited: true,
      plan: tenant?.plan ?? null,
    };
  }

  const plan =
    tenant.plan && Object.prototype.hasOwnProperty.call(PLAN_QUOTAS, tenant.plan)
      ? tenant.plan
      : "starter";
  const q = PLAN_QUOTAS[plan];
  const maxVehicles =
    plan === "starter" && isStarterLegacy(tenant)
      ? Math.max(q.maxVehicles, STARTER_LEGACY_MAX_VEHICLES)
      : q.maxVehicles;
  return {
    maxVehicles,
    maxUsers: q.maxUsers,
    maxFiscalCnpj: q.maxFiscalCnpj,
    unlimited: false,
    plan,
  };
}

export function planQuotaError({ resource, used, limit, plan }) {
  const resourceLabel =
    resource === "users" ? "usuários" : resource === "fiscal_cnpj" ? "CNPJ emissor" : "veículos";
  const planLabel = PLAN_LABEL[plan] || "atual";
  let next = "Faça upgrade em Assinatura para continuar.";
  if (resource === "fiscal_cnpj") {
    next =
      plan === "complete"
        ? "Para emitir com mais CNPJs, fale com o suporte."
        : "Para emitir com mais de um CNPJ, assine o Gestão Total em Assinatura ou desative a empresa fiscal atual.";
  }
  const err = new Error(
    `Limite do plano ${planLabel} atingido (${used}/${limit} ${resourceLabel}). ${next}`,
  );
  err.statusCode = 403;
  err.code = "PLAN_QUOTA_EXCEEDED";
  err.quota = { resource, used, limit, plan };
  return err;
}

export async function getQuotaUsage(prisma, tenant) {
  const limits = quotasForTenant(tenant);
  const tenantId = Number(tenant?.id);

  if (!Number.isInteger(tenantId) || tenantId <= 0) {
    return {
      unlimited: true,
      plan: null,
      vehicles: { used: 0, limit: null },
      users: { used: 0, limit: null, activeUsers: 0, pendingInvites: 0 },
      fiscalCnpj: { used: 0, limit: null },
    };
  }

  const [vehicles, activeUsers, pendingInvites, fiscalCnpj] = await Promise.all([
    prisma.caminhoes.count({ where: { tenant_id: tenantId } }),
    prisma.users.count({ where: { tenant_id: tenantId, ativo: true } }),
    prisma.auth_tokens.count({
      where: {
        tenant_id: tenantId,
        purpose: AUTH_TOKEN_PURPOSE.INVITE,
        used_at: null,
        expires_at: { gt: new Date() },
      },
    }),
    prisma.fiscal_empresas.count({ where: { tenant_id: tenantId, ativo: true } }),
  ]);

  return {
    unlimited: limits.unlimited,
    plan: limits.plan,
    vehicles: { used: vehicles, limit: limits.maxVehicles },
    users: {
      used: activeUsers + pendingInvites,
      limit: limits.maxUsers,
      activeUsers,
      pendingInvites,
    },
    fiscalCnpj: { used: fiscalCnpj, limit: limits.maxFiscalCnpj },
  };
}

/**
 * Bloqueia um novo CNPJ emissor ativo acima do teto do plano.
 * Quem já passou do teto antes da regra continua emitindo; só não ativa outro.
 */
export async function assertCanAddFiscalCnpj(prisma, tenant) {
  const usage = await getQuotaUsage(prisma, tenant);
  if (isQuotaReached(usage.fiscalCnpj.used, usage.fiscalCnpj.limit)) {
    throw planQuotaError({
      resource: "fiscal_cnpj",
      used: usage.fiscalCnpj.used,
      limit: usage.fiscalCnpj.limit,
      plan: usage.plan,
    });
  }
}

export async function assertCanAddVehicle(prisma, tenant) {
  const usage = await getQuotaUsage(prisma, tenant);
  if (isQuotaReached(usage.vehicles.used, usage.vehicles.limit)) {
    throw planQuotaError({
      resource: "vehicles",
      used: usage.vehicles.used,
      limit: usage.vehicles.limit,
      plan: usage.plan,
    });
  }
}

/**
 * @param {{ convertingInvite?: boolean }} [opts]
 * convertingInvite: no aceite, a vaga do convite já entra em `users.used`;
 * conta só usuários ativos para não bloquear o próprio convite.
 */
export async function assertCanAddUserSeat(prisma, tenant, opts = {}) {
  const usage = await getQuotaUsage(prisma, tenant);
  const used = opts.convertingInvite
    ? usage.users.activeUsers
    : usage.users.used;
  if (isQuotaReached(used, usage.users.limit)) {
    throw planQuotaError({
      resource: "users",
      used,
      limit: usage.users.limit,
      plan: usage.plan,
    });
  }
}
