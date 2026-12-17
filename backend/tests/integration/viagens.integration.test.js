import { shouldRunDbTests } from "../helpers/env/jwtAuthDb.js";
import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../../src/app.js";
import prisma from "../../src/lib/prisma.js";
import { cleanupTenant, createSecondaryTenantAdmin, loginWithCredentials } from "../helpers/dbTestFixtures.js";

const skip = shouldRunDbTests ? false : "Defina RUN_DB_TESTS=1 ou rode no CI";
const PASSWORD = "Viagens12345!";

async function tipoGasto(nome) {
  return prisma.tipos_gastos.upsert({ where: { nome_tipo: nome }, update: {}, create: { nome_tipo: nome } });
}

async function setupTenant(stamp, label) {
  const admin = await createSecondaryTenantAdmin({
    slug: `viag-${label}-${stamp}`,
    email: `viag-${label}-${stamp}@saas.test`,
    nome: `Viagens ${label}`,
    billingExempt: true,
    features: { ordem_coleta: false, notas_estoque: false },
  });
  const auth = await loginWithCredentials(app, admin.email, admin.password);
  const tid = admin.tenant.id;
  const caminhao = await prisma.caminhoes.create({
    data: { tenant_id: tid, placa: `V${label}${stamp.slice(-5)}`.toUpperCase().slice(0, 7), qtd_pneus: 6, km_atual: 1000, tipo_veiculo: "truck" },
  });
  const carreta = await prisma.caminhoes.create({
    data: { tenant_id: tid, placa: `K${label}${stamp.slice(-5)}`.toUpperCase().slice(0, 7), qtd_pneus: 6, km_atual: 0, tipo_veiculo: "carreta" },
  });
  const motorista = await prisma.motoristas.create({ data: { tenant_id: tid, nome: `Motorista ${label}` } });
  return { admin, auth, tid, caminhao, carreta, motorista };
}

/** Cria usuário com permissões configuradas pelo admin e devolve o login dele. */
async function userWith(adminAuth, stamp, label, role, permissions) {
  const email = `viag-${label}-${stamp}@saas.test`;
  const created = await request(app)
    .post("/api/users")
    .set(adminAuth.authHeader)
    .send({ email, nome: `Usuário ${label}`, password: PASSWORD, role });
  assert.equal(created.status, 201, created.body?.error);
  if (permissions) {
    const patched = await request(app)
      .patch(`/api/users/${created.body.data.id}`)
      .set(adminAuth.authHeader)
      .send({ permissions });
    assert.equal(patched.status, 200, patched.body?.error);
    assert.deepEqual([...patched.body.data.permissions].filter((p) => p.startsWith("viagens")).sort(), [...permissions].filter((p) => p.startsWith("viagens")).sort());
  }
  return loginWithCredentials(app, email, PASSWORD);
}

test("viagens: fluxo completo, permissões granulares, histórico e isolamento", { skip }, async () => {
  const stamp = Date.now().toString(36);
  const A = await setupTenant(stamp, "a");
  const B = await setupTenant(stamp, "b");
  try {
    const combustivel = await tipoGasto("Combustível");
    const pedagio = await tipoGasto("Pedágio");
    const H = A.auth.authHeader;
    const saida = new Date(Date.now() - 5 * 3600_000);

    // Carreta não viaja sozinha.
    const carreta = await request(app).post("/api/viagens").set(H).send({
      caminhao_id: A.carreta.id, motorista_id: A.motorista.id, saida_em: saida, origem: "Curitiba", destino: "Santos", km_inicial: 0,
    });
    assert.equal(carreta.status, 400);

    // ETAPA 1 — início
    const start = await request(app).post("/api/viagens").set(H).send({
      caminhao_id: A.caminhao.id, motorista_id: A.motorista.id, saida_em: saida, origem: "Curitiba - PR", destino: "Santos - SP", km_inicial: 1000, observacoes: "Carga de grãos",
    });
    assert.equal(start.status, 201, start.body?.error);
    const v = start.body.data;
    assert.equal(v.status, "em_andamento");
    assert.equal(v.numero, 1);
    assert.equal(v.iniciado_por.nome, "Admin Tenant B");

    // Mesmo caminhão não entra em duas viagens ao mesmo tempo.
    const dup = await request(app).post("/api/viagens").set(H).send({
      caminhao_id: A.caminhao.id, motorista_id: A.motorista.id, saida_em: saida, origem: "Ponta Grossa", destino: "Joinville", km_inicial: 1000,
    });
    assert.equal(dup.status, 409);

    // ETAPA 2 — despesas (uma com comprovante)
    const d1 = await request(app)
      .post(`/api/viagens/${v.id}/despesas`)
      .set(H)
      .field("tipo_gasto_id", String(combustivel.id))
      .field("descricao", "Diesel posto BR 116")
      .field("valor", "600.50")
      .field("registrado_em", new Date(Date.now() - 4 * 3600_000).toISOString())
      .field("quantidade_combustivel", "100")
      .attach("comprovante", Buffer.from("%PDF-1.4 teste"), { filename: "nota.pdf", contentType: "application/pdf" });
    assert.equal(d1.status, 201, d1.body?.error);
    assert.equal(d1.body.data.valor, 600.5);
    assert.equal(d1.body.data.tem_comprovante, true);
    const d2 = await request(app).post(`/api/viagens/${v.id}/despesas`).set(H).send({
      tipo_gasto_id: pedagio.id, descricao: "Pedágio Régis", valor: 99.5, registrado_em: new Date(Date.now() - 3 * 3600_000),
    });
    assert.equal(d2.status, 201, d2.body?.error);
    const pdf = await request(app).get(`/api/viagens/${v.id}/despesas/${d1.body.data.id}/comprovante`).set(H);
    assert.equal(pdf.status, 200);
    assert.match(pdf.headers["content-type"], /pdf/);

    // A despesa é um gasto da frota (entra em relatórios), mas só muda pela viagem.
    const gasto = await prisma.gastos.findUnique({ where: { id: d2.body.data.id } });
    assert.equal(gasto.caminhao_id, A.caminhao.id);
    assert.equal(gasto.viagem_id, v.id);
    const viaGastos = await request(app).delete(`/api/gastos/${d2.body.data.id}`).set(H);
    assert.equal(viaGastos.status, 409);

    // Despesa no futuro é recusada.
    const futura = await request(app).post(`/api/viagens/${v.id}/despesas`).set(H).send({
      tipo_gasto_id: pedagio.id, descricao: "Futuro", valor: 10, registrado_em: new Date(Date.now() + 3 * 86400_000),
    });
    assert.equal(futura.status, 400);

    // ETAPA 3 — encerramento com validações
    const kmMenor = await request(app).post(`/api/viagens/${v.id}/encerrar`).set(H).send({ chegada_em: new Date(), km_final: 900 });
    assert.equal(kmMenor.status, 400);
    const antes = await request(app).post(`/api/viagens/${v.id}/encerrar`).set(H).send({ chegada_em: new Date(saida.getTime() - 60_000), km_final: 1500 });
    assert.equal(antes.status, 400);
    const fim = await request(app).post(`/api/viagens/${v.id}/encerrar`).set(H).send({
      chegada_em: new Date(), km_final: 1350, observacoes_encerramento: "Entregue", ocorrencias: "Pneu furado na serra",
    });
    assert.equal(fim.status, 200, fim.body?.error);
    const f = fim.body.data;
    assert.equal(f.status, "finalizada");
    assert.equal(f.km_percorrido, 350);
    assert.equal(f.total_despesas, 700);
    assert.equal(f.custo_por_km, 2);
    assert.ok(f.duracao_min >= 299 && f.duracao_min <= 301, String(f.duracao_min));
    assert.equal(f.tem_ocorrencia, true);
    const cam = await prisma.caminhoes.findUnique({ where: { id: A.caminhao.id } });
    assert.equal(cam.km_atual, 1350, "km do caminhão acompanha o encerramento");

    // Editar viagem finalizada exige motivo e vai para o histórico.
    const semMotivo = await request(app).patch(`/api/viagens/${v.id}`).set(H).send({ destino: "Santos (porto)" });
    assert.equal(semMotivo.status, 400);
    const edit = await request(app).patch(`/api/viagens/${v.id}`).set(H).send({ destino: "Santos (porto)", motivo: "Destino exato" });
    assert.equal(edit.status, 200, edit.body?.error);

    // Exclusão de despesa: só com motivo, e o retrato fica no histórico.
    const delSem = await request(app).delete(`/api/viagens/${v.id}/despesas/${d2.body.data.id}`).set(H).send({});
    assert.equal(delSem.status, 400);
    const del = await request(app).delete(`/api/viagens/${v.id}/despesas/${d2.body.data.id}`).set(H).send({ motivo: "Lançado em duplicidade" });
    assert.equal(del.status, 200, del.body?.error);

    const hist = await request(app).get(`/api/viagens/${v.id}/historico`).set(H);
    assert.equal(hist.status, 200);
    const acoes = hist.body.data.map((h) => h.acao);
    for (const a of ["criada", "iniciada", "despesa_registrada", "encerrada", "editada", "despesa_excluida"]) {
      assert.ok(acoes.includes(a), `histórico sem ${a}: ${acoes}`);
    }
    const excl = hist.body.data.find((h) => h.acao === "despesa_excluida");
    assert.equal(excl.alteracoes.valor, 99.5);
    assert.equal(excl.motivo, "Lançado em duplicidade");
    assert.equal(excl.usuario.nome, "Admin Tenant B");
    assert.equal(excl.alteracoes.comprovante_path, undefined, "caminho interno do arquivo não vai para a API");

    // Painel e relatório
    const resumo = await request(app).get("/api/viagens/resumo").set(H);
    assert.equal(resumo.status, 200);
    assert.equal(resumo.body.data.finalizadas, 1);
    assert.equal(resumo.body.data.km_percorrido, 350);
    assert.equal(resumo.body.data.com_ocorrencias, 1);
    assert.equal(resumo.body.data.total_despesas, 600.5);
    const rel = await request(app).get("/api/viagens/relatorio").set(H);
    assert.equal(rel.status, 200);
    assert.equal(rel.body.data.por_caminhao[0].km, 350);
    assert.equal(rel.body.data.por_categoria[0].total, 600.5);

    // Filtros da lista
    const ocorr = await request(app).get("/api/viagens").query({ com_ocorrencias: 1, status: "finalizada", destino: "porto" }).set(H);
    assert.equal(ocorr.body.data.total, 1);

    // ——— Permissões ———
    // Motorista: inicia e encerra, não vê valores nem relatórios, não vê gastos da frota.
    const motoristaPerms = ["viagens.read", "viagens.create", "viagens.start", "viagens.finish", "viagens.despesas.read", "viagens.despesas.create"];
    const mot = await userWith(A.auth, stamp, "mot", "operator", motoristaPerms);
    const mv = await request(app).get(`/api/viagens/${v.id}`).set(mot.authHeader);
    assert.equal(mv.status, 200);
    assert.equal(mv.body.data.total_despesas, null);
    assert.equal(mv.body.data.custo_por_km, null);
    assert.equal(mv.body.data.despesas[0].valor, null);
    assert.equal(mv.body.data.despesas_por_categoria, undefined);
    const mh = await request(app).get(`/api/viagens/${v.id}/historico`).set(mot.authHeader);
    assert.equal(mh.body.data.find((h) => h.acao === "despesa_excluida").alteracoes.valor, undefined);
    assert.equal(mh.body.data.find((h) => h.acao === "encerrada").alteracoes.total_despesas, undefined);
    assert.equal((await request(app).get("/api/viagens/relatorio").set(mot.authHeader)).status, 403);
    assert.equal((await request(app).get("/api/gastos").set(mot.authHeader)).status, 403, "valores da frota também ficam fechados");
    assert.equal((await request(app).get("/api/viagens/resumo").set(mot.authHeader)).body.data.total_despesas, null);
    assert.equal((await request(app).patch(`/api/viagens/${v.id}`).set(mot.authHeader).send({ origem: "Outra cidade", motivo: "teste" })).status, 403);
    const delMot = await request(app).delete(`/api/viagens/${v.id}/despesas/${d1.body.data.id}`).set(mot.authHeader).send({ motivo: "teste" });
    assert.equal(delMot.status, 403);

    // Funcionário: registra despesa mas não vê custo; não cria viagem.
    const func = await userWith(A.auth, stamp, "func", "operator", ["viagens.read", "viagens.despesas.create"]);
    assert.equal((await request(app).post("/api/viagens").set(func.authHeader).send({
      caminhao_id: A.caminhao.id, motorista_id: A.motorista.id, saida_em: new Date(), origem: "Araucária", destino: "Blumenau", km_inicial: 1350,
    })).status, 403);
    const fd = await request(app).post(`/api/viagens/${v.id}/despesas`).set(func.authHeader).send({
      tipo_gasto_id: pedagio.id, descricao: "Pedágio volta", valor: 45, registrado_em: new Date(),
    });
    assert.equal(fd.status, 201, fd.body?.error);
    assert.equal(fd.body.data.valor, null, "lança o valor mas não o vê de volta");
    const fget = await request(app).get(`/api/viagens/${v.id}`).set(func.authHeader);
    assert.equal(fget.body.data.despesas, null, "sem viagens.despesas.read não lista despesas");
    assert.equal(fget.body.data.total_despesas, null);
    assert.equal((await request(app).get(`/api/viagens/${v.id}/despesas`).set(func.authHeader)).status, 403);

    // Criar planejada sem poder iniciar.
    const plan = await userWith(A.auth, stamp, "plan", "viewer", ["viagens.read", "viagens.create"]);
    const semStart = await request(app).post("/api/viagens").set(plan.authHeader).send({
      caminhao_id: A.caminhao.id, motorista_id: A.motorista.id, saida_em: new Date(), origem: "Araucária", destino: "Blumenau", km_inicial: 1350,
    });
    assert.equal(semStart.status, 403);
    const planejada = await request(app).post("/api/viagens").set(plan.authHeader).send({
      caminhao_id: A.caminhao.id, motorista_id: A.motorista.id, saida_em: new Date(Date.now() + 86400_000), origem: "Araucária", destino: "Blumenau", km_inicial: 1350, iniciar: false,
    });
    assert.equal(planejada.status, 201, planejada.body?.error);
    assert.equal(planejada.body.data.status, "planejada");
    assert.equal(planejada.body.data.numero, 2);

    // Revogação não afeta administrador e perfil padrão continua igual.
    const viewer = await userWith(A.auth, stamp, "view", "viewer");
    const vv = await request(app).get(`/api/viagens/${v.id}`).set(viewer.authHeader);
    assert.equal(vv.status, 200);
    assert.equal(vv.body.data.total_despesas, 645.5);
    assert.equal((await request(app).post("/api/viagens").set(viewer.authHeader).send({})).status, 403);

    // Só admin configura permissões.
    const usersList = await request(app).get("/api/users").set(mot.authHeader);
    assert.equal(usersList.status, 403);

    // Cancelamento e iniciar planejada
    const cancel = await request(app).post(`/api/viagens/${planejada.body.data.id}/cancelar`).set(H).send({ motivo: "Cliente desistiu" });
    assert.equal(cancel.status, 200);
    assert.equal(cancel.body.data.status, "cancelada");
    assert.equal((await request(app).post(`/api/viagens/${planejada.body.data.id}/iniciar`).set(H).send({})).status, 409);

    // ——— Isolamento entre empresas ———
    const HB = B.auth.authHeader;
    assert.equal((await request(app).get(`/api/viagens/${v.id}`).set(HB)).status, 404);
    assert.equal((await request(app).get(`/api/viagens/${v.id}/historico`).set(HB)).status, 404);
    assert.equal((await request(app).get(`/api/viagens/${v.id}/despesas/${d1.body.data.id}/comprovante`).set(HB)).status, 404);
    assert.equal((await request(app).post(`/api/viagens/${v.id}/despesas`).set(HB).send({
      tipo_gasto_id: pedagio.id, descricao: "Invasão", valor: 1, registrado_em: new Date(),
    })).status, 404);
    // Empresa B não usa caminhão nem motorista da A.
    assert.equal((await request(app).post("/api/viagens").set(HB).send({
      caminhao_id: A.caminhao.id, motorista_id: B.motorista.id, saida_em: new Date(), origem: "Araucária", destino: "Blumenau", km_inicial: 0,
    })).status, 400);
    assert.equal((await request(app).post("/api/viagens").set(HB).send({
      caminhao_id: B.caminhao.id, motorista_id: A.motorista.id, saida_em: new Date(), origem: "Araucária", destino: "Blumenau", km_inicial: 0,
    })).status, 400);
    const listB = await request(app).get("/api/viagens").set(HB);
    assert.equal(listB.body.data.total, 0);
    // Numeração é por empresa.
    const vb = await request(app).post("/api/viagens").set(HB).send({
      caminhao_id: B.caminhao.id, motorista_id: B.motorista.id, saida_em: new Date(), origem: "Araucária", destino: "Blumenau", km_inicial: 1000,
    });
    assert.equal(vb.status, 201, vb.body?.error);
    assert.equal(vb.body.data.numero, 1);

    // Caminhão com viagens não é apagado (nem em cascata).
    const delCam = await request(app).delete(`/api/caminhoes/${A.caminhao.placa}`).set(H);
    assert.ok([400, 409].includes(delCam.status), String(delCam.status));
  } finally {
    await cleanupTenant(A.tid);
    await cleanupTenant(B.tid);
  }
});

test("viagens: carga, frete, lucro, relatório por cliente e exclusão", { skip }, async () => {
  const stamp = Date.now().toString(36);
  const A = await setupTenant(stamp, "f");
  try {
    const combustivel = await tipoGasto("Combustível");
    const H = A.auth.authHeader;
    const saida = new Date(Date.now() - 10 * 3600_000);

    const criada = await request(app).post("/api/viagens").set(H).send({
      caminhao_id: A.caminhao.id, motorista_id: A.motorista.id, saida_em: saida,
      origem: "Cascavel - PR", destino: "Paranaguá - PR", km_inicial: 1000,
      cliente_nome: "Cooperativa Agro", carga_descricao: "Soja a granel", carga_peso_kg: "32000", valor_frete: "8000",
    });
    assert.equal(criada.status, 201, criada.body?.error);
    const v = criada.body.data;
    assert.equal(v.cliente_nome, "Cooperativa Agro");
    assert.equal(v.carga_descricao, "Soja a granel");
    assert.equal(v.carga_peso_kg, 32000);
    assert.equal(v.valor_frete, 8000);
    assert.equal(v.lucro, 8000);

    const despesa = await request(app).post(`/api/viagens/${v.id}/despesas`).set(H).send({
      tipo_gasto_id: combustivel.id, descricao: "Diesel", valor: 2900, registrado_em: new Date(Date.now() - 8 * 3600_000),
    });
    assert.equal(despesa.status, 201, despesa.body?.error);

    const fim = await request(app).post(`/api/viagens/${v.id}/encerrar`).set(H).send({
      chegada_em: new Date(Date.now() - 3600_000), km_final: 1600,
    });
    assert.equal(fim.status, 200, fim.body?.error);
    assert.equal(fim.body.data.lucro, 5100);
    assert.equal(fim.body.data.margem_pct, 63.8);

    // Busca por carga e por cliente; sugestões para o formulário.
    const busca = await request(app).get("/api/viagens").query({ q: "soja" }).set(H);
    assert.equal(busca.body.data.items.length, 1);
    const porCliente = await request(app).get("/api/viagens").query({ cliente: "cooperativa" }).set(H);
    assert.equal(porCliente.body.data.items.length, 1);
    const sug = await request(app).get("/api/viagens/sugestoes").set(H);
    assert.deepEqual(sug.body.data.clientes, ["Cooperativa Agro"]);
    assert.deepEqual(sug.body.data.cargas, ["Soja a granel"]);
    // O nome digitado na viagem virou cadastro de cliente.
    assert.equal(sug.body.data.clientes_cadastro.length, 1);
    assert.equal(sug.body.data.clientes_cadastro[0].nome, "Cooperativa Agro");

    // Painel e relatório somam frete e lucro.
    const resumo = await request(app).get("/api/viagens/resumo").set(H);
    assert.equal(resumo.body.data.receita_frete, 8000);
    assert.equal(resumo.body.data.lucro, 5100);
    const rel = await request(app).get("/api/viagens/relatorio").set(H);
    assert.equal(rel.status, 200, rel.body?.error);
    const cli = rel.body.data.por_cliente.find((r) => r.nome === "Cooperativa Agro");
    assert.equal(cli.frete, 8000);
    assert.equal(cli.lucro, 5100);
    assert.equal(rel.body.data.por_caminhao[0].lucro, 5100);

    // Editar frete de viagem finalizada pede motivo e entra no histórico.
    const semMotivo = await request(app).patch(`/api/viagens/${v.id}`).set(H).send({ valor_frete: 9000 });
    assert.equal(semMotivo.status, 400);
    const editada = await request(app).patch(`/api/viagens/${v.id}`).set(H).send({ valor_frete: 9000, motivo: "Frete renegociado" });
    assert.equal(editada.status, 200, editada.body?.error);
    assert.equal(editada.body.data.lucro, 6100);

    // Sem viagens.financeiro: não vê nem informa frete.
    const operador = await userWith(A.auth, stamp, "fop", "operator", [
      "viagens.read", "viagens.create", "viagens.start", "viagens.finish", "viagens.edit", "viagens.despesas.read",
    ]);
    const visto = await request(app).get(`/api/viagens/${v.id}`).set(operador.authHeader);
    assert.equal(visto.body.data.valor_frete, null);
    assert.equal(visto.body.data.lucro, null);
    assert.equal(visto.body.data.carga_descricao, "Soja a granel", "carga continua visível");
    const tentaFrete = await request(app).patch(`/api/viagens/${v.id}`).set(operador.authHeader).send({ valor_frete: 1, motivo: "teste" });
    assert.equal(tentaFrete.status, 403);

    // Exclusão: operador não pode por padrão; admin exclui viagem e despesas.
    const negado = await request(app).delete(`/api/viagens/${v.id}`).set(operador.authHeader).send({ motivo: "teste" });
    assert.equal(negado.status, 403);
    const semMotivoDel = await request(app).delete(`/api/viagens/${v.id}`).set(H).send({});
    assert.equal(semMotivoDel.status, 400);
    const del = await request(app).delete(`/api/viagens/${v.id}`).set(H).send({ motivo: "Lançada por engano" });
    assert.equal(del.status, 200, del.body?.error);
    assert.equal(del.body.data.despesas_excluidas, 1);
    assert.equal(await prisma.viagens.count({ where: { id: v.id } }), 0);
    assert.equal(await prisma.gastos.count({ where: { viagem_id: v.id } }), 0);
    const log = await prisma.audit_logs.findFirst({ where: { tenant_id: A.tid, entity: "viagem", entity_id: String(v.id) } });
    assert.equal(log?.summary?.motivo, "Lançada por engano");
    const sumiu = await request(app).get(`/api/viagens/${v.id}`).set(H);
    assert.equal(sumiu.status, 404);
  } finally {
    await cleanupTenant(A.tid);
  }
});

test("viagens: fretes a receber por cliente, recebimento e liberação por plano", { skip }, async () => {
  const stamp = Date.now().toString(36);
  const A = await setupTenant(stamp, "r");
  try {
    const H = A.auth.authHeader;
    // Dia no horário de Brasília (o sistema conta atraso pelo dia local).
    const dia = (delta) => {
      const d = new Date(Date.now() + delta * 86_400_000 - 3 * 3_600_000);
      return d.toISOString().slice(0, 10);
    };
    const nova = (extra) =>
      request(app).post("/api/viagens").set(H).send({
        caminhao_id: A.caminhao.id, motorista_id: A.motorista.id, saida_em: new Date(Date.now() + 86_400_000),
        origem: "Cascavel - PR", destino: "Paranaguá - PR", km_inicial: 1000, iniciar: false, ...extra,
      });

    const vencida = await nova({ cliente_nome: "Cooperativa Agro", valor_frete: 5000, frete_vencimento: dia(-10) });
    assert.equal(vencida.status, 201, vencida.body?.error);
    assert.equal(vencida.body.data.frete_vencimento, dia(-10));
    assert.equal(vencida.body.data.frete_situacao, "vencido");
    const aVencer = await nova({ cliente_nome: "cooperativa agro", valor_frete: 3000, frete_vencimento: dia(5) });
    assert.equal(aVencer.body.data.frete_situacao, "a_vencer");
    const semVenc = await nova({ cliente_nome: "Moinho Sul", valor_frete: 2000 });
    const cancelada = await nova({ cliente_nome: "Moinho Sul", valor_frete: 9999 });
    await request(app).post(`/api/viagens/${cancelada.body.data.id}/cancelar`).set(H).send({ motivo: "Cliente desistiu" });
    await nova({ cliente_nome: "Sem frete" });

    let r = await request(app).get("/api/viagens/a-receber").set(H);
    assert.equal(r.status, 200, r.body?.error);
    assert.deepEqual(
      { ...r.body.data.totais },
      { a_receber: 10000, vencido: 5000, a_vencer: 3000, sem_vencimento: 2000, qtd: 3, qtd_vencidas: 1 },
    );
    const coop = r.body.data.clientes[0];
    assert.equal(coop.qtd, 2, "agrupa o cliente sem diferenciar maiúsculas");
    assert.equal(coop.vencido, 5000);
    assert.equal(coop.maior_atraso_dias, 10);
    assert.equal(coop.proximo_vencimento, dia(5));

    const filtrado = await request(app).get("/api/viagens/a-receber?situacao=vencido").set(H);
    assert.deepEqual(filtrado.body.data.viagens.map((v) => v.id), [vencida.body.data.id]);

    // Vencimento combinado depois da entrega não pede motivo.
    const venc = await request(app).patch(`/api/viagens/${semVenc.body.data.id}`).set(H).send({ frete_vencimento: dia(15) });
    assert.equal(venc.status, 200, venc.body?.error);

    const futuro = await request(app).post(`/api/viagens/${vencida.body.data.id}/recebimento`).set(H).send({ recebido_em: dia(3) });
    assert.equal(futuro.status, 400);
    const rec = await request(app).post(`/api/viagens/${vencida.body.data.id}/recebimento`).set(H).send({ recebido_em: dia(0) });
    assert.equal(rec.status, 200, rec.body?.error);
    assert.equal(rec.body.data.frete_situacao, "recebido");
    r = await request(app).get("/api/viagens/a-receber").set(H);
    assert.equal(r.body.data.totais.a_receber, 5000);
    assert.equal(r.body.data.totais.vencido, 0);
    assert.equal(r.body.data.recebido_30d.valor, 5000);

    const semMotivo = await request(app).delete(`/api/viagens/${vencida.body.data.id}/recebimento`).set(H).send({});
    assert.equal(semMotivo.status, 400);
    const desfaz = await request(app).delete(`/api/viagens/${vencida.body.data.id}/recebimento`).set(H).send({ motivo: "Cheque devolvido" });
    assert.equal(desfaz.status, 200, desfaz.body?.error);
    assert.equal(desfaz.body.data.frete_situacao, "vencido");
    const hist = await request(app).get(`/api/viagens/${vencida.body.data.id}/historico`).set(H);
    const acoes = hist.body.data.map((h) => h.acao);
    assert.ok(acoes.includes("frete_recebido") && acoes.includes("recebimento_desfeito"));

    // Sem viagens.financeiro: bloqueado.
    const operador = await userWith(A.auth, stamp, "rop", "operator", ["viagens.read", "viagens.create"]);
    assert.equal((await request(app).get("/api/viagens/a-receber").set(operador.authHeader)).status, 403);

    // Plano Gestão Pro não tem o módulo; Gestão Total tem.
    await prisma.tenants.update({
      where: { id: A.tid },
      data: { billing_exempt: false, plan: "fiscal", subscription_status: "active", features: {} },
    });
    const pro = await request(app).get("/api/viagens/a-receber").set(H);
    assert.equal(pro.status, 403);
    assert.equal(pro.body.feature, "fretes_receber");
    await prisma.tenants.update({ where: { id: A.tid }, data: { plan: "complete" } });
    assert.equal((await request(app).get("/api/viagens/a-receber").set(H)).status, 200);
  } finally {
    await cleanupTenant(A.tid);
  }
});

test("viagens: ida e volta, comissão, diesel pelos km e resultado por caminhão", { skip }, async () => {
  const stamp = Date.now().toString(36);
  const A = await setupTenant(stamp, "r");
  try {
    const combustivel = await tipoGasto("Combustível");
    const pedagio = await tipoGasto("Pedágio");
    const manutencao = await tipoGasto("Manutenção");
    const H = A.auth.authHeader;
    const dia = (n) => new Date(Date.now() - n * 86_400_000);

    // Abastecimentos do caminhão (fora da viagem) para a média: 1.000 km com R$ 2.500 depois do primeiro.
    for (const [d, km, valor] of [[20, 10000, 3000], [15, 10500, 1200], [10, 11000, 1300]]) {
      await prisma.gastos.create({
        data: {
          tenant_id: A.tid, caminhao_id: A.caminhao.id, tipo_gasto_id: combustivel.id, valor,
          data_gasto: new Date(dia(d).toISOString().slice(0, 10)), km_registro: km, quantidade_combustivel: valor / 6,
        },
      });
    }
    // Manutenção do mês: custo do caminhão fora das viagens.
    await prisma.gastos.create({
      data: { tenant_id: A.tid, caminhao_id: A.caminhao.id, tipo_gasto_id: manutencao.id, valor: 700, data_gasto: new Date(dia(3).toISOString().slice(0, 10)) },
    });

    const criada = await request(app).post("/api/viagens").set(H).send({
      caminhao_id: A.caminhao.id, motorista_id: A.motorista.id, saida_em: dia(6),
      origem: "Colombo - PR", destino: "Maringá - PR", km_inicial: 11000,
      cliente_nome: "Irmãos Bortolato", carga_descricao: "Cal hidratado", carga_peso_kg: 43160, valor_frete: 4460,
      comissao_pct: 14,
      trechos: [
        { origem: "Iretama - PR", destino: "São Francisco do Sul - SC", cliente_nome: "Tindiana Logística", carga_descricao: "Soja", carga_peso_kg: 39360, valor_frete: 6796.38 },
        { origem: "São Francisco do Sul - SC", destino: "Colombo - PR", carregado: false, valor_frete: 999 },
      ],
    });
    assert.equal(criada.status, 201, criada.body?.error);
    const v = criada.body.data;
    assert.equal(v.trechos.length, 2);
    assert.equal(v.trechos[0].carga_peso_kg, 39360);
    assert.equal(v.trechos[1].carregado, false);
    assert.equal(v.trechos[1].valor_frete, null, "trecho vazio não tem frete");
    assert.equal(v.comissao_pct, 14);

    await request(app).post(`/api/viagens/${v.id}/despesas`).set(H).send({
      tipo_gasto_id: pedagio.id, descricao: "Pedágio", valor: 400, registrado_em: dia(5),
    }).expect(201);
    await request(app).post(`/api/viagens/${v.id}/despesas`).set(H).send({
      tipo_gasto_id: combustivel.id, descricao: "Diesel no posto", valor: 3000, registrado_em: dia(5),
    }).expect(201);

    const fim = await request(app).post(`/api/viagens/${v.id}/encerrar`).set(H).send({ chegada_em: dia(2), km_final: 12200 });
    assert.equal(fim.status, 200, fim.body?.error);
    const r = fim.body.data.resultado;
    assert.equal(r.receita, 11256.38);
    assert.equal(r.comissao, 1575.89);
    assert.equal(r.diesel_metodo, "km");
    assert.equal(r.diesel_custo_km, 2.5);
    assert.equal(r.diesel, 3000, "1.200 km × R$ 2,50");
    assert.equal(r.diesel_lancado, 3000);
    assert.equal(r.despesas_sem_diesel, 400);
    assert.equal(r.lucro, 11256.38 - 1575.89 - 400 - 3000);
    assert.equal(fim.body.data.lucro, r.lucro);
    const histFim = await request(app).get(`/api/viagens/${v.id}/historico`).set(H);
    const enc = histFim.body.data.find((h) => h.acao === "encerrada").alteracoes;
    assert.equal(enc.lucro, r.lucro, "histórico do encerramento usa o resultado novo");
    assert.equal(enc.comissao, r.comissao);
    assert.equal(enc.diesel, r.diesel);

    // Edição dos trechos fica no histórico; operador sem valores não apaga o frete da volta.
    const operador = await userWith(A.auth, stamp, "rop", "operator", [
      "viagens.read", "viagens.create", "viagens.start", "viagens.finish", "viagens.edit", "viagens.despesas.read",
    ]);
    const visto = await request(app).get(`/api/viagens/${v.id}`).set(operador.authHeader);
    assert.equal(visto.body.data.resultado, null);
    assert.equal(visto.body.data.trechos[0].valor_frete, null);
    const trechosOp = visto.body.data.trechos.map((t) => ({
      origem: t.origem, destino: t.destino, carregado: t.carregado, cliente_nome: t.cliente_nome,
      carga_descricao: t.carga_descricao === "Soja" ? "Soja em grão" : t.carga_descricao,
      carga_peso_kg: t.carga_peso_kg, valor_frete: t.valor_frete,
    }));
    const edOp = await request(app).patch(`/api/viagens/${v.id}`).set(operador.authHeader).send({ trechos: trechosOp, motivo: "Ajuste da carga" });
    assert.equal(edOp.status, 200, edOp.body?.error);
    const depois = await request(app).get(`/api/viagens/${v.id}`).set(H);
    assert.equal(depois.body.data.trechos[0].carga_descricao, "Soja em grão");
    assert.equal(depois.body.data.trechos[0].valor_frete, 6796.38, "frete da volta mantido");
    const hist = await request(app).get(`/api/viagens/${v.id}/historico`).set(H);
    assert.ok(hist.body.data.some((h) => h.alteracoes?.trechos), "troca de trechos no histórico");

    // Nova viagem do mesmo motorista herda a comissão.
    const nova = await request(app).post("/api/viagens").set(H).send({
      caminhao_id: A.caminhao.id, motorista_id: A.motorista.id, saida_em: dia(1), origem: "Colombo - PR", destino: "Curitiba - PR", km_inicial: 12200, iniciar: false,
    });
    assert.equal(nova.status, 201, nova.body?.error);
    assert.equal(nova.body.data.comissao_pct, 14);

    // Relatório: resultado da viagem e do caminhão com a manutenção do período.
    const rel = await request(app).get("/api/viagens/relatorio").query({ de: dia(30).toISOString(), ate: new Date().toISOString() }).set(H);
    assert.equal(rel.status, 200, rel.body?.error);
    const cam = rel.body.data.por_caminhao[0];
    assert.equal(cam.lucro, r.lucro);
    assert.equal(cam.custos_fora_viagem, 700, "abastecimentos fora da viagem não contam como custo fixo");
    // Diesel abastecido no período (3 abastecimentos + o da viagem) − diesel atribuído à viagem pelos km.
    assert.equal(cam.diesel_periodo, 3000 + 1200 + 1300 + 3000);
    assert.equal(cam.diesel_viagens, 3000);
    assert.equal(cam.diesel_ajuste, 5500);
    assert.equal(cam.resultado_periodo, Math.round((r.lucro - 700 - 5500) * 100) / 100);
    assert.equal(rel.body.data.viagens.length, 1);
    assert.equal(rel.body.data.viagens[0].lucro, r.lucro);
  } finally {
    await cleanupTenant(A.tid);
  }
});

test("viagens: frete dos trechos de volta em fretes a receber e no cliente", { skip }, async () => {
  const stamp = Date.now().toString(36);
  const A = await setupTenant(stamp, "t");
  try {
    const H = A.auth.authHeader;
    const cli = await prisma.fiscal_clientes.create({
      data: { tenant_id: A.tid, razao_social: "Tindiana Logística", prazo_pagamento_dias: 30 },
    });
    const saida = new Date(Date.now() - 2 * 86_400_000);
    const diaSaida = new Date(saida.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
    const mais30 = new Date(`${diaSaida}T00:00:00Z`);
    mais30.setUTCDate(mais30.getUTCDate() + 30);
    const venc30 = mais30.toISOString().slice(0, 10);

    const criada = await request(app).post("/api/viagens").set(H).send({
      caminhao_id: A.caminhao.id, motorista_id: A.motorista.id, saida_em: saida,
      origem: "Colombo - PR", destino: "Maringá - PR", km_inicial: 1000, iniciar: true,
      cliente_nome: "Irmãos Bortolato", valor_frete: 4460,
      trechos: [
        { origem: "Iretama - PR", destino: "São Francisco do Sul - SC", cliente_nome: "tindiana logística", carga_descricao: "Soja", valor_frete: 6796.38 },
        { origem: "São Francisco do Sul - SC", destino: "Colombo - PR", carregado: false },
      ],
    });
    assert.equal(criada.status, 201, criada.body?.error);
    const v = criada.body.data;
    const volta = v.trechos[0];
    assert.equal(volta.cliente_id, cli.id, "liga ao cliente cadastrado pelo nome");
    assert.equal(volta.cliente_nome, "Tindiana Logística");
    assert.equal(volta.frete_vencimento, venc30, "vencimento pelo prazo do cliente");
    assert.equal(volta.frete_situacao, "a_vencer");
    assert.equal(v.trechos[1].frete_situacao, null, "trecho vazio não cobra");

    let r = await request(app).get("/api/viagens/a-receber").set(H);
    assert.equal(r.status, 200, r.body?.error);
    assert.equal(r.body.data.totais.a_receber, 11256.38);
    const item = r.body.data.viagens.find((x) => x.trecho_id === volta.id);
    assert.ok(item, "trecho aparece como cobrança");
    assert.equal(item.id, v.id);
    assert.equal(item.origem, "Iretama - PR");
    assert.equal(item.valor_frete, 6796.38);
    assert.ok(r.body.data.clientes.some((c) => c.cliente === "Tindiana Logística" && c.total === 6796.38));

    const det = await request(app).get(`/api/clientes/${cli.id}`).set(H);
    assert.equal(det.status, 200, det.body?.error);
    assert.equal(det.body.data.em_aberto, 6796.38, "saldo do cliente soma o trecho");

    // Recebimento do trecho.
    const rec = await request(app).post(`/api/viagens/${v.id}/trechos/${volta.id}/recebimento`).set(H).send({ recebido_em: diaSaida });
    assert.equal(rec.status, 200, rec.body?.error);
    assert.equal(rec.body.data.trechos[0].frete_situacao, "recebido");
    assert.equal(rec.body.data.frete_situacao, "sem_vencimento", "frete da ida continua em aberto");
    r = await request(app).get("/api/viagens/a-receber").set(H);
    assert.equal(r.body.data.totais.a_receber, 4460);
    assert.equal(r.body.data.recebido_30d.valor, 6796.38);
    const outro = await request(app).post(`/api/viagens/${v.id}/trechos/999999/recebimento`).set(H).send({ recebido_em: diaSaida });
    assert.equal(outro.status, 404);

    // Editar a carga mantém o recebimento; mudar o valor reabre a cobrança.
    const payload = (trs) => trs.map((t) => ({
      origem: t.origem, destino: t.destino, carregado: t.carregado, cliente_nome: t.cliente_nome,
      carga_descricao: t.carga_descricao, carga_peso_kg: t.carga_peso_kg, valor_frete: t.valor_frete,
    }));
    const trs = payload(rec.body.data.trechos);
    trs[0].carga_descricao = "Soja em grão";
    let ed = await request(app).patch(`/api/viagens/${v.id}`).set(H).send({ trechos: trs, motivo: "Ajuste" });
    assert.equal(ed.status, 200, ed.body?.error);
    assert.equal(ed.body.data.trechos[0].frete_situacao, "recebido");
    assert.equal(ed.body.data.trechos[0].frete_vencimento, venc30);
    trs[0].valor_frete = 7000;
    ed = await request(app).patch(`/api/viagens/${v.id}`).set(H).send({ trechos: trs, motivo: "Frete renegociado" });
    assert.equal(ed.status, 200, ed.body?.error);
    assert.equal(ed.body.data.trechos[0].frete_situacao, "a_vencer", "valor novo reabre a cobrança");

    const desfazSem = await request(app).delete(`/api/viagens/${v.id}/trechos/${ed.body.data.trechos[0].id}/recebimento`).set(H).send({ motivo: "Engano" });
    assert.equal(desfazSem.status, 409);

    // Outra empresa não enxerga o trecho.
    const B = await setupTenant(stamp, "tb");
    try {
      const fora = await request(app).post(`/api/viagens/${v.id}/trechos/${ed.body.data.trechos[0].id}/recebimento`).set(B.auth.authHeader).send({ recebido_em: diaSaida });
      assert.equal(fora.status, 404);
    } finally {
      await cleanupTenant(B.tid);
    }

    // Viagem cancelada sai da cobrança, inclusive o trecho.
    await prisma.viagens.update({ where: { id: v.id }, data: { status: "cancelada" } });
    r = await request(app).get("/api/viagens/a-receber").set(H);
    assert.equal(r.body.data.totais.a_receber, 0);
  } finally {
    await cleanupTenant(A.tid);
  }
});
