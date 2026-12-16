import { shouldRunDbTests } from "../helpers/env/jwtAuthDb.js";
import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../../src/app.js";
import prisma from "../../src/lib/prisma.js";
import { cleanupTenant, createSecondaryTenantAdmin, loginWithCredentials } from "../helpers/dbTestFixtures.js";

const skip = shouldRunDbTests ? false : "Defina RUN_DB_TESTS=1 ou rode no CI";
const dia = (n) => new Date(Date.now() - n * 86_400_000);

async function setup(stamp, label) {
  const admin = await createSecondaryTenantAdmin({
    slug: `par-${label}-${stamp}`, email: `par-${label}-${stamp}@saas.test`, nome: `Paradas ${label}`,
    billingExempt: true, features: { ordem_coleta: false, notas_estoque: false },
  });
  const auth = await loginWithCredentials(app, admin.email, admin.password);
  const tid = admin.tenant.id;
  const mk = (sufixo, tipo = "truck") => prisma.caminhoes.create({
    data: { tenant_id: tid, placa: `P${label}${sufixo}${stamp.slice(-3)}`.toUpperCase().slice(0, 7), qtd_pneus: 6, km_atual: 1000, tipo_veiculo: tipo },
  });
  const [c1, c2, c3, carreta] = [await mk("1"), await mk("2"), await mk("3", "cavalo"), await mk("4", "carreta")];
  const motorista = await prisma.motoristas.create({ data: { tenant_id: tid, nome: `Motorista ${label}` } });
  return { auth, tid, c1, c2, c3, carreta, motorista };
}

test("paradas: marcar parado, disponibilidade, liberar e isolamento", { skip }, async () => {
  const stamp = Date.now().toString(36);
  const A = await setup(stamp, "a");
  const B = await setup(stamp, "b");
  try {
    const H = A.auth.authHeader;
    // Caminhão 2 em viagem.
    const v = await request(app).post("/api/viagens").set(H).send({
      caminhao_id: A.c2.id, motorista_id: A.motorista.id, saida_em: dia(1), origem: "Colombo - PR", destino: "Maringá - PR", km_inicial: 1000,
    });
    assert.equal(v.status, 201, v.body?.error);

    const antes = await request(app).get("/api/paradas/disponibilidade").set(H);
    assert.equal(antes.status, 200, antes.body?.error);
    assert.deepEqual(
      { total: antes.body.data.total, parados: antes.body.data.parados, em_viagem: antes.body.data.em_viagem, disponiveis: antes.body.data.disponiveis },
      { total: 3, parados: 0, em_viagem: 1, disponiveis: 2 },
      "carreta não conta",
    );

    const p = await request(app).post("/api/paradas").set(H).send({
      caminhao_id: A.c1.id, motivo: "oficina", descricao: "Troca de embreagem", local: "Oficina do Zé", inicio: dia(3), previsao_saida: dia(1),
    });
    assert.equal(p.status, 201, p.body?.error);
    assert.equal(p.body.data.placa, A.c1.placa);
    assert.equal(p.body.data.aberta, true);
    assert.equal(p.body.data.atrasada, true, "previsão já passou");
    assert.equal(p.body.data.dias_parado, 3);

    const dup = await request(app).post("/api/paradas").set(H).send({ caminhao_id: A.c1.id, motivo: "outro" });
    assert.equal(dup.status, 409, "só uma parada aberta por caminhão");
    const ruim = await request(app).post("/api/paradas").set(H).send({ caminhao_id: A.c3.id, motivo: "oficina", inicio: dia(1), previsao_saida: dia(2) });
    assert.equal(ruim.status, 400, "previsão antes do início");
    const motivoInvalido = await request(app).post("/api/paradas").set(H).send({ caminhao_id: A.c3.id, motivo: "ferias" });
    assert.equal(motivoInvalido.status, 400);

    const disp = (await request(app).get("/api/paradas/disponibilidade").set(H)).body.data;
    assert.equal(disp.parados, 1);
    assert.equal(disp.disponiveis, 1);
    assert.equal(disp.atrasadas, 1);
    assert.equal(disp.paradas[0].descricao, "Troca de embreagem");

    // Nova previsão.
    const ed = await request(app).patch(`/api/paradas/${p.body.data.id}`).set(H).send({ previsao_saida: new Date(Date.now() + 2 * 86_400_000) });
    assert.equal(ed.status, 200, ed.body?.error);
    assert.equal(ed.body.data.atrasada, false);

    // Outra empresa não vê nem libera.
    const HB = B.auth.authHeader;
    assert.equal((await request(app).post(`/api/paradas/${p.body.data.id}/liberar`).set(HB).send({})).status, 404);
    assert.equal((await request(app).post("/api/paradas").set(HB).send({ caminhao_id: A.c3.id, motivo: "oficina" })).status, 404);
    assert.equal((await request(app).get("/api/paradas").set(HB)).body.data.length, 0);

    const lib = await request(app).post(`/api/paradas/${p.body.data.id}/liberar`).set(H).send({});
    assert.equal(lib.status, 200, lib.body?.error);
    assert.equal(lib.body.data.aberta, false);
    assert.ok(lib.body.data.liberado_por);
    assert.equal((await request(app).post(`/api/paradas/${p.body.data.id}/liberar`).set(H).send({})).status, 409);

    const depois = (await request(app).get("/api/paradas/disponibilidade").set(H)).body.data;
    assert.equal(depois.parados, 0);
    assert.equal(depois.disponiveis, 2);

    const hist = await request(app).get("/api/paradas").query({ caminhao_id: A.c1.id }).set(H);
    assert.equal(hist.body.data.length, 1);
    assert.equal((await request(app).get("/api/paradas").query({ abertas: "1" }).set(H)).body.data.length, 0);

    const del = await request(app).delete(`/api/paradas/${p.body.data.id}`).set(H);
    assert.equal(del.status, 200);
  } finally {
    await cleanupTenant(A.tid);
    await cleanupTenant(B.tid);
  }
});
