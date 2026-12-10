import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  PLAN_FEATURES,
  DEFAULT_TENANT_FEATURES,
  TRANS_MOTIN_FEATURES,
  resolveTenantFeatures,
  featuresForPlan,
} from "../../src/utils/tenantFeatures.js";
import {
  PERMISSIONS,
  resolvePermissions,
  hasPermission,
} from "../../src/utils/permissions.js";

describe("feature flag transporte_fiscal", () => {
  it("default false em Starter e ops; Fiscal e Completo abrem o módulo", () => {
    assert.equal(PLAN_FEATURES.starter.transporte_fiscal, false);
    assert.equal(PLAN_FEATURES.ops.transporte_fiscal, false);
    assert.equal(PLAN_FEATURES.fiscal.transporte_fiscal, true);
    assert.equal(PLAN_FEATURES.complete.transporte_fiscal, true);
    assert.equal(DEFAULT_TENANT_FEATURES.transporte_fiscal, false);
    assert.equal(TRANS_MOTIN_FEATURES.transporte_fiscal, false);
    assert.equal(featuresForPlan("starter").transporte_fiscal, false);
    assert.equal(featuresForPlan("complete").transporte_fiscal, true);
  });

  it("não quebra as chaves existentes (ordem_coleta / notas_estoque)", () => {
    // ordem_coleta não entra em plano — só o tenant ABroto (slug).
    assert.equal(PLAN_FEATURES.ops.ordem_coleta, false);
    assert.equal(PLAN_FEATURES.fiscal.notas_estoque, true);
    assert.deepEqual(featuresForPlan("ops"), PLAN_FEATURES.ops);
  });

  it("plano Completo mantém emissão; JSON redundante não altera", () => {
    const f = resolveTenantFeatures({
      billingExempt: false,
      plan: "complete",
      raw: { transporte_fiscal: true },
    });
    assert.equal(f.transporte_fiscal, true);
    assert.equal(f.notas_estoque, true);
    assert.equal(f.ordem_coleta, false);
  });

  it("Starter ignora override que tenta ligar transporte_fiscal", () => {
    const f = resolveTenantFeatures({
      billingExempt: false,
      plan: "starter",
      raw: { transporte_fiscal: true },
    });
    assert.equal(f.transporte_fiscal, false);
  });

  it("sem override, transporte_fiscal continua false", () => {
    const f = resolveTenantFeatures({
      billingExempt: true,
      slug: "abbroto",
      raw: {},
    });
    assert.equal(f.transporte_fiscal, false);
  });
});

describe("permissões fiscais", () => {
  it("admin recebe CTE/MDFE/CIOT read+write", () => {
    const perms = resolvePermissions("admin");
    for (const p of [
      PERMISSIONS.CTE_READ,
      PERMISSIONS.CTE_WRITE,
      PERMISSIONS.MDFE_READ,
      PERMISSIONS.MDFE_WRITE,
      PERMISSIONS.CIOT_READ,
      PERMISSIONS.CIOT_WRITE,
    ]) {
      assert.ok(hasPermission(perms, p), p);
    }
  });

  it("operator NÃO recebe permissões fiscais por padrão", () => {
    const perms = resolvePermissions("operator");
    for (const p of [
      PERMISSIONS.CTE_READ,
      PERMISSIONS.CTE_WRITE,
      PERMISSIONS.MDFE_WRITE,
      PERMISSIONS.CIOT_WRITE,
    ]) {
      assert.equal(hasPermission(perms, p), false, p);
    }
  });

  it("operator pode receber fiscal via users.permissions (extras)", () => {
    const perms = resolvePermissions("operator", [PERMISSIONS.CTE_READ]);
    assert.ok(hasPermission(perms, PERMISSIONS.CTE_READ));
    assert.equal(hasPermission(perms, PERMISSIONS.CTE_WRITE), false);
  });
});

describe("adicional fiscal do plano Gestão", () => {
  const base = { slug: "x", billingExempt: false };

  it("Gestão sem adicional não emite", () => {
    const f = resolveTenantFeatures({ ...base, plan: "starter", raw: {} });
    assert.equal(f.transporte_fiscal, false);
    assert.equal(f.notas_estoque, false);
  });

  it("Gestão com adicional emite CT-e/MDF-e, mas não ganha NF-e/estoque", () => {
    const f = resolveTenantFeatures({ ...base, plan: "starter", raw: { adicional_fiscal: true } });
    assert.equal(f.transporte_fiscal, true);
    assert.equal(f.notas_estoque, false);
  });

  it("adicional vence o padrão do plano gravado no JSON", () => {
    const f = resolveTenantFeatures({
      ...base,
      plan: "starter",
      raw: { transporte_fiscal: false, adicional_fiscal: true },
    });
    assert.equal(f.transporte_fiscal, true);
  });

  it("adicional não libera nada fora do plano Gestão", () => {
    const ops = resolveTenantFeatures({ ...base, plan: "ops", raw: { adicional_fiscal: true } });
    assert.equal(ops.transporte_fiscal, false);
  });

  it("Gestão Pro continua com fiscal", () => {
    const f = resolveTenantFeatures({ ...base, plan: "fiscal", raw: {} });
    assert.equal(f.transporte_fiscal, true);
  });
});
