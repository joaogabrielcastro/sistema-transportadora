import { shouldRunDbTests } from "../helpers/env/jwtAuthDb.js";
import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../../src/app.js";
import prisma from "../../src/lib/prisma.js";
import { cleanupTenant, createSecondaryTenantAdmin, loginWithCredentials } from "../helpers/dbTestFixtures.js";

const skip = shouldRunDbTests ? false : "Defina RUN_DB_TESTS=1 ou rode no CI";

const diaMenos = (n) => new Date(Date.now() - n * 86400_000).toISOString().slice(0, 10);

async function setup(stamp, label, opts = {}) {
  const admin = await createSecondaryTenantAdmin({
    slug: `cp-${label}-${stamp}`,
    email: `cp-${label}-${stamp}@saas.test`,
    nome: `Contas ${label}`,
    features: { ordem_coleta: false, notas_estoque: false, contas_pagar: true },
    ...opts,
  });
  const auth = await loginWithCredentials(app, admin.email, admin.password);
  const tid = admin.tenant.id;
  const caminhao = await prisma.caminhoes.create({
    data: { tenant_id: tid, placa: `P${label}${stamp.slice(-5)}`.toUpperCase().slice(0, 7), qtd_pneus: 6, km_atual: 1000, tipo_veiculo: "truck" },
  });
  return { auth, tid, caminhao };
}

test("contas a pagar: parcelas, pagar, desfazer, isolamento e plano", { skip }, async () => {
  const stamp = Date.now().toString(36);
  const A = await setup(stamp, "a");
  const B = await setup(stamp, "b");
  // Escondido por padrão: empresa sem o liga-desliga não acessa.
  const C = await setup(stamp, "c", { features: { ordem_coleta: false } });
  // Ligado por empresa vale também em empresa cobrada (como a telemetria).
  const D = await setup(stamp, "d", { billingExempt: false, plan: "starter", subscriptionStatus: "active" });
  const tipo = (await prisma.tipos_gastos.findFirst({ select: { id: true } }))
    ?? (await prisma.tipos_gastos.create({ data: { nome_tipo: `Teste ${stamp}` } }));
  try {
    const H = A.auth.authHeader;
    // 3 parcelas mensais; a primeira venceu há 10 dias.
    const criado = await request(app).post("/api/contas-pagar").set(H).send({
      descricao: "Parcela do caminhão", fornecedor: "Banco Volvo", tipo_gasto_id: tipo.id,
      caminhao_id: A.caminhao.id, valor: 1500.5, vencimento: diaMenos(10), parcelas: 3,
    });
    assert.equal(criado.status, 201, criado.body?.error);
    assert.equal(criado.body.data.criadas, 3);
    assert.equal(criado.body.data.valor_total, 4501.5);

    // Conta da empresa, sem veículo.
    const semVeiculo = await request(app).post("/api/contas-pagar").set(H).send({
      descricao: "Aluguel do pátio", tipo_gasto_id: tipo.id, valor: 800, vencimento: diaMenos(-3),
    });
    assert.equal(semVeiculo.status, 201, semVeiculo.body?.error);

    // Validações.
    assert.equal((await request(app).post("/api/contas-pagar").set(H).send({ descricao: "X", tipo_gasto_id: tipo.id, valor: 10, vencimento: diaMenos(0) })).status, 400);
    assert.equal((await request(app).post("/api/contas-pagar").set(H).send({ descricao: "Zero", tipo_gasto_id: tipo.id, valor: 0, vencimento: diaMenos(0) })).status, 400);
    assert.equal((await request(app).post("/api/contas-pagar").set(H).send({ descricao: "Outro", tipo_gasto_id: tipo.id, valor: 10, vencimento: diaMenos(0), caminhao_id: B.caminhao.id })).status, 400);

    let lista = (await request(app).get("/api/contas-pagar").set(H)).body.data;
    assert.equal(lista.totais.qtd, 4);
    assert.equal(lista.totais.a_pagar, 5301.5);
    assert.equal(lista.totais.vencido, 1500.5);
    assert.equal(lista.totais.proximos, 800);
    const parcelas = lista.contas.filter((c) => c.parcela);
    assert.equal(parcelas.length, 3);
    assert.deepEqual(parcelas.map((c) => c.parcela.num), [1, 2, 3]);
    assert.equal(parcelas[0].situacao, "vencido");
    assert.equal(parcelas[0].descricao, "Parcela do caminhão (1/3)");
    assert.equal(lista.fornecedores[0].fornecedor, "Banco Volvo");
    assert.equal(lista.contas.find((c) => !c.parcela).placa, null);

    // Filtro por situação.
    const vencidas = (await request(app).get("/api/contas-pagar?situacao=vencido").set(H)).body.data.contas;
    assert.equal(vencidas.length, 1);

    // Pagar: não aceita data futura; depois entra no pago dos últimos 30 dias.
    const id = parcelas[0].id;
    assert.equal((await request(app).post(`/api/contas-pagar/${id}/pagar`).set(H).send({ pago_em: diaMenos(-2) })).status, 400);
    const pago = await request(app).post(`/api/contas-pagar/${id}/pagar`).set(H).send({ pago_em: diaMenos(1) });
    assert.equal(pago.status, 200, pago.body?.error);
    assert.equal(pago.body.data.situacao, "pago");
    assert.equal((await request(app).post(`/api/contas-pagar/${id}/pagar`).set(H).send({ pago_em: diaMenos(1) })).status, 409);
    lista = (await request(app).get("/api/contas-pagar").set(H)).body.data;
    assert.equal(lista.totais.qtd, 3);
    assert.equal(lista.pago_30d.valor, 1500.5);
    const pagas = (await request(app).get("/api/contas-pagar?situacao=pago").set(H)).body.data.contas;
    assert.deepEqual(pagas.map((c) => c.id), [id]);

    // Outra empresa não enxerga nem paga.
    assert.equal((await request(app).post(`/api/contas-pagar/${id}/desfazer`).set(B.auth.authHeader)).status, 404);
    assert.equal((await request(app).get("/api/contas-pagar").set(B.auth.authHeader)).body.data.totais.qtd, 0);

    // Desfazer volta para em aberto.
    const desfeito = await request(app).post(`/api/contas-pagar/${id}/desfazer`).set(H);
    assert.equal(desfeito.status, 200, desfeito.body?.error);
    assert.equal(desfeito.body.data.situacao, "vencido");

    // Sugestão de fornecedores.
    assert.deepEqual((await request(app).get("/api/contas-pagar/fornecedores").set(H)).body.data, ["Banco Volvo"]);

    // Sem contas_pagar ligado na empresa: bloqueado.
    assert.equal((await request(app).get("/api/contas-pagar").set(C.auth.authHeader)).status, 403);
    assert.equal((await request(app).get("/api/contas-pagar").set(D.auth.authHeader)).status, 200);
  } finally {
    for (const t of [A, B, C, D]) await cleanupTenant(t.tid);
  }
});
