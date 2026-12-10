/**
 * Pacote mensal para o contador: CT-e/MDF-e do mês (com arquivos) e gastos.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { shouldRunDbTests } from "../helpers/env/jwtAuthDb.js";
import prisma from "../../src/lib/prisma.js";
import { ContadorService, periodoDoMes } from "../../src/services/ContadorService.js";
import { UPLOADS_ROOT } from "../../src/utils/uploadPaths.js";
import { cleanupTenant } from "../helpers/dbTestFixtures.js";
import { newTenantBillingDefaults, resolveTenantFeatures } from "../../src/utils/tenantFeatures.js";
import { PERMISSIONS } from "../../src/utils/permissions.js";

const skip = shouldRunDbTests ? false : "Defina RUN_DB_TESTS=1";

const TODAS = [PERMISSIONS.CTE_READ, PERMISSIONS.MDFE_READ, PERMISSIONS.GASTOS_READ, PERMISSIONS.REPORTS_READ];

test("periodoDoMes usa o horário de Brasília e rejeita formato inválido", () => {
  const { inicio, fim, inicioDia, fimDia } = periodoDoMes("2026-12");
  assert.equal(inicio.toISOString(), "2026-12-01T03:00:00.000Z");
  assert.equal(fim.toISOString(), "2027-01-01T03:00:00.000Z");
  assert.equal(inicioDia.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(fimDia.toISOString(), "2027-01-01T00:00:00.000Z");
  assert.throws(() => periodoDoMes("2026-13"), (e) => e.statusCode === 400);
});

test("plano: Gestão não tem pacote; Gestão Pro, Gestão Total e isentos têm", () => {
  const f = (plan, billingExempt = false) =>
    resolveTenantFeatures({ raw: {}, slug: "x", billingExempt, plan }).pacote_contador;
  assert.equal(f("starter"), false);
  assert.equal(f("fiscal"), true);
  assert.equal(f("complete"), true);
  assert.equal(f(null, true), true);
});

test("monta o pacote do mês com arquivos, resumos e gastos", { skip }, async () => {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const t = await prisma.tenants.create({
    data: { nome: `Contador ${stamp}`, slug: `cont-${stamp}`, ativo: true, ...newTenantBillingDefaults(5), plan: "fiscal", subscription_status: "active" },
  });
  const dir = path.join(UPLOADS_ROOT, "fiscal", "cte", String(t.id));
  try {
    const cam = await prisma.caminhoes.create({ data: { tenant_id: t.id, placa: `CT${stamp.slice(-5).toUpperCase()}`, qtd_pneus: 6 } });
    const cli = await prisma.fiscal_clientes.create({ data: { tenant_id: t.id, razao_social: "Cliente; Teste", cnpj_cpf: "11222333000181" } });
    await fs.mkdir(dir, { recursive: true });
    const chave = "41261211222333000181570010000000011000000010";
    await fs.writeFile(path.join(dir, `${chave}.xml`), "<cte/>");
    const base = { tenant_id: t.id, cliente_id: cli.id, serie: "1" };
    await prisma.fiscal_ctes.createMany({
      data: [
        { ...base, numero: "1", status: "processado", chave_acesso: chave, data_emissao: new Date("2026-11-01T03:30:00Z"), valor_frete: 1000, icms_valor: 120, xml_path: `fiscal/cte/${t.id}/${chave}.xml` },
        { ...base, numero: "2", status: "cancelado", data_emissao: new Date("2026-11-15T12:00:00Z"), valor_frete: 500 },
        // Fora do mês (30/11 23h em Brasília conta; 01/12 01h em Brasília não).
        { ...base, numero: "3", status: "processado", data_emissao: new Date("2026-12-01T04:00:00Z"), valor_frete: 999 },
        { ...base, numero: "4", status: "rascunho", data_emissao: new Date("2026-11-10T12:00:00Z"), valor_frete: 999 },
      ],
    });
    await prisma.fiscal_mdfes.create({ data: { tenant_id: t.id, numero: "7", serie: "1", status: "encerrado", caminhao_id: cam.id, data_emissao: new Date("2026-11-20T12:00:00Z") } });
    await prisma.gastos.createMany({
      data: [
        { tenant_id: t.id, caminhao_id: cam.id, valor: 350.5, data_gasto: new Date("2026-11-01"), descricao: "Diesel" },
        { tenant_id: t.id, caminhao_id: cam.id, valor: 100, data_gasto: new Date("2026-11-30"), descricao: "Pedágio" },
        { tenant_id: t.id, caminhao_id: cam.id, valor: 999, data_gasto: new Date("2026-12-01"), descricao: "Fora" },
      ],
    });
    const features = { transporte_fiscal: true };
    const actor = { permissions: TODAS };

    const resumo = await ContadorService.resumo(t.id, actor, features, "2026-11");
    assert.deepEqual(resumo.cte, { qtd: 2, cancelados: 1, valor_frete: 1000, icms: 120 });
    assert.deepEqual(resumo.mdfe, { qtd: 1, cancelados: 0 });
    assert.deepEqual(resumo.gastos, { qtd: 2, total: 450.5 });

    const pacote = await ContadorService.montar(t.id, actor, features, "2026-11", "Transp X");
    assert.deepEqual(pacote.arquivos.map((a) => a.nome), [`CT-e/xml/${chave}.xml`]);
    const txt = Object.fromEntries(pacote.textos.map((x) => [x.nome, x.conteudo]));
    assert.ok(txt["CT-e/resumo-cte.csv"].startsWith("﻿Número;"));
    assert.match(txt["CT-e/resumo-cte.csv"], /"Cliente; Teste";11222333000181/);
    assert.match(txt["CT-e/resumo-cte.csv"], /1000,00/);
    assert.match(txt["MDF-e/resumo-mdfe.csv"], new RegExp(`;Encerrado;${cam.placa};`));
    assert.match(txt["gastos.csv"], /01\/11\/2026;CT/);
    assert.doesNotMatch(txt["gastos.csv"], /Fora/);
    assert.match(txt["LEIA-ME.txt"], /11\/2026 — Transp X/);
    assert.match(txt["LEIA-ME.txt"], /NÃO entraram/);

    // Sem permissão fiscal: só gastos.
    const soGastos = await ContadorService.montar(t.id, { permissions: [PERMISSIONS.GASTOS_READ] }, features, "2026-11");
    assert.deepEqual(soGastos.textos.map((x) => x.nome).sort(), ["LEIA-ME.txt", "gastos.csv"]);
    // Sem módulo fiscal: CT-e/MDF-e ficam de fora mesmo com permissão.
    const semFiscal = await ContadorService.resumo(t.id, actor, { transporte_fiscal: false }, "2026-11");
    assert.equal(semFiscal.cte, null);
    await assert.rejects(() => ContadorService.montar(t.id, { permissions: [] }, features, "2026-11"), (e) => e.statusCode === 403);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await prisma.gastos.deleteMany({ where: { tenant_id: t.id } });
    await prisma.fiscal_mdfes.deleteMany({ where: { tenant_id: t.id } });
    await prisma.fiscal_ctes.deleteMany({ where: { tenant_id: t.id } });
    await prisma.fiscal_clientes.deleteMany({ where: { tenant_id: t.id } });
    await prisma.caminhoes.deleteMany({ where: { tenant_id: t.id } });
    await cleanupTenant(t.id);
  }
});
