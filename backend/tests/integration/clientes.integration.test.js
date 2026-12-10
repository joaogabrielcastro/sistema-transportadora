import { shouldRunDbTests } from "../helpers/env/jwtAuthDb.js";
import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../../src/app.js";
import prisma from "../../src/lib/prisma.js";
import { cleanupTenant, createSecondaryTenantAdmin, loginWithCredentials } from "../helpers/dbTestFixtures.js";

const skip = shouldRunDbTests ? false : "Defina RUN_DB_TESTS=1 ou rode no CI";

async function setup(stamp, label) {
  const admin = await createSecondaryTenantAdmin({
    slug: `cli-${label}-${stamp}`,
    email: `cli-${label}-${stamp}@saas.test`,
    nome: `Clientes ${label}`,
    billingExempt: true,
    features: { ordem_coleta: false, notas_estoque: false },
  });
  const auth = await loginWithCredentials(app, admin.email, admin.password);
  const tid = admin.tenant.id;
  const caminhao = await prisma.caminhoes.create({
    data: { tenant_id: tid, placa: `C${label}${stamp.slice(-5)}`.toUpperCase().slice(0, 7), qtd_pneus: 6, km_atual: 1000, tipo_veiculo: "truck" },
  });
  const motorista = await prisma.motoristas.create({ data: { tenant_id: tid, nome: `Motorista ${label}` } });
  return { auth, tid, caminhao, motorista };
}

test("clientes: cadastro, viagens ligadas ao cliente, resumo e isolamento", { skip }, async () => {
  const stamp = Date.now().toString(36);
  const A = await setup(stamp, "a");
  const B = await setup(stamp, "b");
  try {
    const H = A.auth.authHeader;
    const criado = await request(app).post("/api/clientes").set(H).send({
      razao_social: "Cerealista Teste Ltda", nome_fantasia: "Cerealista", cnpj_cpf: "11.222.333/0001-81",
      cidade: "Ponta Grossa", uf: "pr", prazo_pagamento_dias: 30,
    });
    assert.equal(criado.status, 201, criado.body?.error);
    const cli = criado.body.data;
    assert.equal(cli.nome, "Cerealista");
    assert.equal(cli.cnpj_cpf, "11222333000181");
    assert.equal(cli.uf, "PR");

    // Nome e CNPJ repetidos são recusados; CNPJ inválido também.
    assert.equal((await request(app).post("/api/clientes").set(H).send({ razao_social: "cerealista teste ltda" })).status, 409);
    assert.equal((await request(app).post("/api/clientes").set(H).send({ razao_social: "Outro", cnpj_cpf: "11222333000181" })).status, 409);
    assert.equal((await request(app).post("/api/clientes").set(H).send({ razao_social: "Outro", cnpj_cpf: "11222333000100" })).status, 400);

    const saida = new Date(Date.now() - 3 * 86400_000);
    const base = { caminhao_id: A.caminhao.id, motorista_id: A.motorista.id, saida_em: saida, origem: "Curitiba", destino: "Santos", km_inicial: 1000, iniciar: false };
    // Pelo id: o nome da viagem vem do cadastro.
    const v1 = await request(app).post("/api/viagens").set(H).send({ ...base, cliente_id: cli.id, valor_frete: 5000, frete_vencimento: "2020-01-10" });
    assert.equal(v1.status, 201, v1.body?.error);
    assert.equal(v1.body.data.cliente_id, cli.id);
    assert.equal(v1.body.data.cliente_nome, "Cerealista");
    // Pelo nome fantasia digitado: encontra o mesmo cliente.
    const v2 = await request(app).post("/api/viagens").set(H).send({ ...base, cliente_nome: "cerealista", valor_frete: 3000 });
    assert.equal(v2.body.data.cliente_id, cli.id);
    // Nome novo: cadastra o cliente.
    const v3 = await request(app).post("/api/viagens").set(H).send({ ...base, cliente_nome: "Madeireira Nova" });
    const novo = await prisma.fiscal_clientes.findFirst({ where: { tenant_id: A.tid, razao_social: "Madeireira Nova" } });
    assert.ok(novo);
    assert.equal(v3.body.data.cliente_id, novo.id);

    const lista = await request(app).get("/api/clientes").set(H);
    assert.equal(lista.status, 200);
    const linha = lista.body.data.find((c) => c.id === cli.id);
    assert.equal(linha.viagens, 2);
    assert.equal(linha.frete_total, 8000);
    assert.equal(linha.em_aberto, 8000);
    assert.equal(linha.vencido, 5000);

    const det = await request(app).get(`/api/clientes/${cli.id}`).set(H);
    assert.equal(det.body.data.ultimas_viagens.length, 2);

    // Renomear o cliente atualiza o nome mostrado nas viagens.
    const ren = await request(app).patch(`/api/clientes/${cli.id}`).set(H).send({ nome_fantasia: "Cerealista PG" });
    assert.equal(ren.status, 200);
    const v1db = await prisma.viagens.findUnique({ where: { id: v1.body.data.id } });
    assert.equal(v1db.cliente_nome, "Cerealista PG");

    // Com viagens, não exclui: pede para desativar.
    const del = await request(app).delete(`/api/clientes/${cli.id}`).set(H);
    assert.equal(del.status, 409);
    const desat = await request(app).patch(`/api/clientes/${cli.id}`).set(H).send({ ativo: false });
    assert.equal(desat.body.data.ativo, false);
    const ativos = await request(app).get("/api/clientes").set(H);
    assert.ok(!ativos.body.data.some((c) => c.id === cli.id));

    // Cliente sem uso pode ser excluído.
    const solto = await request(app).post("/api/clientes").set(H).send({ razao_social: "Sem Uso" });
    assert.equal((await request(app).delete(`/api/clientes/${solto.body.data.id}`).set(H)).status, 200);

    // Isolamento: outra empresa não vê nem usa o cliente.
    assert.equal((await request(app).get(`/api/clientes/${cli.id}`).set(B.auth.authHeader)).status, 404);
    const vb = await request(app).post("/api/viagens").set(B.auth.authHeader).send({
      caminhao_id: B.caminhao.id, motorista_id: B.motorista.id, saida_em: saida, origem: "Curitiba", destino: "Santos", km_inicial: 1000, cliente_id: cli.id,
    });
    assert.equal(vb.status, 404);
  } finally {
    for (const t of [A, B]) {
      await prisma.viagem_historico.deleteMany({ where: { tenant_id: t.tid } });
      await prisma.viagens.deleteMany({ where: { tenant_id: t.tid } });
      await prisma.fiscal_clientes.deleteMany({ where: { tenant_id: t.tid } });
      await cleanupTenant(t.tid);
    }
  }
});
