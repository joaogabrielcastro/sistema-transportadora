/**
 * Ranking de motoristas: km e consumo da telemetria, eventos de condução e nota.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { shouldRunDbTests } from "../helpers/env/jwtAuthDb.js";
import prisma from "../../src/lib/prisma.js";
import { rankingMotoristas, notaConducao, KM_MINIMO } from "../../src/services/telemetry/telemetryDriverRanking.js";
import { cleanupTenant } from "../helpers/dbTestFixtures.js";
import { resolveTenantFeatures } from "../../src/utils/tenantFeatures.js";

const skip = shouldRunDbTests ? false : "Defina RUN_DB_TESTS=1";

test("nota: 100 sem eventos, cai com eventos a cada 100 km, nula com pouco km", () => {
  assert.equal(notaConducao({}, 200), 100);
  // 2 frenagens em 200 km = 1 por 100 km = -6
  assert.equal(notaConducao({ harsh_braking: 2 }, 200), 94);
  assert.equal(notaConducao({ overspeed: 50 }, 100), 0);
  assert.equal(notaConducao({}, KM_MINIMO - 1), null);
});

test("plano: só Gestão Total e isentos", () => {
  const f = (plan, ex = false) => resolveTenantFeatures({ raw: {}, slug: "x", billingExempt: ex, plan }).ranking_motoristas;
  assert.equal(f("starter"), false);
  assert.equal(f("fiscal"), false);
  assert.equal(f("complete"), true);
  assert.equal(f(null, true), true);
});

test("ranking ordena pela nota e soma km e litros por motorista", { skip }, async () => {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const t = await prisma.tenants.create({ data: { nome: `Rank ${stamp}`, slug: `rank-${stamp}`, ativo: true, billing_exempt: true } });
  try {
    const cam = await prisma.caminhoes.create({ data: { tenant_id: t.id, placa: `RK${stamp.slice(-5).toUpperCase()}`, qtd_pneus: 6 } });
    const dev = await prisma.telemetry_devices.create({ data: { tenant_id: t.id, external_id: `imei-${stamp}`, credential_hash: `h-${stamp}` } });
    const [ana, beto, caio] = await Promise.all(
      ["Ana", "Beto", "Caio"].map((nome) => prisma.motoristas.create({ data: { tenant_id: t.id, nome } })),
    );
    const base = new Date("2026-11-10T10:00:00Z").getTime();
    const pontos = [];
    let odo = 1000;
    let litros = 500;
    let i = 0;
    // Ana dirige 300 km (30 pontos de 10 km, 3 l cada = 3,33 km/l).
    for (let k = 0; k <= 30; k++) pontos.push({ m: ana.id, odo: odo + k * 10, l: litros + k * 3 });
    odo += 300; litros += 90;
    // Troca de motorista: o trecho entre motoristas diferentes não conta para ninguém.
    odo += 10; litros += 3;
    // Beto dirige 200 km.
    for (let k = 0; k <= 20; k++) pontos.push({ m: beto.id, odo: odo + k * 10, l: litros + k * 4 });
    odo += 200;
    // Salto de odômetro (falha): ignorado.
    pontos.push({ m: beto.id, odo: odo + 5000, l: null });
    // Caio dirige só 20 km: fica sem nota.
    for (let k = 0; k <= 2; k++) pontos.push({ m: caio.id, odo: odo + 6000 + k * 10, l: null });
    await prisma.telemetry_events.createMany({
      data: pontos.map((p) => ({
        tenant_id: t.id, device_id: dev.id, caminhao_id: cam.id, motorista_id: p.m, event_id: `e${i}`,
        registrado_em: new Date(base + i++ * 60000), recebido_em: new Date(), odometro_km: p.odo,
        fuel_consumed_l: p.l, velocidade_kmh: 80,
      })),
    });
    const ev = (m, tipo, n) => Array.from({ length: n }, (_, k) => ({
      tenant_id: t.id, device_id: dev.id, caminhao_id: cam.id, motorista_id: m, tipo,
      event_key: `${m}-${tipo}-${k}`, ocorrido_em: new Date(base + 3600000),
    }));
    await prisma.telemetry_driving_events.createMany({
      data: [...ev(ana.id, "harsh_braking", 3), ...ev(beto.id, "overspeed", 2), ...ev(beto.id, "unplug", 5)],
    });

    const r = await rankingMotoristas(t.id, { from: "2026-11-01T03:00:00Z", to: "2026-12-01T03:00:00Z" });
    assert.deepEqual(r.ranking.map((l) => [l.nome, l.km, l.nota, l.posicao]), [
      ["Ana", 300, 94, 1], // 3 frenagens/300 km = 1 por 100 km → -6
      ["Beto", 200, 90, 2], // 2 excessos/200 km = 1 por 100 km → -10
    ]);
    assert.equal(r.ranking[0].km_por_litro, 3.33);
    assert.equal(r.ranking[1].km_por_litro, 2.5);
    assert.equal(r.ranking[1].eventos_total, 2); // "unplug" não pesa na nota
    assert.deepEqual(r.sem_km_suficiente.map((l) => [l.nome, l.km, l.nota]), [["Caio", 20, null]]);
    assert.equal(r.media_nota, 92);

    const fora = await rankingMotoristas(t.id, { from: "2026-12-01T03:00:00Z", to: "2026-12-31T03:00:00Z" });
    assert.equal(fora.ranking.length, 0);
  } finally {
    await prisma.telemetry_driving_events.deleteMany({ where: { tenant_id: t.id } });
    await prisma.telemetry_events.deleteMany({ where: { tenant_id: t.id } });
    await prisma.telemetry_devices.deleteMany({ where: { tenant_id: t.id } });
    await prisma.motoristas.deleteMany({ where: { tenant_id: t.id } });
    await prisma.caminhoes.deleteMany({ where: { tenant_id: t.id } });
    await cleanupTenant(t.id);
  }
});
