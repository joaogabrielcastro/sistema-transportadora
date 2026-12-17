import prisma from "../../lib/prisma.js";
import { PERMISSIONS } from "../../utils/permissions.js";
import { serializePrisma } from "../../utils/prismaSerialization.js";
import { dataLocalBrasil, diaIso, diasAtraso, httpError, situacaoFrete } from "../viagens/viagemRules.js";

/**
 * Cadastro de clientes (quem contrata o frete). Mesma tabela do tomador do
 * CT-e (fiscal_clientes), para viagens, fretes a receber e CT-e falarem do
 * mesmo cliente. CNPJ/CPF é opcional aqui; o CT-e continua exigindo.
 */

const nomeExibicao = (c) => c?.nome_fantasia?.trim() || c?.razao_social || "";
const temFinanceiro = (actor) => (actor?.permissions || []).includes(PERMISSIONS.VIAGENS_FINANCEIRO);
const num = (v) => (v == null ? 0 : Number(v));

function apresentar(c, stats, financeiro) {
  const base = {
    id: c.id,
    nome: nomeExibicao(c),
    razao_social: c.razao_social,
    nome_fantasia: c.nome_fantasia ?? null,
    cnpj_cpf: c.cnpj_cpf ?? null,
    telefone: c.telefone ?? null,
    email: c.email ?? null,
    cidade: c.cidade ?? null,
    uf: c.uf ?? null,
    endereco: c.endereco ?? null,
    prazo_pagamento_dias: c.prazo_pagamento_dias ?? null,
    observacoes: c.observacoes ?? null,
    ativo: c.ativo,
    criado_em: c.criado_em,
    viagens: stats?.viagens ?? 0,
    ctes: stats?.ctes ?? 0,
    ultima_viagem: stats?.ultima_viagem ?? null,
  };
  if (financeiro) {
    base.frete_total = stats?.frete_total ?? 0;
    base.em_aberto = stats?.em_aberto ?? 0;
    base.vencido = stats?.vencido ?? 0;
  }
  return base;
}

async function estatisticas(tenantId, ids) {
  const tid = Number(tenantId);
  const filtroIds = ids ? { in: ids } : { not: null };
  const hoje = new Date(`${dataLocalBrasil(new Date())}T00:00:00Z`);
  const abertoWhere = {
    tenant_id: tid,
    cliente_id: filtroIds,
    status: { not: "cancelada" },
    valor_frete: { gt: 0 },
    frete_recebido_em: null,
  };
  const [geral, aberto, vencido, ctes] = await Promise.all([
    prisma.viagens.groupBy({
      by: ["cliente_id"],
      where: { tenant_id: tid, cliente_id: filtroIds, status: { not: "cancelada" } },
      _count: { _all: true },
      _sum: { valor_frete: true },
      _max: { saida_em: true },
    }),
    prisma.viagens.groupBy({ by: ["cliente_id"], where: abertoWhere, _sum: { valor_frete: true } }),
    prisma.viagens.groupBy({
      by: ["cliente_id"],
      where: { ...abertoWhere, frete_vencimento: { lt: hoje } },
      _sum: { valor_frete: true },
    }),
    prisma.fiscal_ctes.groupBy({
      by: ["cliente_id"],
      where: { tenant_id: tid, ...(ids ? { cliente_id: { in: ids } } : {}) },
      _count: { _all: true },
    }),
  ]);
  // Frete dos trechos de volta pagos por este cliente.
  const trechoBase = { tenant_id: tid, cliente_id: filtroIds, valor_frete: { gt: 0 }, viagens: { status: { not: "cancelada" } } };
  const [trGeral, trAberto, trVencido] = await Promise.all([
    prisma.viagem_trechos.groupBy({ by: ["cliente_id"], where: trechoBase, _sum: { valor_frete: true } }),
    prisma.viagem_trechos.groupBy({ by: ["cliente_id"], where: { ...trechoBase, frete_recebido_em: null }, _sum: { valor_frete: true } }),
    prisma.viagem_trechos.groupBy({
      by: ["cliente_id"],
      where: { ...trechoBase, frete_recebido_em: null, frete_vencimento: { lt: hoje } },
      _sum: { valor_frete: true },
    }),
  ]);
  const mapa = new Map();
  const get = (id) => {
    if (!mapa.has(id)) mapa.set(id, { viagens: 0, ctes: 0, frete_total: 0, em_aberto: 0, vencido: 0, ultima_viagem: null });
    return mapa.get(id);
  };
  for (const r of geral) {
    const s = get(r.cliente_id);
    s.viagens = r._count._all;
    s.frete_total = num(r._sum.valor_frete);
    s.ultima_viagem = r._max.saida_em;
  }
  for (const r of aberto) get(r.cliente_id).em_aberto = num(r._sum.valor_frete);
  for (const r of vencido) get(r.cliente_id).vencido = num(r._sum.valor_frete);
  for (const r of ctes) get(r.cliente_id).ctes = r._count._all;
  for (const r of trGeral) get(r.cliente_id).frete_total += num(r._sum.valor_frete);
  for (const r of trAberto) get(r.cliente_id).em_aberto += num(r._sum.valor_frete);
  for (const r of trVencido) get(r.cliente_id).vencido += num(r._sum.valor_frete);
  for (const st of mapa.values()) {
    for (const k of ["frete_total", "em_aberto", "vencido"]) st[k] = Math.round(st[k] * 100) / 100;
  }
  return mapa;
}

async function carregar(tenantId, id) {
  const c = await prisma.fiscal_clientes.findFirst({ where: { id: Number(id), tenant_id: Number(tenantId) } });
  if (!c) throw httpError("Cliente não encontrado", 404, "CLIENTE_NAO_ENCONTRADO");
  return c;
}

async function assertNomeLivre(tenantId, razaoSocial, exceptId) {
  const existe = await prisma.fiscal_clientes.findFirst({
    where: {
      tenant_id: Number(tenantId),
      razao_social: { equals: razaoSocial.trim(), mode: "insensitive" },
      ...(exceptId ? { id: { not: Number(exceptId) } } : {}),
    },
    select: { id: true },
  });
  if (existe) throw httpError("Já existe um cliente com este nome.", 409, "CLIENTE_DUPLICADO");
}

function traduzirUnico(err) {
  if (err?.code === "P2002") return httpError("Já existe um cliente com este CNPJ/CPF.", 409, "CLIENTE_DUPLICADO");
  return err;
}

export class ClienteService {
  static async list(tenantId, actor, { q, status = "ativos" } = {}) {
    const where = { tenant_id: Number(tenantId) };
    if (status === "ativos") where.ativo = true;
    if (status === "inativos") where.ativo = false;
    const termo = q?.trim();
    if (termo) {
      const digitos = termo.replace(/\D/g, "");
      where.OR = [
        { razao_social: { contains: termo, mode: "insensitive" } },
        { nome_fantasia: { contains: termo, mode: "insensitive" } },
        { cidade: { contains: termo, mode: "insensitive" } },
        ...(digitos.length >= 3 ? [{ cnpj_cpf: { contains: digitos } }] : []),
      ];
    }
    const rows = await prisma.fiscal_clientes.findMany({ where, orderBy: { razao_social: "asc" }, take: 500 });
    const stats = await estatisticas(tenantId, rows.map((r) => r.id));
    const financeiro = temFinanceiro(actor);
    return serializePrisma(rows.map((c) => apresentar(c, stats.get(c.id), financeiro)));
  }

  static async get(tenantId, actor, id) {
    const c = await carregar(tenantId, id);
    const financeiro = temFinanceiro(actor);
    const [stats, viagens] = await Promise.all([
      estatisticas(tenantId, [c.id]),
      prisma.viagens.findMany({
        where: { tenant_id: Number(tenantId), cliente_id: c.id },
        orderBy: { saida_em: "desc" },
        take: 15,
        select: {
          id: true, numero: true, status: true, origem: true, destino: true, saida_em: true,
          carga_descricao: true, valor_frete: true, frete_vencimento: true, frete_recebido_em: true,
          caminhoes: { select: { placa: true } },
        },
      }),
    ]);
    const hoje = dataLocalBrasil(new Date());
    const ultimas = viagens.map((v) => ({
      id: v.id,
      numero: v.numero,
      status: v.status,
      origem: v.origem,
      destino: v.destino,
      saida_em: v.saida_em,
      placa: v.caminhoes?.placa ?? null,
      carga_descricao: v.carga_descricao,
      ...(financeiro
        ? {
            valor_frete: v.valor_frete == null ? null : Number(v.valor_frete),
            frete_vencimento: diaIso(v.frete_vencimento),
            frete_situacao: situacaoFrete(v, hoje),
            dias_atraso: v.frete_recebido_em ? null : diasAtraso(v.frete_vencimento, hoje),
          }
        : {}),
    }));
    return serializePrisma({ ...apresentar(c, stats.get(c.id), financeiro), ultimas_viagens: ultimas });
  }

  static async create(tenantId, actor, data) {
    await assertNomeLivre(tenantId, data.razao_social);
    try {
      const c = await prisma.fiscal_clientes.create({ data: { tenant_id: Number(tenantId), ...data } });
      return this.get(tenantId, actor, c.id);
    } catch (err) {
      throw traduzirUnico(err);
    }
  }

  static async update(tenantId, actor, id, data) {
    const atual = await carregar(tenantId, id);
    if (data.cnpj_cpf === null && atual.cnpj_cpf) {
      const ctes = await prisma.fiscal_ctes.count({ where: { tenant_id: Number(tenantId), cliente_id: atual.id } });
      if (ctes) throw httpError("Este cliente já tem CT-e emitido: o CNPJ/CPF não pode ficar em branco.", 409, "CLIENTE_EM_USO");
    }
    if (data.razao_social && data.razao_social.trim().toLowerCase() !== atual.razao_social.trim().toLowerCase()) {
      await assertNomeLivre(tenantId, data.razao_social, atual.id);
    }
    try {
      await prisma.$transaction(async (tx) => {
        await tx.fiscal_clientes.update({ where: { id: atual.id }, data });
        // O nome mostrado nas viagens acompanha o cadastro.
        const novo = { ...atual, ...data };
        if (nomeExibicao(novo) !== nomeExibicao(atual)) {
          await tx.viagens.updateMany({
            where: { tenant_id: Number(tenantId), cliente_id: atual.id },
            data: { cliente_nome: nomeExibicao(novo).slice(0, 160) },
          });
        }
      });
    } catch (err) {
      throw traduzirUnico(err);
    }
    return this.get(tenantId, actor, atual.id);
  }

  static async remove(tenantId, id) {
    const c = await carregar(tenantId, id);
    const [viagens, ctes] = await Promise.all([
      prisma.viagens.count({ where: { tenant_id: Number(tenantId), cliente_id: c.id } }),
      prisma.fiscal_ctes.count({ where: { tenant_id: Number(tenantId), cliente_id: c.id } }),
    ]);
    if (viagens || ctes) {
      const partes = [viagens ? `${viagens} viagem(ns)` : null, ctes ? `${ctes} CT-e` : null].filter(Boolean);
      throw httpError(
        `Este cliente tem ${partes.join(" e ")}. Desative o cadastro em vez de excluir, para manter o histórico.`,
        409,
        "CLIENTE_EM_USO",
      );
    }
    await prisma.fiscal_clientes.delete({ where: { id: c.id } });
    return { deleted: true };
  }

  /**
   * Cliente da viagem: pelo id escolhido ou pelo nome digitado (encontra pelo
   * nome ou nome fantasia; se não existir, cadastra). Devolve undefined quando
   * a alteração não mexe no cliente.
   */
  static async resolverParaViagem(tx, tenantId, { cliente_id, cliente_nome }) {
    if (cliente_id === undefined && cliente_nome === undefined) return undefined;
    if (cliente_id) {
      const c = await tx.fiscal_clientes.findFirst({ where: { id: Number(cliente_id), tenant_id: Number(tenantId) } });
      if (!c) throw httpError("Cliente não encontrado", 404, "CLIENTE_NAO_ENCONTRADO");
      return { cliente_id: c.id, cliente_nome: nomeExibicao(c).slice(0, 160) };
    }
    const nome = cliente_nome?.trim();
    if (!nome) return { cliente_id: null, cliente_nome: null };
    const existentes = await tx.fiscal_clientes.findMany({
      where: {
        tenant_id: Number(tenantId),
        OR: [
          { razao_social: { equals: nome, mode: "insensitive" } },
          { nome_fantasia: { equals: nome, mode: "insensitive" } },
        ],
      },
      orderBy: [{ ativo: "desc" }, { id: "asc" }],
      take: 1,
    });
    const c = existentes[0] ?? (await tx.fiscal_clientes.create({ data: { tenant_id: Number(tenantId), razao_social: nome } }));
    return { cliente_id: c.id, cliente_nome: nomeExibicao(c).slice(0, 160) };
  }
}
