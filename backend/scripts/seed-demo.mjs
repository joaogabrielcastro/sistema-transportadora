/**
 * Empresa de demonstração "Transportadora Horizonte" para testes locais.
 *
 *   node scripts/seed-demo.mjs            cria a empresa (se ainda não existir)
 *   node scripts/seed-demo.mjs --recriar  apaga a demonstração e cria de novo
 *
 * No Docker:
 *   docker compose exec backend node scripts/seed-demo.mjs
 *
 * Cria veículos, motoristas, viagens (com frete, carga e recebimentos),
 * gastos, manutenções, pneus e 10 dias de telemetria enviados pelo mesmo
 * caminho do rastreador real. Login: gestor@horizonte.local / Senha12345.
 *
 * Só roda em banco local (localhost / Docker). Nunca use em produção.
 */
import "dotenv/config";

const SLUG = "demo-horizonte";
const EMAIL = "gestor@horizonte.local";
const SENHA = "Senha12345";
const RECRIAR = process.argv.includes("--recriar");

// --- trava de segurança: só banco local -----------------------------------
const HOSTS_LOCAIS = new Set(["localhost", "127.0.0.1", "::1", "db", "postgres", "host.docker.internal"]);
let host = "";
try {
  host = new URL(process.env.DATABASE_URL || "").hostname;
} catch {
  /* sem DATABASE_URL */
}
if (!HOSTS_LOCAIS.has(host)) {
  console.error(`Recusado: o banco "${host || "(não definido)"}" não é local. Este script é só para testes no seu computador ou no Docker.`);
  process.exit(1);
}

// A telemetria de demonstração é processada aqui mesmo (fila em memória),
// sem depender do worker. Precisa ser definido antes de carregar os módulos.
// "demo": fora de produção (permite a fila em memória) e sem o log de SQL do modo desenvolvimento.
delete process.env.REDIS_URL;
process.env.NODE_ENV = "demo";
process.env.LOG_LEVEL = "error";

const { default: prisma } = await import("../src/lib/prisma.js");
const { hashPassword } = await import("../src/utils/password.js");
const { createTelemetryDevice, assignTelemetryDevice } = await import("../src/services/telemetry/telemetryPrep.js");
const { buildAvlPacket, tryParseAvlPacket, CODEC8_EXTENDED } = await import(
  "../src/services/telemetry/protocols/teltonika/codec8.js"
);
const { enqueueTeltonikaRecords } = await import("../src/services/telemetry/protocols/teltonika/tcpServer.js");
const { waitForTelemetryQueueIdle } = await import("../src/queues/telemetryJobQueue.js");
const { IO } = await import("../src/services/telemetry/protocols/teltonika/teltonikaIo.js");

const log = (msg) => console.log(`• ${msg}`);

// --- números "aleatórios" repetíveis ---------------------------------------
let semente = 42;
const rnd = () => ((semente = (semente * 16807) % 2147483647) / 2147483647);
const entre = (a, b) => a + rnd() * (b - a);
const dinheiro = (n) => Math.round(n * 100) / 100;

// Datas: "dia" é meia-noite UTC (colunas DATE); "hora" é horário de Brasília.
const HOJE = new Date();
const dia = (offset) => new Date(Date.UTC(HOJE.getUTCFullYear(), HOJE.getUTCMonth(), HOJE.getUTCDate() + offset));
const hora = (offset, h, m = 0) => new Date(dia(offset).getTime() + (h + 3) * 3600_000 + m * 60_000);

// --- apagar a demonstração anterior -----------------------------------------
async function apagarTenant(tenantId) {
  const tabelas = await prisma.$queryRaw`
    SELECT table_name FROM information_schema.columns
     WHERE table_schema = 'public' AND column_name = 'tenant_id' AND table_name <> 'tenants'`;
  // Ordena: tabelas que apontam para outras saem antes (filhas primeiro).
  const fks = await prisma.$queryRaw`
    SELECT tc.table_name AS filha, ccu.table_name AS mae
      FROM information_schema.table_constraints tc
      JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name
     WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'`;
  const nomes = tabelas.map((t) => t.table_name);
  const maes = new Map(nomes.map((n) => [n, new Set()]));
  for (const { filha, mae } of fks) if (maes.has(filha) && maes.has(mae) && filha !== mae) maes.get(mae).add(filha);
  const ordem = [];
  const visto = new Set();
  const visitar = (n) => {
    if (visto.has(n)) return;
    visto.add(n);
    for (const filha of maes.get(n) || []) visitar(filha);
    ordem.push(n);
  };
  nomes.forEach(visitar);
  let pendentes = ordem;
  // Se sobrar alguma dependência circular, novas passadas resolvem.
  for (let passada = 0; passada < 12 && pendentes.length; passada += 1) {
    const falharam = [];
    for (const tabela of pendentes) {
      try {
        await prisma.$executeRawUnsafe(`DELETE FROM "${tabela}" WHERE tenant_id = $1`, tenantId);
      } catch {
        falharam.push(tabela);
      }
    }
    pendentes = falharam;
  }
  if (pendentes.length) throw new Error(`Não foi possível apagar: ${pendentes.join(", ")}`);
  await prisma.tenants.delete({ where: { id: tenantId } });
}

const existente = await prisma.tenants.findUnique({ where: { slug: SLUG } });
if (existente && !RECRIAR) {
  console.log(`A demonstração já existe (empresa ${existente.id}). Entre com ${EMAIL} / ${SENHA}.`);
  console.log("Para apagar e criar de novo: node scripts/seed-demo.mjs --recriar");
  process.exit(0);
}
if (existente) {
  log("Apagando a demonstração anterior…");
  await apagarTenant(existente.id);
}
const emailEmUso = await prisma.users.findUnique({ where: { email: EMAIL } });
if (emailEmUso) {
  console.error(`O e-mail ${EMAIL} já é usado por outra empresa (${emailEmUso.tenant_id}). Nada foi criado.`);
  process.exit(1);
}

// --- empresa e usuários ------------------------------------------------------
const tenant = await prisma.tenants.create({
  data: {
    nome: "Transportadora Horizonte",
    slug: SLUG,
    ativo: true,
    billing_exempt: true,
    features: { telemetria: true, notas_estoque: true, transporte_fiscal: true },
    onboarding_completed_at: new Date(),
  },
});
const T = tenant.id;
const senhaHash = await hashPassword(SENHA);
const gestor = await prisma.users.create({
  data: { tenant_id: T, email: EMAIL, nome: "Carla Mendes", password_hash: senhaHash, role: "admin", ativo: true },
});
await prisma.users.create({
  data: { tenant_id: T, email: "operador@horizonte.local", nome: "Bruno Lima", password_hash: senhaHash, role: "operator", ativo: true },
});
log(`Empresa ${tenant.nome} (id ${T}) e usuários criados`);

// --- motoristas -------------------------------------------------------------
const MOTORISTAS = [
  { nome: "João Silva", cnh: 5, ibutton: "01A2B3C4D5E6F701" },
  { nome: "Maria Souza", cnh: 400 },
  { nome: "Pedro Almeida", cnh: -12 },
  { nome: "Rafael Costa", cnh: 25 },
  { nome: "Lucas Ferreira", cnh: 800 },
  { nome: "Ana Ribeiro", cnh: 300 },
];
const motoristas = [];
for (const [i, m] of MOTORISTAS.entries()) {
  motoristas.push(
    await prisma.motoristas.create({
      data: {
        tenant_id: T,
        nome: m.nome,
        cpf: `000${String(100000000 + i * 1111111).slice(0, 8)}`.slice(-11),
        cnh: String(10000000000 + i * 123456789).slice(0, 11),
        cnh_categoria: "E",
        cnh_validade: dia(m.cnh),
        telefone: "(41) 99999-1234",
        ibutton_id: m.ibutton ?? null,
      },
    }),
  );
}

// --- veículos ---------------------------------------------------------------
// placa, tipo, marca, modelo, ano, km, pneus, motorista, rastreador (destinos, L/km, perfil)
const VEICULOS = [
  ["ABC1D23", "cavalo", "Volvo", "FH 540", 2021, 125430, 10, 0, { dest: ["Ponta Grossa", "Paranaguá"], lkm: 0.36, brusco: 0.012 }],
  ["DEF4G56", "cavalo", "Scania", "R 450", 2020, 289320, 10, 1, { dest: ["Joinville", "Paranaguá"], lkm: 0.41, brusco: 0.03 }],
  ["GHI7J89", "truck", "Mercedes-Benz", "Atego 2430", 2019, 198200, 10, 2, { dest: ["Ponta Grossa"], lkm: 0.38, brusco: 0.02 }],
  ["JKL0M12", "truck", "Volkswagen", "Constellation 24.280", 2022, 76510, 10, 3, { dest: ["Araucária", "Paranaguá"], lkm: 0.34, brusco: 0.004 }],
  ["MNO3P45", "cavalo", "DAF", "XF 530", 2023, 45210, 10, 4, { dest: ["Joinville"], lkm: 0.44, brusco: 0.025 }],
  ["QRS6T78", "carreta", "Randon", "Graneleira 3 eixos", 2018, 0, 12, null, null],
  ["UVW9X01", "carreta", "Librelato", "Sider", 2021, 0, 12, null, null],
  ["YZA2B34", "truck", "Iveco", "Tector 240E28", 2017, 342900, 10, 5, null],
];
const caminhoes = [];
for (const [placa, tipo, marca, modelo, ano, km, pneus, m] of VEICULOS) {
  caminhoes.push(
    await prisma.caminhoes.create({
      data: {
        tenant_id: T,
        placa,
        tipo_veiculo: tipo,
        marca,
        modelo,
        ano,
        km_atual: km,
        qtd_pneus: pneus,
        config_eixos: tipo === "carreta" ? null : "6x2",
        motorista_id: m != null ? motoristas[m].id : null,
        motorista: m != null ? motoristas[m].nome : null,
      },
    }),
  );
}
const camPorPlaca = Object.fromEntries(caminhoes.map((c) => [c.placa, c]));
log(`${motoristas.length} motoristas e ${caminhoes.length} veículos`);

// --- tabelas de apoio (globais) ---------------------------------------------
async function tipoGasto(nome) {
  return prisma.tipos_gastos.upsert({ where: { nome_tipo: nome }, update: {}, create: { nome_tipo: nome } });
}
const TIPO = {
  combustivel: (await tipoGasto("Combustível")).id,
  pedagio: (await tipoGasto("Pedágio")).id,
  multa: (await tipoGasto("Multa")).id,
  manutencao: (await tipoGasto("Manutenção")).id,
  alimentacao: (await tipoGasto("Alimentação")).id,
  hospedagem: (await tipoGasto("Hospedagem")).id,
};

// --- gastos dos últimos 6 meses -----------------------------------------------
const ativos = ["ABC1D23", "DEF4G56", "GHI7J89", "JKL0M12", "MNO3P45", "YZA2B34"];
const gastos = [];
let k = 0;
for (let mes = 5; mes >= 1; mes -= 1) {
  for (const placa of ativos) {
    k += 1;
    const c = camPorPlaca[placa];
    const litros = Math.round(entre(300, 480));
    gastos.push({
      caminhao_id: c.id, tipo_gasto_id: TIPO.combustivel, motorista_id: c.motorista_id,
      data_gasto: dia(-mes * 30 - (k % 20)), valor: dinheiro(litros * entre(5.9, 6.3)),
      quantidade_combustivel: litros, km_registro: Math.max(1, (c.km_atual || 0) - mes * 9000 + (k % 5) * 100),
      status_pagamento: "pago", descricao: "Abastecimento posto rede", empresa: "Posto Rede Sul",
    });
    if (k % 2 === 0) {
      gastos.push({
        caminhao_id: c.id, tipo_gasto_id: TIPO.pedagio, motorista_id: c.motorista_id,
        data_gasto: dia(-mes * 30 - 3), valor: dinheiro(entre(120, 420)), status_pagamento: "pago", descricao: "Pedágio",
      });
    }
  }
}
gastos.push(
  { caminhao_id: camPorPlaca.DEF4G56.id, tipo_gasto_id: TIPO.multa, motorista_id: motoristas[1].id, data_gasto: dia(-20), valor: 293.47, status_pagamento: "pendente", data_vencimento: dia(-2), descricao: "Excesso de velocidade BR-277" },
  { caminhao_id: camPorPlaca.GHI7J89.id, tipo_gasto_id: TIPO.multa, motorista_id: motoristas[2].id, data_gasto: dia(-10), valor: 195.23, status_pagamento: "pendente", data_vencimento: dia(6) },
  { caminhao_id: camPorPlaca.DEF4G56.id, tipo_gasto_id: TIPO.manutencao, data_gasto: dia(-6), valor: 1850, status_pagamento: "pago", descricao: "Troca de pastilhas e lonas de freio", empresa: "Scania Curitiba" },
  { caminhao_id: camPorPlaca.MNO3P45.id, tipo_gasto_id: TIPO.manutencao, data_gasto: dia(-4), valor: 920, status_pagamento: "pendente", data_vencimento: dia(10), descricao: "Revisão do sistema de arrefecimento", empresa: "DAF Paraná" },
);
await prisma.gastos.createMany({ data: gastos.map((g) => ({ tenant_id: T, ...g })) });

// --- manutenções (checklist) ------------------------------------------------
async function item(nome) {
  return (await prisma.itens_checklist.upsert({ where: { nome_item: nome }, update: {}, create: { nome_item: nome } })).id;
}
await prisma.checklist.createMany({
  data: [
    { caminhao_id: camPorPlaca.ABC1D23.id, item_id: await item("Troca de óleo"), data_manutencao: dia(-60), km_manutencao: 115000, valor: 1450, oficina: "Oficina Diesel Sul", proxima_km: 125800 },
    { caminhao_id: camPorPlaca.DEF4G56.id, item_id: await item("Freios"), data_manutencao: dia(-200), km_manutencao: 250000, valor: 3890, oficina: "Scania Curitiba", proxima_data: dia(-5) },
    { caminhao_id: camPorPlaca.GHI7J89.id, item_id: await item("Filtros"), data_manutencao: dia(-15), km_manutencao: 197000, valor: 680, proxima_km: 217000 },
    { caminhao_id: camPorPlaca.YZA2B34.id, item_id: await item("Embreagem"), data_manutencao: dia(-90), km_manutencao: 320000, valor: 5200, oficina: "Iveco Center", proxima_data: dia(18) },
    { caminhao_id: camPorPlaca.JKL0M12.id, item_id: await item("Troca de óleo"), data_manutencao: dia(-30), km_manutencao: 70000, valor: 980 },
  ].map((c) => ({ tenant_id: T, ...c })),
});

// --- pneus --------------------------------------------------------------------
const emUso = await prisma.status_pneus.upsert({ where: { nome_status: "Em uso" }, update: {}, create: { nome_status: "Em uso" } });
const estoque = await prisma.status_pneus.upsert({ where: { nome_status: "Estoque" }, update: {}, create: { nome_status: "Estoque" } });
const posicoes = await prisma.posicoes_pneus.findMany({ orderBy: { id: "asc" } });
const posicao = (re, i) => (posicoes.filter((p) => re.test(p.nome_posicao))[i] || posicoes[i])?.id ?? null;
const pneus = [0, 1, 2, 3].map((i) => ({
  tenant_id: T, caminhao_id: camPorPlaca.ABC1D23.id,
  posicao_id: i < 2 ? posicao(/^Dianteiro/i, i) : posicao(/^Eixo 2 - Externo/i, i - 2),
  status_id: emUso.id, marca: "Michelin", modelo: "X Multi Z 295/80", km_instalacao: i < 2 ? 40000 : 100000,
  vida_util_km: 100000, data_instalacao: dia(-300),
}));
pneus.push(
  ...[0, 1].map(() => ({ tenant_id: T, status_id: estoque.id, marca: "Bridgestone", modelo: "R268 295/80", vida_util_km: 110000 })),
);
await prisma.pneus.createMany({ data: pneus });
log("Gastos, manutenções e pneus");

// --- viagens -----------------------------------------------------------------
const CLIENTES = ["Cooperativa Agrária", "Porto Sul Logística", "Madeireira Ipê", "Cerealista Campos Gerais", "Atacado Joinville"];
const ROTAS = [
  ["Curitiba/PR", "Paranaguá/PR", 95, "Soja a granel"],
  ["Ponta Grossa/PR", "Paranaguá/PR", 210, "Milho a granel"],
  ["Curitiba/PR", "Joinville/SC", 130, "Paletes de madeira"],
  ["Araucária/PR", "São Paulo/SP", 410, "Bobinas de aço"],
  ["Curitiba/PR", "Ponta Grossa/PR", 115, "Fertilizante ensacado"],
];
let numero = 0;
let viagensCriadas = 0;
const camViagem = ["ABC1D23", "DEF4G56", "GHI7J89", "JKL0M12", "MNO3P45", "YZA2B34"];
for (let i = 0; i < 16; i += 1) {
  const placa = camViagem[i % camViagem.length];
  const c = camPorPlaca[placa];
  const [origem, destino, km, carga] = ROTAS[i % ROTAS.length];
  const cliente = CLIENTES[i % CLIENTES.length];
  const offset = -58 + i * 3.5;
  const emAndamento = i >= 14;
  const saida = hora(Math.floor(offset), 6 + (i % 4));
  const chegada = new Date(saida.getTime() + (km / 65) * 3600_000 + 3600_000);
  const kmInicial = (c.km_atual || 100000) - (16 - i) * 1200;
  const frete = dinheiro(km * entre(9.5, 13));
  const vencimento = dia(Math.floor(offset) + 20);
  const recebido = !emAndamento && i < 9 ? dia(Math.floor(offset) + 25 + (i % 6)) : null;
  numero += 1;
  const v = await prisma.viagens.create({
    data: {
      tenant_id: T, numero, caminhao_id: c.id, motorista_id: c.motorista_id,
      motorista_nome: motoristas.find((m) => m.id === c.motorista_id)?.nome ?? null,
      status: emAndamento ? "em_andamento" : "finalizada", origem, destino,
      cliente_nome: cliente, carga_descricao: carga, carga_peso_kg: Math.round(entre(18000, 32000)),
      valor_frete: frete, frete_vencimento: vencimento, frete_recebido_em: recebido,
      saida_em: saida, chegada_em: emAndamento ? null : chegada, km_inicial: kmInicial,
      km_final: emAndamento ? null : kmInicial + km * 2,
      criado_por: gestor.id, iniciado_por: gestor.id, encerrado_por: emAndamento ? null : gestor.id,
      iniciado_em: saida, encerrado_em: emAndamento ? null : chegada,
    },
  });
  const desp = [
    { tipo_gasto_id: TIPO.pedagio, valor: dinheiro(km * 0.45), descricao: "Pedágios da rota" },
    { tipo_gasto_id: TIPO.alimentacao, valor: dinheiro(entre(45, 110)), descricao: "Refeição na estrada" },
  ];
  if (km > 200) {
    const litros = Math.round(km * 2 * 0.38);
    desp.push({ tipo_gasto_id: TIPO.combustivel, valor: dinheiro(litros * 6.15), quantidade_combustivel: litros, descricao: "Diesel S10 na estrada" });
  }
  if (km > 300) desp.push({ tipo_gasto_id: TIPO.hospedagem, valor: 160, descricao: "Pernoite" });
  await prisma.gastos.createMany({
    data: desp.map((d) => ({
      tenant_id: T, caminhao_id: c.id, motorista_id: c.motorista_id, viagem_id: v.id,
      data_gasto: dia(Math.floor(offset)), registrado_em: new Date(saida.getTime() + 2 * 3600_000),
      status_pagamento: "pago", ...d,
    })),
  });
  viagensCriadas += 1;
}
numero += 1;
await prisma.viagens.create({
  data: {
    tenant_id: T, numero, caminhao_id: camPorPlaca.JKL0M12.id, motorista_id: camPorPlaca.JKL0M12.motorista_id,
    motorista_nome: motoristas[3].nome, status: "planejada", origem: "Curitiba/PR", destino: "Londrina/PR",
    cliente_nome: "Cerealista Campos Gerais", carga_descricao: "Trigo ensacado", valor_frete: 5200,
    saida_em: hora(2, 7), km_inicial: camPorPlaca.JKL0M12.km_atual, criado_por: gestor.id,
  },
});
log(`${viagensCriadas + 1} viagens com frete, carga e despesas`);

// --- telemetria: 10 dias pelo caminho real do rastreador -------------------
const CWB = [-25.4284, -49.2733];
const DEST = {
  "Ponta Grossa": [-25.0945, -50.1633],
  Paranaguá: [-25.5205, -48.5095],
  Joinville: [-26.3045, -48.8487],
  Araucária: [-25.5859, -49.4047],
};
const raio = (x) => (x * Math.PI) / 180;
function distKm(a, b) {
  const dLat = raio(b[0] - a[0]);
  const dLng = raio(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(raio(a[0])) * Math.cos(raio(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

function trecho(de, para, inicioMs, estado, perfil, ibutton) {
  const kmEstrada = distKm(de, para) * 1.25;
  const cruzeiro = 70 + rnd() * 15;
  const minutos = Math.round((kmEstrada / cruzeiro) * 60) + 10;
  const pontos = [];
  for (let i = 0; i <= minutos; i += 1) {
    const f = i / minutos;
    const curva = Math.sin(f * Math.PI) * 0.03;
    const urbano = f < 0.06 || f > 0.94;
    let vel = i === 0 || i === minutos ? 0 : urbano ? 25 + rnd() * 20 : cruzeiro + (rnd() - 0.5) * 16;
    const passo = i === 0 ? 0 : kmEstrada / minutos;
    estado.odoM += passo * 1000;
    estado.fuelMl += passo * perfil.lkm * 1000;
    const io = {
      ones: [{ id: IO.GSM_SIGNAL, value: 3 + Math.floor(rnd() * 3) }],
      twos: [{ id: IO.EXTERNAL_VOLTAGE_MV, value: Math.round(27200 + rnd() * 600) }],
      eights: ibutton ? [{ id: IO.IBUTTON, value: ibutton }] : [],
    };
    let eventIoId = IO.IGNITION;
    if (!urbano && rnd() < perfil.brusco) {
      const tipo = rnd() < 0.55 ? 2 : rnd() < 0.6 ? 1 : 3;
      io.ones.push({ id: IO.GREEN_DRIVING_TYPE, value: tipo }, { id: IO.GREEN_DRIVING_VALUE, value: 32 + Math.floor(rnd() * 25) });
      eventIoId = IO.GREEN_DRIVING_TYPE;
    } else if (!urbano && rnd() < perfil.brusco * 0.6) {
      vel = 92 + rnd() * 14;
      io.ones.push({ id: IO.OVERSPEEDING, value: Math.round(vel) });
      eventIoId = IO.OVERSPEEDING;
    }
    pontos.push({
      recordedAt: new Date(inicioMs + i * 60_000),
      latitude: de[0] + (para[0] - de[0]) * f + curva * (rnd() - 0.5),
      longitude: de[1] + (para[1] - de[1]) * f + curva * (rnd() - 0.5),
      speedKmh: Math.round(vel),
      ignition: i < minutos,
      angle: 0,
      satellites: 9 + Math.floor(rnd() * 6),
      odometerM: Math.round(estado.odoM),
      fuelUsedMl: Math.round(estado.fuelMl),
      eventIoId,
      io,
    });
  }
  return { pontos, fimMs: inicioMs + minutos * 60_000 };
}

const DIAS_TELEMETRIA = 10;
let dispositivos = 0;
for (const [idx, linha] of VEICULOS.entries()) {
  const perfil = linha[8];
  if (!perfil) continue;
  const c = caminhoes[idx];
  const imei = `35209408${String(T).padStart(3, "0").slice(-3)}${String(idx + 1).padStart(4, "0")}`;
  const device = await createTelemetryDevice({
    tenantId: T, externalId: `demo-${SLUG}-${c.placa}`, nome: `Rastreador ${c.placa}`,
    credential: `demo-${SLUG}-${c.placa}-segredo-123456`, manufacturer: "Teltonika", model: "FMB920",
    imei, protocol: "teltonika", ownershipType: "ATRACK",
  });
  await assignTelemetryDevice({ tenantId: T, deviceId: device.id, caminhaoId: c.id, inicioEm: hora(-DIAS_TELEMETRIA - 2, 0) });
  const ibutton = motoristas.find((m) => m.id === c.motorista_id)?.ibutton_id ?? null;
  const estado = { odoM: Number(c.km_atual) * 1000, fuelMl: 48_000_000 + idx * 1_000_000 };
  for (let d = -DIAS_TELEMETRIA; d <= 0; d += 1) {
    if (dia(d).getUTCDay() === 0) continue; // domingo parado
    const destino = DEST[perfil.dest[(d + DIAS_TELEMETRIA) % perfil.dest.length]];
    let t = hora(d, 7, Math.floor(rnd() * 40)).getTime();
    if (t > Date.now() - 3 * 3600_000) continue; // hoje só se já passou
    const ida = trecho(CWB, destino, t, estado, perfil, ibutton);
    t = ida.fimMs + (60 + Math.floor(rnd() * 60)) * 60_000;
    const volta = trecho(destino, CWB, t, estado, perfil, ibutton);
    const registros = [...ida.pontos, ...volta.pontos].filter((p) => p.recordedAt.getTime() < Date.now());
    for (let i = 0; i < registros.length; i += 10) {
      const pacote = buildAvlPacket({ codecId: CODEC8_EXTENDED, records: registros.slice(i, i + 10) });
      const lido = tryParseAvlPacket(pacote);
      await enqueueTeltonikaRecords(device, lido.records, imei);
    }
    await waitForTelemetryQueueIdle();
  }
  await prisma.caminhoes.update({ where: { id: c.id }, data: { km_atual: Math.round(estado.odoM / 1000) } });
  dispositivos += 1;
  log(`Telemetria de ${c.placa}: ${DIAS_TELEMETRIA} dias`);
}
await prisma.telemetry_geofences.create({
  data: { tenant_id: T, name: "Pátio Curitiba", shape: "circle", enabled: true, geometry: { center: { lat: CWB[0], lng: CWB[1] }, radius_m: 900 } },
});

console.log("");
console.log(`Pronto! ${dispositivos} rastreadores com ${DIAS_TELEMETRIA} dias de dados.`);
console.log(`Entre com ${EMAIL} / ${SENHA} (administrador) ou operador@horizonte.local / ${SENHA}.`);
await prisma.$disconnect();
process.exit(0);
