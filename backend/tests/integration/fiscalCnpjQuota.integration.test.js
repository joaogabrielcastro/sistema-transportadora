/**
 * Limite de CNPJs emissores por plano: 1 no Gestão e Gestão Pro, 5 no Gestão Total.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { shouldRunDbTests } from "../helpers/env/jwtAuthDb.js";
import prisma from "../../src/lib/prisma.js";
import { FiscalEmpresaService } from "../../src/services/fiscal/FiscalEmpresaService.js";
import { cleanupTenant } from "../helpers/dbTestFixtures.js";
import { newTenantBillingDefaults } from "../../src/utils/tenantFeatures.js";

const skip = shouldRunDbTests ? false : "Defina RUN_DB_TESTS=1";

async function novaEmpresa(extra = {}) {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return prisma.tenants.create({
    data: {
      nome: `CNPJ ${stamp}`,
      slug: `cnpj-${stamp}`,
      ativo: true,
      ...newTenantBillingDefaults(5),
      subscription_status: "active",
      ...extra,
    },
  });
}

async function limpar(tenantId) {
  await prisma.fiscal_empresas.deleteMany({ where: { tenant_id: tenantId } });
  await cleanupTenant(tenantId);
}

const A = { cnpj: "11.222.333/0001-81", razao_social: "Transportes A" };
const B = { cnpj: "11.444.777/0001-61", razao_social: "Transportes B" };

test("Gestão Pro: segundo CNPJ ativo é bloqueado; inativo passa e não ativa", { skip }, async () => {
  const t = await novaEmpresa({ plan: "fiscal" });
  try {
    await FiscalEmpresaService.create(t.id, A);
    await assert.rejects(
      () => FiscalEmpresaService.create(t.id, B),
      (err) => err.statusCode === 403 && err.code === "PLAN_QUOTA_EXCEEDED" && /Gestão Total/.test(err.message),
    );
    const inativa = await FiscalEmpresaService.create(t.id, { ...B, ativo: false });
    await assert.rejects(
      () => FiscalEmpresaService.update(t.id, inativa.id, { ativo: true }),
      (err) => err.code === "PLAN_QUOTA_EXCEEDED",
    );
    // Editar a empresa ativa continua permitido.
    const [ativa] = await prisma.fiscal_empresas.findMany({ where: { tenant_id: t.id, ativo: true } });
    await FiscalEmpresaService.update(t.id, ativa.id, { razao_social: "Transportes A Ltda" });
  } finally {
    await limpar(t.id);
  }
});

test("Gestão Total e isentos podem ter mais de um CNPJ", { skip }, async () => {
  const total = await novaEmpresa({ plan: "complete" });
  const isenta = await novaEmpresa({ billing_exempt: true, plan: null });
  try {
    await FiscalEmpresaService.create(total.id, A);
    await FiscalEmpresaService.create(total.id, B);
    await FiscalEmpresaService.create(isenta.id, A);
    await FiscalEmpresaService.create(isenta.id, B);
    assert.equal(await prisma.fiscal_empresas.count({ where: { tenant_id: total.id, ativo: true } }), 2);
  } finally {
    await limpar(total.id);
    await limpar(isenta.id);
  }
});
