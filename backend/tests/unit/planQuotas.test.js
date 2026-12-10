import test from "node:test";
import assert from "node:assert/strict";
import {
  PLAN_QUOTAS,
  isQuotaReached,
  quotasForTenant,
  planQuotaError,
  getQuotaUsage,
} from "../../src/utils/planQuotas.js";

test("PLAN_QUOTAS: starter mais restrito que fiscal e complete", () => {
  assert.equal(PLAN_QUOTAS.starter.maxVehicles, 5);
  assert.equal(PLAN_QUOTAS.starter.maxUsers, 2);
  assert.ok(PLAN_QUOTAS.fiscal.maxVehicles > PLAN_QUOTAS.starter.maxVehicles);
  assert.ok(PLAN_QUOTAS.complete.maxVehicles > PLAN_QUOTAS.fiscal.maxVehicles);
});

test("quotasForTenant: isento é ilimitado", () => {
  const q = quotasForTenant({
    id: 1,
    billing_exempt: true,
    plan: "starter",
  });
  assert.equal(q.unlimited, true);
  assert.equal(q.maxVehicles, null);
  assert.equal(q.maxUsers, null);
});

test("quotasForTenant: cobrado usa o plano (fallback starter)", () => {
  const starter = quotasForTenant({
    billing_exempt: false,
    plan: "starter",
  });
  assert.equal(starter.unlimited, false);
  assert.equal(starter.maxVehicles, 5);
  assert.equal(starter.maxUsers, 2);

  const unknown = quotasForTenant({ billing_exempt: false, plan: null });
  assert.equal(unknown.plan, "starter");
  assert.equal(unknown.maxUsers, 2);
});

test("isQuotaReached ignora limite nulo e bloqueia no teto", () => {
  assert.equal(isQuotaReached(99, null), false);
  assert.equal(isQuotaReached(14, 15), false);
  assert.equal(isQuotaReached(15, 15), true);
  assert.equal(isQuotaReached(16, 15), true);
});

test("planQuotaError é 403 com código de cota", () => {
  const err = planQuotaError({
    resource: "vehicles",
    used: 15,
    limit: 15,
    plan: "starter",
  });
  assert.equal(err.statusCode, 403);
  assert.equal(err.code, "PLAN_QUOTA_EXCEEDED");
  assert.match(err.message, /Gestão/);
  assert.equal(err.quota.limit, 15);
});

test("getQuotaUsage soma usuários ativos + convites pendentes", async () => {
  const prisma = {
    caminhoes: { count: async () => 12 },
    users: { count: async () => 2 },
    auth_tokens: { count: async () => 1 },
    fiscal_empresas: { count: async () => 1 },
  };
  const usage = await getQuotaUsage(prisma, {
    id: 7,
    billing_exempt: false,
    plan: "starter",
  });
  assert.equal(usage.unlimited, false);
  assert.equal(usage.vehicles.used, 12);
  assert.equal(usage.vehicles.limit, 5);
  assert.equal(usage.users.activeUsers, 2);
  assert.equal(usage.users.pendingInvites, 1);
  assert.equal(usage.users.used, 3);
  assert.equal(usage.users.limit, 2);
  assert.deepEqual(usage.fiscalCnpj, { used: 1, limit: 1 });
});

test("quotasForTenant: empresa antiga no Gestão mantém 8 veículos", () => {
  const antiga = quotasForTenant({
    billing_exempt: false,
    plan: "starter",
    criado_em: new Date("2026-11-01T12:00:00Z"),
  });
  assert.equal(antiga.maxVehicles, 8);
  const nova = quotasForTenant({
    billing_exempt: false,
    plan: "starter",
    criado_em: new Date("2026-12-12T12:00:00Z"),
  });
  assert.equal(nova.maxVehicles, 5);
  const pro = quotasForTenant({
    billing_exempt: false,
    plan: "fiscal",
    criado_em: new Date("2026-11-01T12:00:00Z"),
  });
  assert.equal(pro.maxVehicles, 40);
});

test("limite de CNPJs: 1 no Gestão e Gestão Pro, 5 no Gestão Total, sem limite para isentos", () => {
    assert.equal(quotasForTenant({ plan: "starter" }).maxFiscalCnpj, 1);
    assert.equal(quotasForTenant({ plan: "fiscal" }).maxFiscalCnpj, 1);
    assert.equal(quotasForTenant({ plan: "complete" }).maxFiscalCnpj, 5);
    assert.equal(quotasForTenant({ billing_exempt: true }).maxFiscalCnpj, null);
});

test("limite de CNPJs: mensagem indica o Gestão Total ou o suporte", () => {
    const pro = planQuotaError({ resource: "fiscal_cnpj", used: 1, limit: 1, plan: "fiscal" });
    assert.equal(pro.statusCode, 403);
    assert.match(pro.message, /Gestão Pro atingido \(1\/1 CNPJ emissor\)/);
    assert.match(pro.message, /Gestão Total/);
    const total = planQuotaError({ resource: "fiscal_cnpj", used: 5, limit: 5, plan: "complete" });
    assert.match(total.message, /suporte/);
});
