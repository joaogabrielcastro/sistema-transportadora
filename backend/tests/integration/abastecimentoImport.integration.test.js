import { shouldRunDbTests } from "../helpers/env/jwtAuthDb.js";
import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../../src/app.js";
import prisma from "../../src/lib/prisma.js";
import { cleanupTenant, createSecondaryTenantAdmin, loginWithCredentials } from "../helpers/dbTestFixtures.js";

const skip = shouldRunDbTests ? false : "Defina RUN_DB_TESTS=1 ou rode no CI";

test("importar abastecimentos: análise, duplicados, km e isolamento", { skip }, async () => {
  const stamp = Date.now().toString(36);
  const mk = async (label) => {
    const admin = await createSecondaryTenantAdmin({
      slug: `abs-${label}-${stamp}`, email: `abs-${label}-${stamp}@saas.test`, nome: `Abast ${label}`,
      billingExempt: true, features: { ordem_coleta: false, notas_estoque: false },
    });
    const auth = await loginWithCredentials(app, admin.email, admin.password);
    const placa = `AB${label.toUpperCase()}${stamp.slice(-4)}`.toUpperCase().slice(0, 7);
    const c = await prisma.caminhoes.create({
      data: { tenant_id: admin.tenant.id, placa, qtd_pneus: 6, km_atual: 100000 },
    });
    return { admin, auth, c, placa };
  };
  const A = await mk("a");
  const B = await mk("b");
  try {
    const H = A.auth.authHeader;
    const linhas = [
      { linha: 2, data: "01/12/2026", placa: A.placa.toLowerCase(), litros: "300,5", valor: "1.802,99", km: "100.500", posto: "Posto Rodovia" },
      { linha: 3, data: "03/12/2026", placa: A.placa, litros: "250", valor: "1500", km: "101200" },
      { linha: 4, data: "03/12/2026", placa: A.placa, litros: "250", valor: "1500", km: "101200" },
      { linha: 5, data: "31/02/2026", placa: A.placa, litros: "10", valor: "60" },
      { linha: 6, data: "04/12/2026", placa: B.placa, litros: "10", valor: "60" },
    ];
    const an = await request(app).post("/api/gastos/importar-abastecimentos/analisar").set(H).send({ linhas });
    assert.equal(an.status, 200, an.body?.error);
    const st = an.body.data.linhas.map((l) => l.status);
    assert.deepEqual(st, ["ok", "ok", "duplicado", "erro", "erro"]);
    assert.match(an.body.data.linhas[4].motivo, /não está na frota/, "placa de outra empresa não vale");
    assert.equal(an.body.data.resumo.ok, 2);
    assert.equal(await prisma.gastos.count({ where: { tenant_id: A.admin.tenant.id } }), 0, "análise não grava");

    const imp = await request(app).post("/api/gastos/importar-abastecimentos").set(H).send({ linhas });
    assert.equal(imp.status, 201, imp.body?.error);
    assert.equal(imp.body.data.importados, 2);
    const gastos = await prisma.gastos.findMany({ where: { tenant_id: A.admin.tenant.id }, orderBy: { data_gasto: "asc" } });
    assert.equal(gastos.length, 2);
    assert.equal(Number(gastos[0].quantidade_combustivel), 300.5);
    assert.equal(Number(gastos[0].valor), 1802.99);
    assert.equal(gastos[0].fornecedor, "Posto Rodovia");
    const cam = await prisma.caminhoes.findUnique({ where: { id: A.c.id } });
    assert.equal(cam.km_atual, 101200, "km do caminhão avança");

    const de_novo = await request(app).post("/api/gastos/importar-abastecimentos/analisar").set(H).send({ linhas: linhas.slice(0, 2) });
    assert.deepEqual(de_novo.body.data.linhas.map((l) => l.status), ["duplicado", "duplicado"], "não importa duas vezes");

    const vazio = await request(app).post("/api/gastos/importar-abastecimentos/analisar").set(H).send({ linhas: [] });
    assert.equal(vazio.status, 400);
  } finally {
    await cleanupTenant(A.admin.tenant.id);
    await cleanupTenant(B.admin.tenant.id);
  }
});
