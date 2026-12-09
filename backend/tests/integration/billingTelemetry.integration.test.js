/**
 * Telemetria com rastreador emprestado: contrato vindo do Stripe liga/desliga o
 * módulo, não é apagado pela renovação do plano e trava a edição manual.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { shouldRunDbTests } from "../helpers/env/jwtAuthDb.js";
import prisma from "../../src/lib/prisma.js";
import { BillingService } from "../../src/services/BillingService.js";
import { upsertSubscription } from "../../src/services/telemetry/telemetryOpsAdmin.js";
import { cleanupTenant } from "../helpers/dbTestFixtures.js";
import { newTenantBillingDefaults } from "../../src/utils/tenantFeatures.js";

const skip = shouldRunDbTests ? false : "Defina RUN_DB_TESTS=1";

async function novaEmpresa(extra = {}) {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return prisma.tenants.create({
    data: {
      nome: `Telemetria ${stamp}`,
      slug: `tel-${stamp}`,
      ativo: true,
      ...newTenantBillingDefaults(5),
      ...extra,
    },
  });
}

async function limpar(tenantId) {
  await prisma.telemetry_subscriptions.deleteMany({ where: { tenant_id: tenantId } });
  await cleanupTenant(tenantId);
}

test("telemetria: contrato do Stripe liga o módulo e grava a fidelidade", { skip }, async () => {
  const tenant = await novaEmpresa({ subscription_status: "active", plan: "starter" });
  const start = Math.floor(new Date("2026-12-10T12:00:00Z").getTime() / 1000);
  const sub = {
    id: `sub_tel_${tenant.id}`,
    customer: `cus_tel_${tenant.id}`,
    status: "active",
    start_date: start,
    metadata: { kind: "telemetria", tenantId: String(tenant.id), caminhoes: "3" },
    items: { data: [{ quantity: 3, price: { id: "price_tel_mensal", unit_amount: 15000 } }] },
  };
  try {
    const row = await BillingService.applyTelemetrySubscription(sub);
    assert.equal(row.status, "active");
    assert.equal(row.seat_limit, 3);
    assert.equal(Number(row.monthly_price), 150);
    assert.equal(Number(row.setup_fee), 500);
    assert.equal(row.modalidade, "comodato");
    assert.equal(row.contract_ends_at.toISOString(), "2027-12-10T12:00:00.000Z");

    let t = await prisma.tenants.findUnique({ where: { id: tenant.id } });
    assert.equal(t.features.telemetria, true);

    // Replay não duplica.
    await BillingService.applyTelemetrySubscription(sub);
    assert.equal(
      await prisma.telemetry_subscriptions.count({ where: { tenant_id: tenant.id } }),
      1,
    );

    // Renovação do plano não desliga a telemetria.
    await BillingService.applySubscription({
      id: `sub_plan_${tenant.id}`,
      customer: `cus_tel_${tenant.id}`,
      status: "active",
      metadata: { tenantId: String(tenant.id), plan: "starter" },
      items: { data: [{ price: { id: "price_test_starter" } }] },
      trial_end: null,
    });
    t = await prisma.tenants.findUnique({ where: { id: tenant.id } });
    assert.equal(t.features.telemetria, true, "plano não pode apagar a telemetria contratada");

    // Status para a tela de assinatura.
    const status = await BillingService.getTelemetryStatus(t);
    assert.equal(status.contrato.caminhoes, 3);
    assert.equal(status.contrato.fidelidadeAte, "2027-12-10T12:00:00.000Z");
    assert.equal(status.podeContratar, false);
    assert.match(status.motivo, /já tem um contrato/);

    // Edição manual bloqueada enquanto o contrato do Stripe vale.
    await assert.rejects(
      () => upsertSubscription(tenant.id, { plan: "basic", seat_limit: 99 }),
      (err) => err.statusCode === 409,
    );

    // Pagamento atrasado mantém o módulo ligado.
    await BillingService.applyTelemetrySubscription({ ...sub, status: "past_due" });
    t = await prisma.tenants.findUnique({ where: { id: tenant.id } });
    assert.equal(t.features.telemetria, true);

    // Cancelamento desliga.
    await BillingService.applyTelemetrySubscription({ ...sub, status: "canceled" });
    t = await prisma.tenants.findUnique({ where: { id: tenant.id } });
    assert.equal(t.features.telemetria, false);
    const after = await BillingService.getTelemetryStatus(t);
    assert.equal(after.contrato, null);
    assert.equal(after.motivo, null, "depois de cancelar pode contratar de novo");
  } finally {
    await limpar(tenant.id);
  }
});

test("telemetria: só contrata quem tem plano ativo ou é isento", { skip }, async () => {
  const trial = await novaEmpresa();
  const isenta = await novaEmpresa({ billing_exempt: true });
  try {
    const a = await BillingService.getTelemetryStatus(trial);
    assert.equal(a.podeContratar, false);
    assert.match(a.motivo, /Assine um plano/);

    const b = await BillingService.getTelemetryStatus(isenta);
    assert.equal(b.motivo, null);
    // Sem preços no Stripe a contratação online fica indisponível.
    assert.equal(b.offer.disponivel, false);
    assert.equal(b.podeContratar, false);

    await assert.rejects(
      () => BillingService.createTelemetryCheckout({ tenantId: isenta.id, caminhoes: 0 }),
      (err) => err.statusCode === 400,
    );
    await assert.rejects(
      () => BillingService.createTelemetryCheckout({ tenantId: isenta.id, caminhoes: 2 }),
      (err) => err.statusCode === 503,
    );
  } finally {
    await limpar(trial.id);
    await limpar(isenta.id);
  }
});
