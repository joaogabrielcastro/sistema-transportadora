import { randomUUID } from "node:crypto";
import prisma from "../../lib/prisma.js";
import { dataLocalBrasil, diaIso, diasAtraso, httpError } from "../viagens/viagemRules.js";

/**
 * Contas a pagar: são os próprios gastos com pagamento em aberto
 * (status_pagamento pendente ou em_recurso). Pagar marca o gasto como pago
 * e grava o dia (pago_em). Parcelas viram um gasto por mês, ligadas pelo
 * parcela_grupo. Nada de tabela paralela: relatórios e custo por caminhão
 * continuam somando cada conta uma vez só.
 */

const ABERTOS = ["pendente", "em_recurso"];
const round = (n) => Math.round(n * 100) / 100;
const PROXIMOS_DIAS = 7;

const INCLUDE = {
  caminhoes: { select: { id: true, placa: true } },
  tipos_gastos: { select: { id: true, nome_tipo: true } },
};

function dia(iso) {
  return new Date(`${iso}T00:00:00Z`);
}

function somarMeses(iso, meses) {
  const [y, m, d] = iso.split("-").map(Number);
  const alvo = new Date(Date.UTC(y, m - 1 + meses, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  alvo.setUTCDate(Math.min(d, ultimo));
  return alvo.toISOString().slice(0, 10);
}

/** vencido | proximos (até 7 dias) | a_vencer | sem_vencimento | pago */
export function situacaoConta(g, hoje) {
  if (g.status_pagamento === "pago") return "pago";
  const venc = diaIso(g.data_vencimento);
  if (!venc) return "sem_vencimento";
  if (venc < hoje) return "vencido";
  return -diasAtraso(g.data_vencimento, hoje) <= PROXIMOS_DIAS ? "proximos" : "a_vencer";
}

const fornecedorDe = (g) => g.fornecedor?.trim() || null;

function apresentar(g, hoje) {
  const situacao = situacaoConta(g, hoje);
  return {
    id: g.id,
    descricao: g.descricao ?? null,
    fornecedor: fornecedorDe(g),
    categoria: g.tipos_gastos?.nome_tipo ?? null,
    tipo_gasto_id: g.tipo_gasto_id,
    caminhao_id: g.caminhao_id,
    placa: g.caminhoes?.placa ?? null,
    valor: Number(g.valor),
    data_gasto: diaIso(g.data_gasto),
    vencimento: diaIso(g.data_vencimento),
    status_pagamento: g.status_pagamento,
    em_recurso: g.status_pagamento === "em_recurso",
    pago_em: diaIso(g.pago_em),
    parcela: g.parcela_total ? { num: g.parcela_num, total: g.parcela_total, grupo: g.parcela_grupo } : null,
    viagem_id: g.viagem_id ?? null,
    situacao,
    dias_atraso: situacao === "vencido" ? diasAtraso(g.data_vencimento, hoje) : null,
  };
}

async function carregar(tenantId, id) {
  const g = await prisma.gastos.findFirst({
    where: { id: Number(id), tenant_id: Number(tenantId) },
    include: INCLUDE,
  });
  if (!g) throw httpError("Conta não encontrada.", 404, "CONTA_NAO_ENCONTRADA");
  return g;
}

export class ContasPagarService {
  /**
   * @param {{ situacao?: string, fornecedor?: string, q?: string }} q
   */
  static async list(tenantId, q = {}) {
    const tid = Number(tenantId);
    const hoje = dataLocalBrasil(new Date());
    const inicio30 = dia(hoje);
    inicio30.setUTCDate(inicio30.getUTCDate() - 30);

    const [abertas, pagas30, pagasLista] = await Promise.all([
      prisma.gastos.findMany({
        where: { tenant_id: tid, status_pagamento: { in: ABERTOS } },
        include: INCLUDE,
        orderBy: [{ data_vencimento: { sort: "asc", nulls: "last" } }, { id: "asc" }],
        take: 2000,
      }),
      prisma.gastos.aggregate({
        where: { tenant_id: tid, status_pagamento: "pago", pago_em: { gte: inicio30 } },
        _sum: { valor: true },
        _count: true,
      }),
      q.situacao === "pago"
        ? prisma.gastos.findMany({
            where: { tenant_id: tid, status_pagamento: "pago", pago_em: { gte: inicio30 } },
            include: INCLUDE,
            orderBy: [{ pago_em: "desc" }, { id: "desc" }],
            take: 500,
          })
        : Promise.resolve([]),
    ]);

    const totais = { a_pagar: 0, vencido: 0, proximos: 0, a_vencer: 0, sem_vencimento: 0, qtd: 0, qtd_vencidas: 0 };
    const porFornecedor = new Map();
    const contas = [];
    const busca = q.q?.trim().toLocaleLowerCase("pt-BR");

    for (const g of abertas) {
      const c = apresentar(g, hoje);
      totais.a_pagar += c.valor;
      totais[c.situacao] += c.valor;
      totais.qtd += 1;
      if (c.situacao === "vencido") totais.qtd_vencidas += 1;

      const chave = c.fornecedor ? c.fornecedor.toLocaleLowerCase("pt-BR") : "__sem_fornecedor__";
      const f = porFornecedor.get(chave) || {
        fornecedor: c.fornecedor,
        chave: c.fornecedor ?? "__sem_fornecedor__",
        total: 0,
        vencido: 0,
        qtd: 0,
        proximo_vencimento: null,
      };
      f.total += c.valor;
      f.qtd += 1;
      if (c.situacao === "vencido") f.vencido += c.valor;
      if (c.vencimento && c.situacao !== "vencido" && (!f.proximo_vencimento || c.vencimento < f.proximo_vencimento)) {
        f.proximo_vencimento = c.vencimento;
      }
      porFornecedor.set(chave, f);

      if (q.situacao && q.situacao !== c.situacao) continue;
      if (q.fornecedor && q.fornecedor !== f.chave) continue;
      if (busca && ![c.descricao, c.fornecedor, c.categoria, c.placa].some((v) => v?.toLocaleLowerCase("pt-BR").includes(busca))) continue;
      contas.push(c);
    }

    for (const k of ["a_pagar", "vencido", "proximos", "a_vencer", "sem_vencimento"]) totais[k] = round(totais[k]);
    const fornecedores = [...porFornecedor.values()]
      .map((f) => ({ ...f, total: round(f.total), vencido: round(f.vencido) }))
      .sort((a, b) => b.vencido - a.vencido || b.total - a.total);

    let lista = contas;
    if (q.situacao === "pago") {
      lista = pagasLista
        .map((g) => apresentar(g, hoje))
        .filter((c) => !q.fornecedor || (c.fornecedor ?? "__sem_fornecedor__").toLocaleLowerCase("pt-BR") === q.fornecedor.toLocaleLowerCase("pt-BR"))
        .filter((c) => !busca || [c.descricao, c.fornecedor, c.categoria, c.placa].some((v) => v?.toLocaleLowerCase("pt-BR").includes(busca)));
    }

    return {
      hoje,
      totais,
      pago_30d: { valor: round(Number(pagas30._sum.valor ?? 0)), qtd: pagas30._count },
      fornecedores,
      contas: lista,
    };
  }

  /** Nomes de fornecedor já usados, para sugerir no formulário. */
  static async fornecedores(tenantId) {
    const rows = await prisma.gastos.findMany({
      where: { tenant_id: Number(tenantId), fornecedor: { not: null } },
      select: { fornecedor: true },
      distinct: ["fornecedor"],
      orderBy: { id: "desc" },
      take: 300,
    });
    const vistos = new Set();
    const out = [];
    for (const r of rows) {
      const nome = r.fornecedor.trim();
      const k = nome.toLocaleLowerCase("pt-BR");
      if (!nome || vistos.has(k)) continue;
      vistos.add(k);
      out.push(nome);
    }
    return out;
  }

  /**
   * Lança uma conta (ou várias parcelas mensais). Cada parcela é um gasto
   * pendente com data do gasto = vencimento, para o custo cair no mês certo.
   */
  static async create(tenantId, body) {
    const tid = Number(tenantId);
    const tipo = await prisma.tipos_gastos.findUnique({ where: { id: body.tipo_gasto_id }, select: { id: true } });
    if (!tipo) throw httpError("Categoria de gasto não encontrada.", 400, "CATEGORIA_INVALIDA");
    if (body.caminhao_id) {
      const cam = await prisma.caminhoes.findFirst({ where: { id: body.caminhao_id, tenant_id: tid }, select: { id: true } });
      if (!cam) throw httpError("Veículo não encontrado.", 400, "CAMINHAO_INVALIDO");
    }
    const total = body.parcelas;
    const grupo = total > 1 ? randomUUID() : null;
    const dados = [];
    for (let i = 0; i < total; i += 1) {
      const venc = somarMeses(body.vencimento, i);
      dados.push({
        tenant_id: tid,
        caminhao_id: body.caminhao_id ?? null,
        tipo_gasto_id: body.tipo_gasto_id,
        valor: body.valor,
        data_gasto: dia(venc),
        data_vencimento: dia(venc),
        descricao: total > 1 ? `${body.descricao} (${i + 1}/${total})` : body.descricao,
        fornecedor: body.fornecedor ?? null,
        status_pagamento: "pendente",
        parcela_grupo: grupo,
        parcela_num: total > 1 ? i + 1 : null,
        parcela_total: total > 1 ? total : null,
        detalhes: body.observacoes ? { observacoes: body.observacoes } : undefined,
      });
    }
    await prisma.gastos.createMany({ data: dados });
    return { criadas: total, valor_total: round(body.valor * total), parcela_grupo: grupo };
  }

  static async pagar(tenantId, id, { pago_em }) {
    const g = await carregar(tenantId, id);
    if (!ABERTOS.includes(g.status_pagamento)) {
      throw httpError("Esta conta não está em aberto.", 409, "CONTA_NAO_ABERTA");
    }
    const hoje = dataLocalBrasil(new Date());
    if (pago_em > hoje) throw httpError("A data do pagamento não pode estar no futuro.", 400, "DATA_FUTURA");
    await prisma.gastos.updateMany({
      where: { id: g.id, tenant_id: Number(tenantId) },
      data: { status_pagamento: "pago", pago_em: dia(pago_em) },
    });
    return apresentar(await carregar(tenantId, id), hoje);
  }

  static async desfazer(tenantId, id) {
    const g = await carregar(tenantId, id);
    if (g.status_pagamento !== "pago" || !g.pago_em) {
      throw httpError("Esta conta não foi paga pelas Contas a pagar.", 409, "CONTA_NAO_PAGA");
    }
    await prisma.gastos.updateMany({
      where: { id: g.id, tenant_id: Number(tenantId) },
      data: { status_pagamento: "pendente", pago_em: null },
    });
    return apresentar(await carregar(tenantId, id), dataLocalBrasil(new Date()));
  }
}
