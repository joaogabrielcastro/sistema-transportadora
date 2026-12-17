import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import prisma from "../../lib/prisma.js";
import { logger } from "../../utils/logger.js";
import { PERMISSIONS } from "../../utils/permissions.js";
import { syncKmFromRegistro } from "../KmCaminhaoService.js";
import { AuditService } from "../AuditService.js";
import { ObjectStorage } from "../ObjectStorage.js";
import { ClienteService } from "../clientes/ClienteService.js";
import { calcularResultados } from "./viagemResultado.js";
import { resolveCombustivelTipoId } from "../../utils/tiposGastos.js";
import {
  VIAGENS_ROOT,
  ensureUploadDirs,
  resolverPathNaRaiz,
  viagemDocsDir,
} from "../../utils/uploadPaths.js";
import {
  DESPESA_ANTES_SAIDA_MS,
  assertEncerramentoValido,
  assertNotFuture,
  assertPermission,
  dataLocalBrasil,
  diaIso,
  diasAtraso,
  diffFields,
  situacaoFrete,
  httpError,
  sanitizeHistoricoAlteracoes,
  viagemIndicadores,
  viagemVisibility,
} from "./viagemRules.js";

/**
 * Controle de viagens e operações.
 *
 * Toda função recebe `actor` = { id, nome, email, permissions } (req.context.user).
 * As rotas já exigem a permissão principal; aqui ficam as regras compostas
 * (ex.: criar já iniciando exige criar + iniciar) e o corte dos campos
 * financeiros conforme `viagens.financeiro`.
 */

const userNome = { select: { id: true, nome: true } };

const viagemInclude = {
  caminhoes: { select: { id: true, placa: true, marca: true, modelo: true, tipo_veiculo: true } },
  motoristas: { select: { id: true, nome: true } },
  criado_por_user: userNome,
  iniciado_por_user: userNome,
  encerrado_por_user: userNome,
  cancelado_por_user: userNome,
  viagem_trechos: { orderBy: { ordem: "asc" } },
};

const despesaInclude = {
  tipos_gastos: { select: { id: true, nome_tipo: true } },
  criado_por_user: userNome,
};

const EDITABLE_FIELDS = [
  "caminhao_id",
  "motorista_id",
  "saida_em",
  "chegada_em",
  "origem",
  "destino",
  "km_inicial",
  "km_final",
  "observacoes",
  "observacoes_encerramento",
  "ocorrencias",
  "cliente_nome",
  "carga_descricao",
  "carga_peso_kg",
  "valor_frete",
  "frete_vencimento",
  "comissao_pct",
];

const DESPESA_FIELDS = [
  "tipo_gasto_id",
  "descricao",
  "valor",
  "registrado_em",
  "quantidade_combustivel",
  "km_registro",
];

const actorId = (actor) => {
  const n = Number(actor?.id);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const pessoa = (u) => (u ? { id: u.id, nome: u.nome } : null);
const num = (v) => (v == null ? null : Number(v));

// ——— Apresentação ———

function presentTrecho(t, vis, status) {
  const hoje = dataLocalBrasil(new Date());
  const sit = vis.financeiro ? situacaoFrete({ ...t, status }, hoje) : null;
  return {
    id: t.id,
    ordem: t.ordem,
    origem: t.origem,
    destino: t.destino,
    carregado: t.carregado,
    cliente_nome: t.cliente_nome ?? null,
    carga_descricao: t.carga_descricao ?? null,
    carga_peso_kg: num(t.carga_peso_kg),
    valor_frete: vis.financeiro ? num(t.valor_frete) : null,
    cliente_id: t.cliente_id ?? null,
    frete_vencimento: vis.financeiro ? diaIso(t.frete_vencimento) : null,
    frete_recebido_em: vis.financeiro ? diaIso(t.frete_recebido_em) : null,
    frete_situacao: sit,
    dias_atraso: sit === "vencido" ? diasAtraso(t.frete_vencimento, hoje) : null,
  };
}

function presentViagem(v, totals, vis, resultados = null) {
  const t = totals?.get(v.id) || { total: 0, qtd: 0 };
  const ind = viagemIndicadores(v, t.total);
  const res = vis.financeiro ? resultados?.get(v.id) ?? null : null;
  return {
    id: v.id,
    numero: v.numero,
    status: v.status,
    caminhao: v.caminhoes
      ? { id: v.caminhoes.id, placa: v.caminhoes.placa, marca: v.caminhoes.marca, modelo: v.caminhoes.modelo }
      : { id: v.caminhao_id },
    motorista: v.motorista_id || v.motorista_nome
      ? { id: v.motorista_id, nome: v.motoristas?.nome ?? v.motorista_nome }
      : null,
    origem: v.origem,
    destino: v.destino,
    cliente_id: v.cliente_id ?? null,
    cliente_nome: v.cliente_nome ?? null,
    carga_descricao: v.carga_descricao ?? null,
    carga_peso_kg: num(v.carga_peso_kg),
    saida_em: v.saida_em,
    chegada_em: v.chegada_em,
    km_inicial: v.km_inicial,
    km_final: v.km_final,
    km_percorrido: ind.km_percorrido,
    duracao_min: ind.duracao_min,
    observacoes: v.observacoes,
    observacoes_encerramento: v.observacoes_encerramento,
    ocorrencias: v.ocorrencias,
    tem_ocorrencia: Boolean(v.ocorrencias && v.ocorrencias.trim()),
    motivo_cancelamento: v.motivo_cancelamento,
    criado_por: pessoa(v.criado_por_user),
    iniciado_por: pessoa(v.iniciado_por_user),
    encerrado_por: pessoa(v.encerrado_por_user),
    cancelado_por: pessoa(v.cancelado_por_user),
    criado_em: v.criado_em,
    iniciado_em: v.iniciado_em,
    encerrado_em: v.encerrado_em,
    cancelado_em: v.cancelado_em,
    atualizado_em: v.atualizado_em,
    qtd_despesas: vis.despesas ? t.qtd : null,
    total_despesas: vis.financeiro ? ind.total_despesas : null,
    custo_por_km: vis.financeiro ? ind.custo_por_km : null,
    valor_frete: vis.financeiro ? ind.valor_frete : null,
    lucro: vis.financeiro ? (res ? res.lucro : ind.lucro) : null,
    margem_pct: vis.financeiro ? (res ? res.margem_pct : ind.margem_pct) : null,
    comissao_pct: vis.financeiro ? num(v.comissao_pct) : null,
    trechos: (v.viagem_trechos || []).map((tr) => presentTrecho(tr, vis, v.status)),
    /** Fretes, comissão, diesel pelos km e lucro ou prejuízo (só com acesso financeiro). */
    resultado: res,
    frete_vencimento: vis.financeiro ? diaIso(v.frete_vencimento) : null,
    frete_recebido_em: vis.financeiro ? diaIso(v.frete_recebido_em) : null,
    frete_situacao: vis.financeiro ? situacaoFrete(v, dataLocalBrasil(new Date())) : null,
    financeiro_visivel: vis.financeiro,
  };
}

function presentDespesa(g, vis) {
  return {
    id: g.id,
    viagem_id: g.viagem_id,
    tipo_gasto_id: g.tipo_gasto_id,
    categoria: g.tipos_gastos?.nome_tipo ?? null,
    descricao: g.descricao,
    valor: vis.financeiro ? num(g.valor) : null,
    registrado_em: g.registrado_em ?? g.data_gasto,
    quantidade_combustivel: num(g.quantidade_combustivel),
    km_registro: g.km_registro,
    criado_por: pessoa(g.criado_por_user),
    tem_comprovante: Boolean(g.comprovante_path),
    comprovante_nome: g.comprovante_nome,
  };
}

function despesaSnapshot(g, categoria) {
  return {
    categoria: categoria ?? g.tipos_gastos?.nome_tipo ?? null,
    tipo_gasto_id: g.tipo_gasto_id,
    descricao: g.descricao,
    valor: num(g.valor),
    registrado_em: g.registrado_em ? new Date(g.registrado_em).toISOString() : null,
    quantidade_combustivel: num(g.quantidade_combustivel),
    km_registro: g.km_registro,
    comprovante_nome: g.comprovante_nome ?? null,
    comprovante_path: g.comprovante_path ?? null,
  };
}

async function despesaTotals(client, viagemIds) {
  const map = new Map();
  if (!viagemIds.length) return map;
  const rows = await client.gastos.groupBy({
    by: ["viagem_id"],
    where: { viagem_id: { in: viagemIds } },
    _sum: { valor: true },
    _count: { _all: true },
  });
  for (const r of rows) {
    map.set(r.viagem_id, { total: Number(r._sum.valor || 0), qtd: r._count._all });
  }
  return map;
}

async function historico(client, tenantId, viagemId, actor, acao, { alteracoes = null, motivo = null, despesaId = null } = {}) {
  await client.viagem_historico.create({
    data: {
      tenant_id: Number(tenantId),
      viagem_id: Number(viagemId),
      user_id: actorId(actor),
      user_nome: actor?.nome ? String(actor.nome).slice(0, 120) : actor?.email ? String(actor.email).slice(0, 120) : null,
      acao,
      despesa_id: despesaId,
      alteracoes: alteracoes ?? undefined,
      motivo: motivo || null,
    },
  });
}

// ——— Validações com banco ———

async function loadViagem(client, tenantId, id) {
  const v = await client.viagens.findFirst({
    where: { id: Number(id), tenant_id: Number(tenantId) },
    include: viagemInclude,
  });
  if (!v) throw httpError("Viagem não encontrada", 404, "VIAGEM_NAO_ENCONTRADA");
  return v;
}

async function assertCaminhao(client, tenantId, caminhaoId) {
  const c = await client.caminhoes.findFirst({
    where: { id: Number(caminhaoId), tenant_id: Number(tenantId) },
    select: { id: true, placa: true, tipo_veiculo: true, km_atual: true, empresa: true },
  });
  if (!c) throw httpError("Caminhão não encontrado", 400, "VIAGEM_CAMINHAO");
  if (c.tipo_veiculo === "carreta") {
    throw httpError("Carreta não faz viagem sozinha: escolha o cavalo ou o truck.", 400, "VIAGEM_CARRETA");
  }
  return c;
}

async function assertMotorista(client, tenantId, motoristaId) {
  const m = await client.motoristas.findFirst({
    where: { id: Number(motoristaId), tenant_id: Number(tenantId) },
    select: { id: true, nome: true, ativo: true },
  });
  if (!m) throw httpError("Motorista não encontrado", 400, "VIAGEM_MOTORISTA");
  if (!m.ativo) throw httpError("Motorista inativo não pode assumir viagem.", 400, "VIAGEM_MOTORISTA_INATIVO");
  return m;
}

async function assertLivreParaViagem(client, tenantId, { caminhaoId, motoristaId, exceptId = null }) {
  const notSelf = exceptId ? { id: { not: Number(exceptId) } } : {};
  if (caminhaoId) {
    const busy = await client.viagens.findFirst({
      where: { tenant_id: Number(tenantId), caminhao_id: Number(caminhaoId), status: "em_andamento", ...notSelf },
      select: { numero: true },
    });
    if (busy) {
      throw httpError(`Este caminhão já está na viagem nº ${busy.numero}, em andamento.`, 409, "VIAGEM_CAMINHAO_OCUPADO");
    }
  }
  if (motoristaId) {
    const busy = await client.viagens.findFirst({
      where: { tenant_id: Number(tenantId), motorista_id: Number(motoristaId), status: "em_andamento", ...notSelf },
      select: { numero: true },
    });
    if (busy) {
      throw httpError(`Este motorista já está na viagem nº ${busy.numero}, em andamento.`, 409, "VIAGEM_MOTORISTA_OCUPADO");
    }
  }
}

/** Corrida entre dois pedidos para o mesmo caminhão: o índice único parcial decide. */
function translateUniqueError(err) {
  if (err?.code === "P2002") {
    const target = JSON.stringify(err.meta || {});
    if (target.includes("em_andamento") || target.includes("caminhao_id")) {
      return httpError("Este caminhão já está em uma viagem em andamento.", 409, "VIAGEM_CAMINHAO_OCUPADO");
    }
  }
  return err;
}

/** Dados de gravação de um trecho (a ordem começa em 1, depois da ida). */
function trechoData(tenantId, viagemId, t, i) {
  return {
    tenant_id: Number(tenantId),
    viagem_id: Number(viagemId),
    ordem: i + 1,
    origem: t.origem,
    destino: t.destino,
    carregado: t.carregado !== false,
    cliente_nome: t.carregado === false ? null : t.cliente_nome ?? null,
    carga_descricao: t.carregado === false ? null : t.carga_descricao ?? null,
    carga_peso_kg: t.carregado === false ? null : t.carga_peso_kg ?? null,
    valor_frete: t.carregado === false ? null : t.valor_frete ?? null,
  };
}

function trechoDaViagem(v, trechoId) {
  const t = (v.viagem_trechos || []).find((tr) => tr.id === Number(trechoId));
  if (!t) throw httpError("Trecho não encontrado nesta viagem.", 404, "TRECHO_NAO_ENCONTRADO");
  return t;
}

const rotuloTrecho = (t) => `${t.origem} → ${t.destino}`;

/** Vencimento padrão do frete: saída + prazo de pagamento do cliente. */
async function vencimentoPadrao(tx, tenantId, clienteId, saidaEm) {
  if (!clienteId || !saidaEm) return null;
  const c = await tx.fiscal_clientes.findFirst({
    where: { id: Number(clienteId), tenant_id: Number(tenantId) },
    select: { prazo_pagamento_dias: true },
  });
  const prazo = Number(c?.prazo_pagamento_dias);
  if (!Number.isInteger(prazo) || prazo <= 0) return null;
  const d = new Date(`${dataLocalBrasil(new Date(saidaEm))}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + prazo);
  return d;
}

/**
 * Grava os trechos da viagem (substitui os anteriores). Cada trecho com frete
 * vira uma cobrança: liga ao cliente cadastrado, usa o vencimento informado
 * (ou o prazo do cliente) e mantém o recebimento quando o trecho na mesma
 * posição continua com o mesmo cliente e o mesmo valor.
 */
async function gravarTrechos(tx, tenantId, viagemId, saidaEm, novos, antigos = []) {
  const data = [];
  for (let i = 0; i < novos.length; i += 1) {
    const t = novos[i];
    const row = trechoData(tenantId, viagemId, t, i);
    let clienteId = null;
    if (row.cliente_nome) {
      const c = await ClienteService.resolverParaViagem(tx, tenantId, { cliente_nome: row.cliente_nome });
      clienteId = c?.cliente_id ?? null;
      if (c?.cliente_nome) row.cliente_nome = c.cliente_nome;
    }
    const temFrete = Number(row.valor_frete) > 0;
    const old = antigos[i];
    const mesmaCobranca =
      Boolean(old) &&
      temFrete &&
      Number(old.valor_frete) === Number(row.valor_frete) &&
      (old.cliente_nome ?? "").toLocaleLowerCase("pt-BR") === (row.cliente_nome ?? "").toLocaleLowerCase("pt-BR");
    let venc = t.frete_vencimento !== undefined ? t.frete_vencimento : mesmaCobranca ? old.frete_vencimento : undefined;
    if (venc === undefined) venc = temFrete ? await vencimentoPadrao(tx, tenantId, clienteId, saidaEm) : null;
    data.push({
      ...row,
      cliente_id: clienteId,
      frete_vencimento: temFrete ? venc ?? null : null,
      frete_recebido_em: mesmaCobranca ? old.frete_recebido_em ?? null : null,
    });
  }
  if (data.length) await tx.viagem_trechos.createMany({ data });
}

/** Resumo legível dos trechos para o histórico ("Iretama → São Francisco (soja) · vazio → Colombo"). */
function resumoTrechos(list) {
  if (!list?.length) return "sem trechos";
  return list
    .map((t) => {
      const carga = t.carregado === false ? "vazio" : t.carga_descricao || "carregado";
      return `${t.origem} → ${t.destino} (${carga})`;
    })
    .join(" · ");
}

/** % de comissão da última viagem do motorista (para não digitar toda vez). */
async function comissaoPadrao(client, tenantId, motoristaId) {
  const ultima = await client.viagens.findFirst({
    where: { tenant_id: Number(tenantId), motorista_id: Number(motoristaId), comissao_pct: { not: null } },
    orderBy: [{ saida_em: "desc" }, { id: "desc" }],
    select: { comissao_pct: true },
  });
  return ultima?.comissao_pct ?? null;
}

async function nextNumero(tx, tenantId) {
  // Serializa a numeração por empresa (lock liberado no fim da transação).
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`viagens:${Number(tenantId)}`}))`;
  const agg = await tx.viagens.aggregate({ where: { tenant_id: Number(tenantId) }, _max: { numero: true } });
  return (agg._max.numero || 0) + 1;
}

// ——— Comprovante ———

async function storeComprovante(tenantId, viagemId, file) {
  if (!file?.buffer?.length) return null;
  ensureUploadDirs();
  const dir = viagemDocsDir(tenantId, viagemId);
  await fs.mkdir(dir, { recursive: true });
  const ext = path.extname(file.originalname || "").toLowerCase() || ".pdf";
  const abs = path.join(dir, `${crypto.randomUUID()}${ext}`);
  await fs.writeFile(abs, file.buffer);
  const rel = path.relative(VIAGENS_ROOT, abs).split(path.sep).join("/");
  const stored = await ObjectStorage.putFile({
    key: `viagens/${rel}`,
    localPath: abs,
    contentType: file.mimetype,
  });
  return {
    comprovante_path: ObjectStorage.isS3Enabled() ? stored : rel,
    comprovante_nome: String(file.originalname || `comprovante${ext}`).slice(0, 255),
    comprovante_mime: String(file.mimetype || "application/octet-stream").slice(0, 100),
  };
}

// ——— Serviço ———

export class ViagemService {
  static async list(tenantId, actor, q) {
    const vis = viagemVisibility(actor.permissions);
    const where = { tenant_id: Number(tenantId) };
    if (q.status) where.status = Array.isArray(q.status) ? { in: q.status } : q.status;
    if (q.caminhao_id) where.caminhao_id = q.caminhao_id;
    if (q.motorista_id) where.motorista_id = q.motorista_id;
    if (q.de || q.ate) {
      where.saida_em = {};
      if (q.de) where.saida_em.gte = q.de;
      if (q.ate) where.saida_em.lte = q.ate;
    }
    if (q.origem) where.origem = { contains: q.origem, mode: "insensitive" };
    if (q.destino) where.destino = { contains: q.destino, mode: "insensitive" };
    if (q.cliente) where.cliente_nome = { contains: q.cliente, mode: "insensitive" };
    if (q.com_ocorrencias) where.AND = [{ ocorrencias: { not: null } }, { NOT: { ocorrencias: "" } }];
    if (q.q) {
      const n = Number(q.q);
      where.OR = [
        { origem: { contains: q.q, mode: "insensitive" } },
        { destino: { contains: q.q, mode: "insensitive" } },
        { caminhoes: { placa: { contains: q.q.replace(/[^a-z0-9]/gi, ""), mode: "insensitive" } } },
        { motorista_nome: { contains: q.q, mode: "insensitive" } },
        { cliente_nome: { contains: q.q, mode: "insensitive" } },
        { carga_descricao: { contains: q.q, mode: "insensitive" } },
        ...(Number.isInteger(n) && n > 0 ? [{ numero: n }] : []),
      ];
    }
    const [rows, total] = await prisma.$transaction([
      prisma.viagens.findMany({
        where,
        include: viagemInclude,
        orderBy: [{ saida_em: "desc" }, { id: "desc" }],
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      }),
      prisma.viagens.count({ where }),
    ]);
    const totals = await despesaTotals(prisma, rows.map((r) => r.id));
    const resultados = vis.financeiro ? await calcularResultados(prisma, rows) : null;
    return {
      items: rows.map((r) => presentViagem(r, totals, vis, resultados)),
      total,
      page: q.page,
      limit: q.limit,
      financeiro_visivel: vis.financeiro,
    };
  }

  static async get(tenantId, actor, id) {
    const vis = viagemVisibility(actor.permissions);
    const v = await loadViagem(prisma, tenantId, id);
    const totals = await despesaTotals(prisma, [v.id]);
    const resultados = vis.financeiro ? await calcularResultados(prisma, [v]) : null;
    const out = presentViagem(v, totals, vis, resultados);
    out.despesas = vis.despesas ? await this.listDespesas(tenantId, actor, v.id, { skipLoad: true }) : null;
    // Quanto cada categoria custou (somente com acesso financeiro e a despesas).
    if (vis.financeiro && vis.despesas) {
      const byCat = new Map();
      for (const d of out.despesas) {
        const k = d.categoria || "Outros";
        byCat.set(k, Math.round(((byCat.get(k) || 0) + (d.valor || 0)) * 100) / 100);
      }
      out.despesas_por_categoria = [...byCat.entries()]
        .map(([categoria, total]) => ({ categoria, total }))
        .sort((a, b) => b.total - a.total);
    }
    return out;
  }

  static async create(tenantId, actor, body) {
    assertPermission(actor.permissions, PERMISSIONS.VIAGENS_CREATE);
    assertFretePermitido(actor, body);
    if (body.iniciar) {
      assertPermission(actor.permissions, PERMISSIONS.VIAGENS_START, "Sem permissão para iniciar viagens. Salve como planejada.");
      assertNotFuture(body.saida_em, "A saída de uma viagem em andamento");
    }
    const caminhao = await assertCaminhao(prisma, tenantId, body.caminhao_id);
    const motorista = await assertMotorista(prisma, tenantId, body.motorista_id);
    if (body.iniciar) {
      await assertLivreParaViagem(prisma, tenantId, { caminhaoId: caminhao.id, motoristaId: motorista.id });
    }
    const uid = actorId(actor);
    const now = new Date();
    let created;
    try {
      created = await prisma.$transaction(async (tx) => {
        const numero = await nextNumero(tx, tenantId);
        const cliente = await ClienteService.resolverParaViagem(tx, tenantId, body);
        const v = await tx.viagens.create({
          data: {
            tenant_id: Number(tenantId),
            numero,
            caminhao_id: caminhao.id,
            motorista_id: motorista.id,
            motorista_nome: motorista.nome,
            status: body.iniciar ? "em_andamento" : "planejada",
            origem: body.origem,
            destino: body.destino,
            saida_em: body.saida_em,
            km_inicial: body.km_inicial,
            observacoes: body.observacoes ?? null,
            cliente_id: cliente?.cliente_id ?? null,
            cliente_nome: cliente?.cliente_nome ?? null,
            carga_descricao: body.carga_descricao ?? null,
            carga_peso_kg: body.carga_peso_kg ?? null,
            valor_frete: body.valor_frete ?? null,
            frete_vencimento: body.frete_vencimento ?? null,
            comissao_pct:
              body.comissao_pct !== undefined ? body.comissao_pct : await comissaoPadrao(tx, tenantId, motorista.id),
            criado_por: uid,
            iniciado_por: body.iniciar ? uid : null,
            iniciado_em: body.iniciar ? now : null,
          },
        });
        await historico(tx, tenantId, v.id, actor, "criada", {
          alteracoes: {
            caminhao: caminhao.placa,
            motorista: motorista.nome,
            origem: v.origem,
            destino: v.destino,
            saida_em: v.saida_em.toISOString(),
            km_inicial: v.km_inicial,
            status: v.status,
            ...(v.cliente_nome ? { cliente_nome: v.cliente_nome } : {}),
            ...(v.carga_descricao ? { carga_descricao: v.carga_descricao } : {}),
            ...(v.carga_peso_kg != null ? { carga_peso_kg: Number(v.carga_peso_kg) } : {}),
            ...(v.valor_frete != null ? { valor_frete: Number(v.valor_frete) } : {}),
            ...(v.comissao_pct != null ? { comissao_pct: Number(v.comissao_pct) } : {}),
            ...(body.trechos?.length ? { trechos: resumoTrechos(body.trechos) } : {}),
          },
        });
        if (body.trechos?.length) {
          await gravarTrechos(tx, tenantId, v.id, v.saida_em, body.trechos);
        }
        if (body.iniciar) await historico(tx, tenantId, v.id, actor, "iniciada");
        if (body.iniciar) await syncKmFromRegistro(caminhao.id, body.km_inicial, { tx, tenantId });
        return v;
      });
    } catch (err) {
      throw translateUniqueError(err);
    }
    logger.info("Viagem criada", { tenantId, viagemId: created.id, numero: created.numero, by: uid });
    return this.get(tenantId, actor, created.id);
  }

  static async start(tenantId, actor, id, body = {}) {
    const v = await loadViagem(prisma, tenantId, id);
    if (v.status !== "planejada") {
      throw httpError("Só viagens planejadas podem ser iniciadas.", 409, "VIAGEM_STATUS");
    }
    const saida = body.saida_em ?? new Date();
    assertNotFuture(saida, "A saída");
    await assertLivreParaViagem(prisma, tenantId, { caminhaoId: v.caminhao_id, motoristaId: v.motorista_id, exceptId: v.id });
    const patch = {
      status: "em_andamento",
      saida_em: saida,
      km_inicial: body.km_inicial ?? v.km_inicial,
      iniciado_por: actorId(actor),
      iniciado_em: new Date(),
    };
    try {
      await prisma.$transaction(async (tx) => {
        const r = await tx.viagens.updateMany({ where: { id: v.id, tenant_id: Number(tenantId), status: "planejada" }, data: patch });
        if (r.count === 0) throw httpError("A viagem mudou de situação. Atualize a tela.", 409, "VIAGEM_STATUS");
        const alteracoes = diffFields(v, patch, ["saida_em", "km_inicial"]);
        await historico(tx, tenantId, v.id, actor, "iniciada", { alteracoes: Object.keys(alteracoes).length ? alteracoes : null });
        await syncKmFromRegistro(v.caminhao_id, patch.km_inicial, { tx, tenantId });
      });
    } catch (err) {
      throw translateUniqueError(err);
    }
    return this.get(tenantId, actor, v.id);
  }

  static async finish(tenantId, actor, id, body) {
    const v = await loadViagem(prisma, tenantId, id);
    if (v.status !== "em_andamento") {
      throw httpError("Só viagens em andamento podem ser encerradas.", 409, "VIAGEM_STATUS");
    }
    assertNotFuture(body.chegada_em, "A chegada");
    assertEncerramentoValido(v, body);
    const totals = await despesaTotals(prisma, [v.id]);
    // Resultado com o km final já informado (diesel pelos km, comissão e trechos).
    const res = (
      await calcularResultados(prisma, [{ ...v, km_final: body.km_final, chegada_em: body.chegada_em }])
    ).get(v.id);
    await prisma.$transaction(async (tx) => {
      const r = await tx.viagens.updateMany({
        where: { id: v.id, tenant_id: Number(tenantId), status: "em_andamento" },
        data: {
          status: "finalizada",
          chegada_em: body.chegada_em,
          km_final: body.km_final,
          observacoes_encerramento: body.observacoes_encerramento ?? null,
          ocorrencias: body.ocorrencias ?? null,
          encerrado_por: actorId(actor),
          encerrado_em: new Date(),
        },
      });
      if (r.count === 0) throw httpError("A viagem mudou de situação. Atualize a tela.", 409, "VIAGEM_STATUS");
      const ind = viagemIndicadores({ ...v, status: "finalizada", ...body }, totals.get(v.id)?.total || 0);
      await historico(tx, tenantId, v.id, actor, "encerrada", {
        alteracoes: {
          chegada_em: new Date(body.chegada_em).toISOString(),
          km_final: body.km_final,
          km_percorrido: ind.km_percorrido,
          duracao_min: ind.duracao_min,
          total_despesas: ind.total_despesas,
          custo_por_km: ind.custo_por_km,
          ...(res?.lucro != null
            ? { valor_frete: res.receita, diesel: res.diesel, comissao: res.comissao, lucro: res.lucro, margem_pct: res.margem_pct }
            : {}),
          ocorrencias: body.ocorrencias ?? null,
        },
      });
      await syncKmFromRegistro(v.caminhao_id, body.km_final, { tx, tenantId });
    });
    return this.get(tenantId, actor, v.id);
  }

  static async update(tenantId, actor, id, body) {
    const v = await loadViagem(prisma, tenantId, id);
    if (v.status === "cancelada") throw httpError("Viagem cancelada não pode ser alterada.", 409, "VIAGEM_STATUS");
    const { motivo, ...changes } = body;
    assertFretePermitido(actor, changes);

    if (changes.caminhao_id != null && changes.caminhao_id !== v.caminhao_id && v.status !== "planejada") {
      throw httpError("O caminhão só pode ser trocado enquanto a viagem está planejada.", 409, "VIAGEM_TROCA_CAMINHAO");
    }
    const encerramento = ["chegada_em", "km_final", "observacoes_encerramento", "ocorrencias"];
    if (v.status !== "finalizada" && encerramento.some((f) => changes[f] !== undefined)) {
      throw httpError("Dados de chegada só podem ser editados em viagem finalizada.", 409, "VIAGEM_STATUS");
    }
    // Vencimento do frete se combina depois da entrega: não pede motivo.
    const soVencimento = Object.keys(changes).every((k) => k === "frete_vencimento");
    if (v.status === "finalizada" && !motivo && !soVencimento) {
      throw httpError("Informe o motivo para alterar uma viagem já finalizada.", 400, "VIAGEM_MOTIVO");
    }

    const patch = {};
    const extra = {};
    if (changes.caminhao_id != null && changes.caminhao_id !== v.caminhao_id) {
      const c = await assertCaminhao(prisma, tenantId, changes.caminhao_id);
      patch.caminhao_id = c.id;
      extra.caminhao = { de: v.caminhoes?.placa ?? null, para: c.placa };
    }
    if (changes.motorista_id != null && changes.motorista_id !== v.motorista_id) {
      const m = await assertMotorista(prisma, tenantId, changes.motorista_id);
      if (v.status === "em_andamento") await assertLivreParaViagem(prisma, tenantId, { motoristaId: m.id, exceptId: v.id });
      patch.motorista_id = m.id;
      patch.motorista_nome = m.nome;
      extra.motorista = { de: v.motoristas?.nome ?? v.motorista_nome ?? null, para: m.nome };
    }
    for (const f of EDITABLE_FIELDS) {
      if (f === "caminhao_id" || f === "motorista_id") continue;
      if (changes[f] !== undefined) patch[f] = changes[f];
    }
    const merged = { ...v, ...patch };
    if (v.status !== "planejada" && patch.saida_em) assertNotFuture(patch.saida_em, "A saída");
    if (patch.chegada_em) assertNotFuture(patch.chegada_em, "A chegada");
    assertEncerramentoValido(merged, merged);

    const cliente = await ClienteService.resolverParaViagem(prisma, tenantId, {
      cliente_id: changes.cliente_id,
      cliente_nome: changes.cliente_nome,
    });
    if (cliente) {
      patch.cliente_nome = cliente.cliente_nome;
      if (cliente.cliente_id !== v.cliente_id) {
        patch.cliente_id = cliente.cliente_id;
        // Mesmo nome, cadastro diferente: registra a troca no histórico.
        if (cliente.cliente_nome === v.cliente_nome) extra.cliente_id = { de: v.cliente_id ?? null, para: cliente.cliente_id };
      }
    }

    // Quem não vê valores recebe os trechos sem frete: mantém o frete gravado.
    const podeFinanceiro = viagemVisibility(actor.permissions).financeiro;
    const trechosNovos =
      changes.trechos === undefined
        ? undefined
        : changes.trechos.map((t, i) =>
            podeFinanceiro ? t : { ...t, valor_frete: v.viagem_trechos?.[i]?.valor_frete ?? null },
          );
    if (trechosNovos !== undefined && trechosMudaram(v.viagem_trechos, trechosNovos)) {
      extra.trechos = { de: resumoTrechos(v.viagem_trechos), para: resumoTrechos(trechosNovos) };
    }
    const alteracoes = {
      ...diffFields(v, patch, EDITABLE_FIELDS.filter((f) => f !== "caminhao_id" && f !== "motorista_id")),
      ...extra,
    };
    if (!Object.keys(alteracoes).length) return this.get(tenantId, actor, v.id);

    await prisma.$transaction(async (tx) => {
      await tx.viagens.updateMany({ where: { id: v.id, tenant_id: Number(tenantId) }, data: patch });
      if (extra.trechos) {
        await tx.viagem_trechos.deleteMany({ where: { viagem_id: v.id } });
        if (trechosNovos.length) {
          await gravarTrechos(tx, tenantId, v.id, merged.saida_em, trechosNovos, v.viagem_trechos || []);
        }
      }
      await historico(tx, tenantId, v.id, actor, "editada", { alteracoes, motivo });
      if (patch.km_final != null) await syncKmFromRegistro(merged.caminhao_id, patch.km_final, { tx, tenantId });
    });
    return this.get(tenantId, actor, v.id);
  }

  static async cancel(tenantId, actor, id, { motivo }) {
    const v = await loadViagem(prisma, tenantId, id);
    if (!["planejada", "em_andamento"].includes(v.status)) {
      throw httpError("Só viagens planejadas ou em andamento podem ser canceladas.", 409, "VIAGEM_STATUS");
    }
    await prisma.$transaction(async (tx) => {
      const r = await tx.viagens.updateMany({
        where: { id: v.id, tenant_id: Number(tenantId), status: v.status },
        data: { status: "cancelada", motivo_cancelamento: motivo, cancelado_por: actorId(actor), cancelado_em: new Date() },
      });
      if (r.count === 0) throw httpError("A viagem mudou de situação. Atualize a tela.", 409, "VIAGEM_STATUS");
      await historico(tx, tenantId, v.id, actor, "cancelada", { motivo, alteracoes: { status: { de: v.status, para: "cancelada" } } });
    });
    return this.get(tenantId, actor, v.id);
  }

  /**
   * Apaga a viagem com as despesas e o histórico dela. As despesas também
   * saem de Manutenção e gastos (são o mesmo registro). O retrato da viagem
   * fica no log de auditoria; os arquivos de comprovante não são apagados.
   */
  static async remove(tenantId, actor, id, { motivo }) {
    assertPermission(actor.permissions, PERMISSIONS.VIAGENS_DELETE, "Sem permissão para excluir viagens.");
    const v = await loadViagem(prisma, tenantId, id);
    const tid = Number(tenantId);
    const resumo = await prisma.gastos.aggregate({
      where: { tenant_id: tid, viagem_id: v.id },
      _sum: { valor: true },
      _count: { _all: true },
    });
    await prisma.$transaction(async (tx) => {
      await tx.gastos.deleteMany({ where: { tenant_id: tid, viagem_id: v.id } });
      await tx.viagem_historico.deleteMany({ where: { tenant_id: tid, viagem_id: v.id } });
      const r = await tx.viagens.deleteMany({ where: { id: v.id, tenant_id: tid } });
      if (r.count === 0) throw httpError("Viagem não encontrada", 404, "VIAGEM_NAO_ENCONTRADA");
    });
    const despesas = resumo._count._all;
    const total = Math.round(Number(resumo._sum.valor || 0) * 100) / 100;
    await AuditService.record({
      tenantId: tid,
      userId: actorId(actor),
      userEmail: actor?.email,
      action: "DELETE",
      method: "DELETE",
      path: `/viagens/${v.id}`,
      entity: "viagem",
      entityId: v.id,
      summary: {
        numero: v.numero,
        placa: v.caminhoes?.placa ?? null,
        motorista: v.motoristas?.nome ?? v.motorista_nome ?? null,
        origem: v.origem,
        destino: v.destino,
        status: v.status,
        saida_em: v.saida_em,
        cliente_nome: v.cliente_nome ?? null,
        carga_descricao: v.carga_descricao ?? null,
        valor_frete: v.valor_frete != null ? Number(v.valor_frete) : null,
        despesas_excluidas: despesas,
        total_despesas_excluidas: total,
        motivo,
      },
    });
    logger.info("Viagem excluída", { tenantId: tid, viagemId: v.id, numero: v.numero, despesas, by: actorId(actor) });
    return { deleted: true, numero: v.numero, despesas_excluidas: despesas };
  }

  /** Clientes e cargas já usados, para sugerir no formulário (mais recentes primeiro). */
  /**
   * Fretes a receber: viagens com frete, não canceladas e ainda não recebidas,
   * agrupadas por cliente. Exige viagens.financeiro.
   */
  static async aReceber(tenantId, actor, q = {}) {
    assertPermission(actor.permissions, PERMISSIONS.VIAGENS_FINANCEIRO, "Sem permissão para ver valores de frete.");
    const hoje = dataLocalBrasil(new Date());
    const tid = Number(tenantId);
    const base = {
      tenant_id: tid,
      status: { not: "cancelada" },
      valor_frete: { gt: 0 },
    };
    // Trechos de volta com frete: cada um é uma cobrança própria.
    const baseTrecho = { tenant_id: tid, valor_frete: { gt: 0 }, viagens: { status: { not: "cancelada" } } };
    const where = { ...base, frete_recebido_em: null };
    const whereTrecho = { ...baseTrecho, frete_recebido_em: null };
    if (q.cliente) {
      const filtro = q.cliente === "__sem_cliente__" ? null : { equals: q.cliente, mode: "insensitive" };
      where.cliente_nome = filtro;
      whereTrecho.cliente_nome = filtro;
    }
    const inicio30 = new Date(`${hoje}T00:00:00Z`);
    inicio30.setUTCDate(inicio30.getUTCDate() - 30);

    const [viagensAbertas, trechosAbertos, recebidos, recebidosTrechos] = await Promise.all([
      prisma.viagens.findMany({
        where,
        include: { caminhoes: { select: { id: true, placa: true } } },
        orderBy: [{ frete_vencimento: { sort: "asc", nulls: "last" } }, { saida_em: "asc" }],
        take: 1000,
      }),
      prisma.viagem_trechos.findMany({
        where: whereTrecho,
        include: {
          viagens: {
            select: {
              id: true, numero: true, status: true, saida_em: true, chegada_em: true,
              caminhoes: { select: { id: true, placa: true } },
            },
          },
        },
        take: 1000,
      }),
      prisma.viagens.aggregate({
        where: { ...base, frete_recebido_em: { gte: inicio30 } },
        _sum: { valor_frete: true },
        _count: true,
      }),
      prisma.viagem_trechos.aggregate({
        where: { ...baseTrecho, frete_recebido_em: { gte: inicio30 } },
        _sum: { valor_frete: true },
        _count: true,
      }),
    ]);

    const rows = [
      ...viagensAbertas.map((v) => ({ ...v, _chave: `v${v.id}`, _trecho: null })),
      ...trechosAbertos.map((t) => ({
        id: t.viagens.id,
        numero: t.viagens.numero,
        status: t.viagens.status,
        saida_em: t.viagens.saida_em,
        chegada_em: t.viagens.chegada_em,
        caminhoes: t.viagens.caminhoes,
        cliente_nome: t.cliente_nome,
        origem: t.origem,
        destino: t.destino,
        valor_frete: t.valor_frete,
        frete_vencimento: t.frete_vencimento,
        frete_recebido_em: t.frete_recebido_em,
        _chave: `t${t.id}`,
        _trecho: { id: t.id, ordem: t.ordem },
      })),
    ].sort((a, b) => {
      const va = diaIso(a.frete_vencimento);
      const vb = diaIso(b.frete_vencimento);
      if (va !== vb) return !va ? 1 : !vb ? -1 : va < vb ? -1 : 1;
      return new Date(a.saida_em) - new Date(b.saida_em);
    });

    const totais = { a_receber: 0, vencido: 0, a_vencer: 0, sem_vencimento: 0, qtd: 0, qtd_vencidas: 0 };
    const porCliente = new Map();
    const viagens = [];
    for (const v of rows) {
      const sit = situacaoFrete(v, hoje);
      if (!sit || sit === "recebido") continue;
      const valor = Number(v.valor_frete);
      totais.a_receber += valor;
      totais[sit] += valor;
      totais.qtd += 1;
      if (sit === "vencido") totais.qtd_vencidas += 1;

      const nome = v.cliente_nome?.trim() || null;
      const chave = nome ? nome.toLocaleLowerCase("pt-BR") : "__sem_cliente__";
      const c = porCliente.get(chave) || {
        cliente: nome,
        chave: nome ?? "__sem_cliente__",
        total: 0,
        vencido: 0,
        qtd: 0,
        qtd_vencidas: 0,
        maior_atraso_dias: null,
        proximo_vencimento: null,
      };
      c.total += valor;
      c.qtd += 1;
      if (sit === "vencido") {
        c.vencido += valor;
        c.qtd_vencidas += 1;
        const atraso = diasAtraso(v.frete_vencimento, hoje);
        c.maior_atraso_dias = Math.max(c.maior_atraso_dias ?? 0, atraso);
      } else if (sit === "a_vencer") {
        const venc = diaIso(v.frete_vencimento);
        if (!c.proximo_vencimento || venc < c.proximo_vencimento) c.proximo_vencimento = venc;
      }
      porCliente.set(chave, c);

      if (!(q.situacao && q.situacao !== sit)) {
        viagens.push({
          id: v.id,
          chave: v._chave,
          trecho_id: v._trecho?.id ?? null,
          trecho_ordem: v._trecho?.ordem ?? null,
          numero: v.numero,
          status: v.status,
          cliente_nome: nome,
          origem: v.origem,
          destino: v.destino,
          placa: v.caminhoes?.placa ?? null,
          saida_em: v.saida_em,
          chegada_em: v.chegada_em,
          valor_frete: valor,
          frete_vencimento: diaIso(v.frete_vencimento),
          situacao: sit,
          dias_atraso: sit === "vencido" ? diasAtraso(v.frete_vencimento, hoje) : null,
        });
      }
    }

    const round = (n) => Math.round(n * 100) / 100;
    for (const k of ["a_receber", "vencido", "a_vencer", "sem_vencimento"]) totais[k] = round(totais[k]);
    const clientes = [...porCliente.values()]
      .map((c) => ({ ...c, total: round(c.total), vencido: round(c.vencido) }))
      .sort((a, b) => b.vencido - a.vencido || b.total - a.total);

    return {
      hoje,
      totais,
      recebido_30d: {
        valor: round(Number(recebidos._sum.valor_frete ?? 0) + Number(recebidosTrechos._sum.valor_frete ?? 0)),
        qtd: recebidos._count + recebidosTrechos._count,
      },
      clientes,
      viagens,
    };
  }

  /** Marca o frete da viagem (ou de um trecho de volta) como recebido. */
  static async registrarRecebimento(tenantId, actor, id, { recebido_em }, trechoId = null) {
    assertPermission(actor.permissions, PERMISSIONS.VIAGENS_FINANCEIRO, "Sem permissão para registrar recebimento de frete.");
    const v = await loadViagem(prisma, tenantId, id);
    if (v.status === "cancelada") throw httpError("Viagem cancelada não tem frete a receber.", 409, "VIAGEM_STATUS");
    const alvo = trechoId ? trechoDaViagem(v, trechoId) : v;
    if (!(Number(alvo.valor_frete) > 0)) {
      throw httpError("Informe o valor do frete antes de registrar o recebimento.", 400, "FRETE_SEM_VALOR");
    }
    assertNotFuture(recebido_em, "A data de recebimento");
    const dia = diaIso(recebido_em);
    await prisma.$transaction(async (tx) => {
      const data = { frete_recebido_em: new Date(`${dia}T00:00:00Z`) };
      if (trechoId) {
        await tx.viagem_trechos.updateMany({ where: { id: alvo.id, viagem_id: v.id, tenant_id: Number(tenantId) }, data });
      } else {
        await tx.viagens.updateMany({ where: { id: v.id, tenant_id: Number(tenantId) }, data });
      }
      await historico(tx, tenantId, v.id, actor, "frete_recebido", {
        alteracoes: {
          ...(trechoId ? { trecho: rotuloTrecho(alvo) } : {}),
          frete_recebido_em: { de: diaIso(alvo.frete_recebido_em), para: dia },
        },
      });
    });
    return this.get(tenantId, actor, v.id);
  }

  /** Desfaz um recebimento lançado por engano. */
  static async desfazerRecebimento(tenantId, actor, id, { motivo }, trechoId = null) {
    assertPermission(actor.permissions, PERMISSIONS.VIAGENS_FINANCEIRO, "Sem permissão para alterar recebimento de frete.");
    const v = await loadViagem(prisma, tenantId, id);
    const alvo = trechoId ? trechoDaViagem(v, trechoId) : v;
    if (!alvo.frete_recebido_em) throw httpError("O frete desta viagem não está marcado como recebido.", 409, "FRETE_NAO_RECEBIDO");
    await prisma.$transaction(async (tx) => {
      const data = { frete_recebido_em: null };
      if (trechoId) {
        await tx.viagem_trechos.updateMany({ where: { id: alvo.id, viagem_id: v.id, tenant_id: Number(tenantId) }, data });
      } else {
        await tx.viagens.updateMany({ where: { id: v.id, tenant_id: Number(tenantId) }, data });
      }
      await historico(tx, tenantId, v.id, actor, "recebimento_desfeito", {
        alteracoes: {
          ...(trechoId ? { trecho: rotuloTrecho(alvo) } : {}),
          frete_recebido_em: { de: diaIso(alvo.frete_recebido_em), para: null },
        },
        motivo,
      });
    });
    return this.get(tenantId, actor, v.id);
  }

  static async sugestoes(tenantId) {
    const tid = Number(tenantId);
    const [clientes, cargas] = await Promise.all([
      prisma.fiscal_clientes.findMany({
        where: { tenant_id: tid, ativo: true },
        orderBy: { atualizado_em: "desc" },
        take: 300,
        select: { id: true, razao_social: true, nome_fantasia: true, prazo_pagamento_dias: true },
      }),
      prisma.viagens.groupBy({
        by: ["carga_descricao"],
        where: { tenant_id: tid, carga_descricao: { not: null } },
        _max: { saida_em: true },
        orderBy: { _max: { saida_em: "desc" } },
        take: 50,
      }),
    ]);
    return {
      clientes: clientes.map((c) => c.nome_fantasia?.trim() || c.razao_social),
      /** Cadastro de clientes: id, nome e prazo de pagamento (sugere o vencimento). */
      clientes_cadastro: clientes.map((c) => ({
        id: c.id,
        nome: c.nome_fantasia?.trim() || c.razao_social,
        prazo_pagamento_dias: c.prazo_pagamento_dias ?? null,
      })),
      cargas: cargas.map((r) => r.carga_descricao).filter(Boolean),
    };
  }

  static async historico(tenantId, actor, id) {
    const vis = viagemVisibility(actor.permissions);
    await loadViagem(prisma, tenantId, id);
    const rows = await prisma.viagem_historico.findMany({
      where: { tenant_id: Number(tenantId), viagem_id: Number(id) },
      orderBy: [{ criado_em: "desc" }, { id: "desc" }],
      take: 500,
    });
    return rows.map((r) => presentHistorico(r, vis));
  }

  // ——— Despesas ———

  static async listDespesas(tenantId, actor, viagemId, { skipLoad = false } = {}) {
    const vis = viagemVisibility(actor.permissions);
    if (!skipLoad) await loadViagem(prisma, tenantId, viagemId);
    const rows = await prisma.gastos.findMany({
      where: { tenant_id: Number(tenantId), viagem_id: Number(viagemId) },
      include: despesaInclude,
      orderBy: [{ registrado_em: "desc" }, { id: "desc" }],
    });
    return rows.map((g) => presentDespesa(g, vis));
  }

  static async createDespesa(tenantId, actor, viagemId, body, file) {
    const v = await loadViagem(prisma, tenantId, viagemId);
    if (!["em_andamento", "finalizada"].includes(v.status)) {
      throw httpError("Despesas só podem ser lançadas em viagem em andamento ou finalizada.", 409, "VIAGEM_STATUS");
    }
    assertDespesaNoPeriodo(v, body.registrado_em);
    const tipo = await assertTipoGasto(body.tipo_gasto_id);
    const caminhao = await prisma.caminhoes.findFirst({
      where: { id: v.caminhao_id, tenant_id: Number(tenantId) },
      select: { empresa: true },
    });
    const comprovante = await storeComprovante(tenantId, v.id, file);
    const created = await prisma.$transaction(async (tx) => {
      const g = await tx.gastos.create({
        data: {
          tenant_id: Number(tenantId),
          viagem_id: v.id,
          caminhao_id: v.caminhao_id,
          motorista_id: v.motorista_id,
          tipo_gasto_id: tipo.id,
          descricao: body.descricao,
          valor: body.valor,
          data_gasto: new Date(`${dataLocalBrasil(body.registrado_em)}T00:00:00.000Z`),
          registrado_em: body.registrado_em,
          quantidade_combustivel: body.quantidade_combustivel ?? null,
          km_registro: body.km_registro ?? null,
          empresa: caminhao?.empresa ?? null,
          criado_por: actorId(actor),
          ...(comprovante || {}),
        },
        include: despesaInclude,
      });
      await historico(tx, tenantId, v.id, actor, "despesa_registrada", {
        despesaId: g.id,
        alteracoes: despesaSnapshot(g, tipo.nome_tipo),
      });
      if (body.km_registro != null) await syncKmFromRegistro(v.caminhao_id, body.km_registro, { tx, tenantId });
      return g;
    });
    return presentDespesa(created, viagemVisibility(actor.permissions));
  }

  static async updateDespesa(tenantId, actor, viagemId, despesaId, body, file) {
    const v = await loadViagem(prisma, tenantId, viagemId);
    if (v.status === "cancelada") throw httpError("Viagem cancelada não pode ser alterada.", 409, "VIAGEM_STATUS");
    const g = await loadDespesa(tenantId, v.id, despesaId);
    const { motivo, ...changes } = body;
    if (changes.registrado_em) assertDespesaNoPeriodo(v, changes.registrado_em);
    let categoria = g.tipos_gastos?.nome_tipo ?? null;
    if (changes.tipo_gasto_id && changes.tipo_gasto_id !== g.tipo_gasto_id) {
      categoria = (await assertTipoGasto(changes.tipo_gasto_id)).nome_tipo;
    }
    const patch = {};
    for (const f of DESPESA_FIELDS) if (changes[f] !== undefined) patch[f] = changes[f];
    if (patch.registrado_em) patch.data_gasto = new Date(`${dataLocalBrasil(patch.registrado_em)}T00:00:00.000Z`);
    const alteracoes = diffFields(g, patch, DESPESA_FIELDS);
    if (alteracoes.tipo_gasto_id) alteracoes.categoria = { de: g.tipos_gastos?.nome_tipo ?? null, para: categoria };
    const comprovante = await storeComprovante(tenantId, v.id, file);
    if (comprovante) {
      Object.assign(patch, comprovante);
      alteracoes.comprovante = { de: g.comprovante_nome ?? null, para: comprovante.comprovante_nome };
    }
    if (!Object.keys(alteracoes).length) return presentDespesa(g, viagemVisibility(actor.permissions));
    const updated = await prisma.$transaction(async (tx) => {
      await tx.gastos.updateMany({ where: { id: g.id, tenant_id: Number(tenantId), viagem_id: v.id }, data: patch });
      await historico(tx, tenantId, v.id, actor, "despesa_editada", { despesaId: g.id, alteracoes, motivo });
      if (patch.km_registro != null) await syncKmFromRegistro(v.caminhao_id, patch.km_registro, { tx, tenantId });
      return tx.gastos.findFirst({ where: { id: g.id }, include: despesaInclude });
    });
    return presentDespesa(updated, viagemVisibility(actor.permissions));
  }

  /**
   * Exclusão com auditoria: exige motivo e guarda o retrato completo da
   * despesa (e o caminho do comprovante, que não é apagado) no histórico.
   */
  static async deleteDespesa(tenantId, actor, viagemId, despesaId, { motivo }) {
    const v = await loadViagem(prisma, tenantId, viagemId);
    const g = await loadDespesa(tenantId, v.id, despesaId);
    await prisma.$transaction(async (tx) => {
      await historico(tx, tenantId, v.id, actor, "despesa_excluida", {
        despesaId: g.id,
        alteracoes: despesaSnapshot(g),
        motivo,
      });
      await tx.gastos.deleteMany({ where: { id: g.id, tenant_id: Number(tenantId), viagem_id: v.id } });
    });
    logger.info("Despesa de viagem excluída", { tenantId, viagemId: v.id, despesaId: g.id, by: actorId(actor) });
    return { deleted: true };
  }

  static async comprovante(tenantId, viagemId, despesaId) {
    const v = await loadViagem(prisma, tenantId, viagemId);
    const g = await loadDespesa(tenantId, v.id, despesaId);
    if (!g.comprovante_path) throw httpError("Esta despesa não tem comprovante.", 404, "SEM_COMPROVANTE");
    const toAbs = (rel) => resolverPathNaRaiz(VIAGENS_ROOT, rel, "Comprovante não encontrado");
    if (!(await ObjectStorage.exists(g.comprovante_path, toAbs))) {
      throw httpError("Arquivo do comprovante não encontrado.", 404, "SEM_COMPROVANTE");
    }
    const stream = g.comprovante_path.startsWith("s3://")
      ? await ObjectStorage.openReadable(g.comprovante_path)
      : await ObjectStorage.openReadable(toAbs(g.comprovante_path));
    return { stream, nome: g.comprovante_nome || "comprovante", mime: g.comprovante_mime || "application/octet-stream" };
  }

  // ——— Painel e relatório ———

  static async resumo(tenantId, actor, q) {
    const vis = viagemVisibility(actor.permissions);
    const tid = Number(tenantId);
    const ate = q.ate ?? new Date();
    const de = q.de ?? new Date(ate.getTime() - 30 * 86_400_000);
    const scope = {
      tenant_id: tid,
      ...(q.caminhao_id ? { caminhao_id: q.caminhao_id } : {}),
      ...(q.motorista_id ? { motorista_id: q.motorista_id } : {}),
    };
    const [andamento, finalizadas, planejadas, canceladas, recentes] = await Promise.all([
      prisma.viagens.findMany({
        where: { ...scope, status: "em_andamento" },
        include: viagemInclude,
        orderBy: { saida_em: "asc" },
        take: 200,
      }),
      prisma.viagens.findMany({
        where: { ...scope, status: "finalizada", chegada_em: { gte: de, lte: ate } },
        select: {
          id: true,
          caminhao_id: true,
          status: true,
          km_inicial: true,
          km_final: true,
          ocorrencias: true,
          saida_em: true,
          chegada_em: true,
          valor_frete: true,
          comissao_pct: true,
        },
        take: 10_000,
      }),
      prisma.viagens.count({ where: { ...scope, status: "planejada" } }),
      prisma.viagens.count({ where: { ...scope, status: "cancelada", cancelado_em: { gte: de, lte: ate } } }),
      prisma.viagem_historico.findMany({
        where: {
          tenant_id: tid,
          ...(q.caminhao_id || q.motorista_id ? { viagens: scope } : {}),
        },
        orderBy: [{ criado_em: "desc" }, { id: "desc" }],
        take: 15,
        include: { viagens: { select: { numero: true, caminhoes: { select: { placa: true } } } } },
      }),
    ]);
    const kmPercorrido = finalizadas.reduce((s, v) => s + Math.max(0, (v.km_final ?? v.km_inicial) - v.km_inicial), 0);
    const comOcorrencias = finalizadas.filter((v) => v.ocorrencias && v.ocorrencias.trim()).length;
    const andamentoTotals = await despesaTotals(prisma, andamento.map((v) => v.id));
    const andamentoResultados = vis.financeiro ? await calcularResultados(prisma, andamento) : null;

    const out = {
      periodo: { de, ate },
      em_andamento: andamento.length,
      planejadas,
      finalizadas: finalizadas.length,
      canceladas,
      com_ocorrencias: comOcorrencias,
      km_percorrido: kmPercorrido,
      caminhoes_em_viagem: andamento.map((v) => presentViagem(v, andamentoTotals, vis, andamentoResultados)),
      ultimas_operacoes: recentes
        .map((r) => ({
          ...presentHistorico(r, vis),
          viagem_numero: r.viagens?.numero ?? null,
          placa: r.viagens?.caminhoes?.placa ?? null,
        })),
      financeiro_visivel: vis.financeiro,
      total_despesas: null,
      custo_por_km: null,
      receita_frete: null,
      lucro: null,
      margem_pct: null,
      viagens_com_frete: null,
    };
    if (vis.financeiro) {
      // Despesas lançadas no período (todas as viagens) e custo/km das finalizadas.
      const [noPeriodo, dasFinalizadas] = await Promise.all([
        prisma.gastos.aggregate({
          where: { tenant_id: tid, viagem_id: { not: null }, registrado_em: { gte: de, lte: ate }, viagens: scope },
          _sum: { valor: true },
        }),
        finalizadas.length
          ? prisma.gastos.aggregate({ where: { viagem_id: { in: finalizadas.map((v) => v.id) } }, _sum: { valor: true } })
          : Promise.resolve({ _sum: { valor: 0 } }),
      ]);
      out.total_despesas = Math.round(Number(noPeriodo._sum.valor || 0) * 100) / 100;
      const custoFinalizadas = Number(dasFinalizadas._sum.valor || 0);
      out.custo_por_km = kmPercorrido > 0 ? Math.round((custoFinalizadas / kmPercorrido) * 1000) / 1000 : null;
      // Lucro do período: viagens finalizadas com frete (fretes − comissão − despesas − diesel pelos km).
      const resultados = await calcularResultados(prisma, finalizadas);
      const comFrete = finalizadas.map((v) => resultados.get(v.id)).filter((r) => r?.lucro != null);
      out.viagens_com_frete = comFrete.length;
      if (comFrete.length) {
        const receita = comFrete.reduce((acc, r) => acc + r.receita, 0);
        const lucro = comFrete.reduce((acc, r) => acc + r.lucro, 0);
        out.receita_frete = Math.round(receita * 100) / 100;
        out.lucro = Math.round(lucro * 100) / 100;
        out.margem_pct = receita > 0 ? Math.round((lucro / receita) * 1000) / 10 : null;
        out.viagens_com_prejuizo = comFrete.filter((r) => r.lucro < 0).length;
      }
    }
    return out;
  }

  /** Viagens finalizadas no período agrupadas por caminhão, por motorista e (financeiro) por categoria. */
  static async relatorio(tenantId, actor, q) {
    const vis = viagemVisibility(actor.permissions);
    const tid = Number(tenantId);
    const ate = q.ate ?? new Date();
    const de = q.de ?? new Date(ate.getTime() - 30 * 86_400_000);
    const where = {
      tenant_id: tid,
      status: "finalizada",
      chegada_em: { gte: de, lte: ate },
      ...(q.caminhao_id ? { caminhao_id: q.caminhao_id } : {}),
      ...(q.motorista_id ? { motorista_id: q.motorista_id } : {}),
    };
    const viagens = await prisma.viagens.findMany({
      where,
      select: {
        id: true,
        numero: true,
        status: true,
        caminhao_id: true,
        motorista_id: true,
        motorista_nome: true,
        origem: true,
        destino: true,
        comissao_pct: true,
        km_inicial: true,
        km_final: true,
        saida_em: true,
        chegada_em: true,
        ocorrencias: true,
        cliente_nome: true,
        valor_frete: true,
        caminhoes: { select: { placa: true } },
        motoristas: { select: { nome: true } },
      },
      take: 20_000,
    });
    const totals = vis.financeiro ? await despesaTotals(prisma, viagens.map((v) => v.id)) : new Map();
    const resultados = vis.financeiro ? await calcularResultados(prisma, viagens) : new Map();
    const group = (keyFn, labelFn) => {
      const m = new Map();
      for (const v of viagens) {
        const k = keyFn(v);
        const row = m.get(k) || {
          id: k,
          nome: labelFn(v),
          viagens: 0,
          km: 0,
          horas: 0,
          ocorrencias: 0,
          total_despesas: 0,
          frete: 0,
          despesas_com_frete: 0,
          viagens_com_frete: 0,
          viagens_com_prejuizo: 0,
        };
        row.viagens += 1;
        row.km += Math.max(0, (v.km_final ?? v.km_inicial) - v.km_inicial);
        row.horas += Math.max(0, (new Date(v.chegada_em) - new Date(v.saida_em)) / 3_600_000);
        if (v.ocorrencias && v.ocorrencias.trim()) row.ocorrencias += 1;
        const desp = totals.get(v.id)?.total || 0;
        row.total_despesas += desp;
        const res = resultados.get(v.id);
        if (res?.lucro != null) {
          // Custo da viagem no lucro: comissão + despesas sem diesel + diesel pelos km.
          row.frete += res.receita;
          row.despesas_com_frete += res.custo_total;
          row.viagens_com_frete += 1;
          if (res.lucro < 0) row.viagens_com_prejuizo += 1;
        }
        m.set(k, row);
      }
      return [...m.values()]
        .map(({ frete, despesas_com_frete: despFrete, viagens_com_frete: comFrete, viagens_com_prejuizo: comPrejuizo, ...r }) => {
          const temFrete = vis.financeiro && comFrete > 0;
          const lucro = temFrete ? Math.round((frete - despFrete) * 100) / 100 : null;
          return {
            ...r,
            horas: Math.round(r.horas * 10) / 10,
            total_despesas: vis.financeiro ? Math.round(r.total_despesas * 100) / 100 : null,
            custo_por_km: vis.financeiro && r.km > 0 ? Math.round((r.total_despesas / r.km) * 1000) / 1000 : null,
            viagens_com_frete: vis.financeiro ? comFrete : null,
            frete: temFrete ? Math.round(frete * 100) / 100 : null,
            viagens_com_prejuizo: vis.financeiro ? comPrejuizo : null,
            lucro,
            margem_pct: temFrete && frete > 0 ? Math.round((lucro / frete) * 1000) / 10 : null,
          };
        })
        .sort((a, b) => b.km - a.km);
    };
    const out = {
      periodo: { de, ate },
      financeiro_visivel: vis.financeiro,
      por_caminhao: group((v) => v.caminhao_id, (v) => v.caminhoes?.placa ?? `#${v.caminhao_id}`),
      por_motorista: group((v) => v.motorista_id ?? `nome:${v.motorista_nome}`, (v) => v.motoristas?.nome ?? v.motorista_nome ?? "—"),
      por_cliente: group(
        (v) => (v.cliente_nome ? v.cliente_nome.trim().toLowerCase() : "sem-cliente"),
        (v) => v.cliente_nome?.trim() || "Sem cliente informado",
      ),
      por_categoria: null,
      viagens: null,
    };
    if (vis.financeiro) {
      // Cada viagem com o resultado, da que mais deu prejuízo para a que mais deu lucro.
      out.viagens = viagens
        .map((v) => {
          const res = resultados.get(v.id);
          return {
            id: v.id,
            numero: v.numero,
            placa: v.caminhoes?.placa ?? null,
            caminhao_id: v.caminhao_id,
            motorista: v.motoristas?.nome ?? v.motorista_nome ?? null,
            origem: v.origem,
            destino: v.destino,
            cliente_nome: v.cliente_nome ?? null,
            chegada_em: v.chegada_em,
            km: Math.max(0, (v.km_final ?? v.km_inicial) - v.km_inicial),
            receita: res?.receita ?? null,
            comissao: res?.comissao ?? 0,
            diesel: res?.diesel ?? 0,
            diesel_metodo: res?.diesel_metodo ?? null,
            despesas_sem_diesel: res?.despesas_sem_diesel ?? 0,
            lucro: res?.lucro ?? null,
            margem_pct: res?.margem_pct ?? null,
          };
        })
        .sort((a, b) => (a.lucro ?? Infinity) - (b.lucro ?? Infinity));

      // Resultado do caminhão no período, com o dinheiro que de fato saiu:
      //   lucro das viagens
      //   − custos fora das viagens (manutenção, pneus, seguro…; sem o diesel)
      //   − ajuste do diesel (diesel abastecido no período − diesel atribuído às viagens pelos km),
      //     que cobre os km rodados sem viagem e a diferença entre a média e o real.
      const caminhoes = out.por_caminhao.map((r) => r.id);
      if (caminhoes.length) {
        const combustivelId = await resolveCombustivelTipoId();
        const periodo = {
          gte: new Date(`${dataLocalBrasil(de)}T00:00:00Z`),
          lte: new Date(`${dataLocalBrasil(ate)}T00:00:00Z`),
        };
        const [fixos, diesel] = await Promise.all([
          prisma.gastos.groupBy({
            by: ["caminhao_id"],
            where: {
              tenant_id: tid,
              caminhao_id: { in: caminhoes },
              viagem_id: null,
              data_gasto: periodo,
              ...(combustivelId != null ? { NOT: { tipo_gasto_id: combustivelId } } : {}),
            },
            _sum: { valor: true },
          }),
          combustivelId != null
            ? prisma.gastos.groupBy({
                by: ["caminhao_id"],
                where: { tenant_id: tid, caminhao_id: { in: caminhoes }, tipo_gasto_id: combustivelId, data_gasto: periodo },
                _sum: { valor: true, quantidade_combustivel: true },
              })
            : Promise.resolve([]),
        ]);
        const fixosPor = new Map(fixos.map((f) => [f.caminhao_id, Number(f._sum.valor || 0)]));
        const dieselPor = new Map(diesel.map((f) => [f.caminhao_id, Number(f._sum.valor || 0)]));
        const alocadoPor = new Map();
        for (const v of viagens) {
          const res = resultados.get(v.id);
          if (res?.lucro == null) continue;
          alocadoPor.set(v.caminhao_id, (alocadoPor.get(v.caminhao_id) || 0) + res.diesel);
        }
        const r2 = (n) => Math.round(n * 100) / 100;
        for (const row of out.por_caminhao) {
          const custos = r2(fixosPor.get(row.id) || 0);
          const dieselReal = r2(dieselPor.get(row.id) || 0);
          const dieselViagens = r2(alocadoPor.get(row.id) || 0);
          row.custos_fora_viagem = custos;
          row.diesel_periodo = dieselReal;
          row.diesel_viagens = dieselViagens;
          row.diesel_ajuste = r2(dieselReal - dieselViagens);
          row.resultado_periodo = row.lucro != null ? r2(row.lucro - custos - row.diesel_ajuste) : null;
        }
      }
    }
    if (vis.financeiro && viagens.length) {
      const rows = await prisma.gastos.groupBy({
        by: ["tipo_gasto_id"],
        where: { viagem_id: { in: viagens.map((v) => v.id) } },
        _sum: { valor: true },
        _count: { _all: true },
      });
      const tipos = await prisma.tipos_gastos.findMany({
        where: { id: { in: rows.map((r) => r.tipo_gasto_id).filter(Boolean) } },
        select: { id: true, nome_tipo: true },
      });
      const nome = new Map(tipos.map((t) => [t.id, t.nome_tipo]));
      out.por_categoria = rows
        .map((r) => ({
          categoria: nome.get(r.tipo_gasto_id) || "Outros",
          quantidade: r._count._all,
          total: Math.round(Number(r._sum.valor || 0) * 100) / 100,
        }))
        .sort((a, b) => b.total - a.total);
    }
    return out;
  }
}

function presentHistorico(r, vis) {
  const alteracoes = sanitizeHistoricoAlteracoes(r, vis);
  const hideDespesa = String(r.acao).startsWith("despesa_") && !vis.despesas;
  const alt = alteracoes && typeof alteracoes === "object" ? { ...alteracoes } : alteracoes;
  if (alt && typeof alt === "object") delete alt.comprovante_path;
  return {
    id: Number(r.id),
    viagem_id: r.viagem_id,
    acao: r.acao,
    usuario: r.user_id || r.user_nome ? { id: r.user_id, nome: r.user_nome } : null,
    despesa_id: hideDespesa ? null : r.despesa_id,
    alteracoes: hideDespesa ? null : alt,
    motivo: hideDespesa ? null : r.motivo,
    criado_em: r.criado_em,
  };
}

/** Só quem vê valores pode informar ou mudar o frete. */
/** Compara os trechos campo a campo (o resumo não mostra peso nem frete). */
function trechosMudaram(antes = [], depois = []) {
  if (antes.length !== depois.length) return true;
  const n = (x) => (x == null || x === "" ? null : Number(x));
  return depois.some((d, i) => {
    const a = trechoData(0, 0, d, i);
    const b = antes[i];
    return (
      a.origem !== b.origem ||
      a.destino !== b.destino ||
      a.carregado !== b.carregado ||
      (a.cliente_nome ?? null) !== (b.cliente_nome ?? null) ||
      (a.carga_descricao ?? null) !== (b.carga_descricao ?? null) ||
      n(a.carga_peso_kg) !== n(b.carga_peso_kg) ||
      n(a.valor_frete) !== n(b.valor_frete) ||
      (d.frete_vencimento !== undefined && diaIso(d.frete_vencimento) !== diaIso(b.frete_vencimento))
    );
  });
}

function assertFretePermitido(actor, body) {
  const freteTrecho = Array.isArray(body?.trechos) && body.trechos.some((t) => t.valor_frete != null);
  if (body?.valor_frete !== undefined || body?.frete_vencimento !== undefined || body?.comissao_pct !== undefined || freteTrecho) {
    assertPermission(actor.permissions, PERMISSIONS.VIAGENS_FINANCEIRO, "Sem permissão para informar o valor do frete.");
  }
}

async function loadDespesa(tenantId, viagemId, despesaId) {
  const g = await prisma.gastos.findFirst({
    where: { id: Number(despesaId), tenant_id: Number(tenantId), viagem_id: Number(viagemId) },
    include: despesaInclude,
  });
  if (!g) throw httpError("Despesa não encontrada", 404, "DESPESA_NAO_ENCONTRADA");
  return g;
}

async function assertTipoGasto(tipoId) {
  const t = await prisma.tipos_gastos.findUnique({ where: { id: Number(tipoId) }, select: { id: true, nome_tipo: true } });
  if (!t) throw httpError("Categoria de despesa não encontrada", 400, "DESPESA_CATEGORIA");
  return t;
}

function assertDespesaNoPeriodo(v, registradoEm) {
  const t = new Date(registradoEm).getTime();
  assertNotFuture(registradoEm, "A data da despesa");
  if (t < new Date(v.saida_em).getTime() - DESPESA_ANTES_SAIDA_MS) {
    throw httpError("A despesa é de mais de um dia antes da saída da viagem.", 400, "DESPESA_FORA_DO_PERIODO");
  }
}
