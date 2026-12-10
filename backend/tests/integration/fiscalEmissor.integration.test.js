/**
 * Escolha do CNPJ emissor: com um ativo vale ele; com mais de um é preciso
 * escolher; empresa desativada não emite.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { shouldRunDbTests } from "../helpers/env/jwtAuthDb.js";
import prisma from "../../src/lib/prisma.js";
import { resolveEmpresaCteMdfe } from "../../src/services/fiscal/fiscalShared.js";
import { encryptSecret } from "../../src/utils/fiscalCrypto.js";
import { cleanupTenant } from "../helpers/dbTestFixtures.js";
import { newTenantBillingDefaults } from "../../src/utils/tenantFeatures.js";

process.env.FISCAL_SECRETS_KEY = process.env.FISCAL_SECRETS_KEY || "integration-fiscal-secrets-key";

const skip = shouldRunDbTests ? false : "Defina RUN_DB_TESTS=1";

test("resolve o CNPJ emissor conforme quantos estão ativos", { skip }, async () => {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const t = await prisma.tenants.create({
    data: { nome: `Emissor ${stamp}`, slug: `emissor-${stamp}`, ativo: true, ...newTenantBillingDefaults(5), billing_exempt: true },
  });
  const base = { tenant_id: t.id, cte_mdfe_provider_token: encryptSecret("tok"), crt: 3 };
  try {
    const a = await prisma.fiscal_empresas.create({ data: { ...base, cnpj: "11222333000181", razao_social: "A", ativo: true } });
    assert.equal((await resolveEmpresaCteMdfe(t.id)).empresa.id, a.id);

    const b = await prisma.fiscal_empresas.create({ data: { ...base, cnpj: "11444777000161", razao_social: "B", ativo: true } });
    await assert.rejects(() => resolveEmpresaCteMdfe(t.id), /escolha no campo "CNPJ emissor"/);
    assert.equal((await resolveEmpresaCteMdfe(t.id, b.id)).empresa.id, b.id);

    await prisma.fiscal_empresas.update({ where: { id: b.id }, data: { ativo: false } });
    await assert.rejects(() => resolveEmpresaCteMdfe(t.id, b.id), /está desativada/);
    assert.equal((await resolveEmpresaCteMdfe(t.id)).empresa.id, a.id);
  } finally {
    await prisma.fiscal_empresas.deleteMany({ where: { tenant_id: t.id } });
    await cleanupTenant(t.id);
  }
});
