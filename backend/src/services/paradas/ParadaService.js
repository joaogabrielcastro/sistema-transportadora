import prisma from "../../lib/prisma.js";
import { serializePrisma } from "../../utils/prismaSerialization.js";
import { httpError } from "../viagens/viagemRules.js";

/**
 * Caminhão parado (oficina, sinistro, documentação…). Uma parada fica aberta
 * enquanto `fim` for nulo; cada caminhão tem no máximo uma aberta. Serve para
 * o painel mostrar quantos caminhões estão disponíveis hoje.
 */

export const MOTIVOS_PARADA = {
  oficina: "Oficina / manutenção",
  sinistro: "Sinistro / acidente",
  documentacao: "Documentação",
  sem_motorista: "Sem motorista",
  outro: "Outro",
};

const DIA_MS = 86_400_000;
const nomeAtor = (actor) =>
  actor?.nome ? String(actor.nome).slice(0, 120) : actor?.email ? String(actor.email).slice(0, 120) : null;

function apresentar(p, agora = new Date()) {
  const fimOuAgora = p.fim ? new Date(p.fim) : agora;
  const atrasada = !p.fim && p.previsao_saida != null && new Date(p.previsao_saida) < agora;
  return serializePrisma({
    id: p.id,
    caminhao_id: p.caminhao_id,
    placa: p.caminhoes?.placa ?? null,
    modelo: [p.caminhoes?.marca, p.caminhoes?.modelo].filter(Boolean).join(" ") || null,
    motivo: p.motivo,
    motivo_label: MOTIVOS_PARADA[p.motivo] ?? p.motivo,
    descricao: p.descricao ?? null,
    local: p.local ?? null,
    inicio: p.inicio,
    previsao_saida: p.previsao_saida ?? null,
    fim: p.fim ?? null,
    aberta: !p.fim,
    atrasada,
    dias_parado: Math.max(0, Math.floor((fimOuAgora - new Date(p.inicio)) / DIA_MS)),
    criado_por: p.criado_por ?? null,
    liberado_por: p.liberado_por ?? null,
  });
}

const include = { caminhoes: { select: { placa: true, marca: true, modelo: true } } };

async function caminhaoDoTenant(tenantId, caminhaoId) {
  const c = await prisma.caminhoes.findFirst({ where: { id: caminhaoId, tenant_id: tenantId }, select: { id: true, placa: true } });
  if (!c) throw httpError("Veículo não encontrado.", 404);
  return c;
}

async function paradaDoTenant(tenantId, id) {
  const p = await prisma.caminhao_paradas.findFirst({ where: { id: Number(id), tenant_id: tenantId }, include });
  if (!p) throw httpError("Parada não encontrada.", 404);
  return p;
}

function conferirDatas({ inicio, previsao_saida, fim }) {
  if (previsao_saida && inicio && new Date(previsao_saida) < new Date(inicio)) {
    throw httpError("A previsão de volta não pode ser antes do início da parada.", 400);
  }
  if (fim && inicio && new Date(fim) < new Date(inicio)) {
    throw httpError("A liberação não pode ser antes do início da parada.", 400);
  }
}

export const ParadaService = {
  async list(tenantId, { caminhao_id, abertas } = {}) {
    const where = { tenant_id: tenantId };
    if (caminhao_id) where.caminhao_id = caminhao_id;
    if (abertas) where.fim = null;
    const rows = await prisma.caminhao_paradas.findMany({
      where,
      include,
      orderBy: [{ inicio: "desc" }, { id: "desc" }],
      take: 200,
    });
    const agora = new Date();
    return rows.map((r) => apresentar(r, agora));
  },

  /** Disponibilidade da frota hoje: parados, em viagem e disponíveis (sem carretas). */
  async disponibilidade(tenantId) {
    const [veiculos, abertas, emViagem] = await Promise.all([
      prisma.caminhoes.findMany({ where: { tenant_id: tenantId, tipo_veiculo: { not: "carreta" } }, select: { id: true } }),
      prisma.caminhao_paradas.findMany({ where: { tenant_id: tenantId, fim: null }, include, orderBy: { inicio: "asc" } }),
      prisma.viagens.findMany({
        where: { tenant_id: tenantId, status: "em_andamento" },
        select: { caminhao_id: true },
        distinct: ["caminhao_id"],
      }),
    ]);
    const ids = new Set(veiculos.map((v) => v.id));
    const agora = new Date();
    const paradas = abertas.filter((p) => ids.has(p.caminhao_id)).map((p) => apresentar(p, agora));
    const parados = new Set(paradas.map((p) => p.caminhao_id));
    const viajando = new Set(emViagem.map((v) => v.caminhao_id).filter((id) => ids.has(id) && !parados.has(id)));
    return {
      total: ids.size,
      parados: parados.size,
      em_viagem: viajando.size,
      disponiveis: ids.size - parados.size - viajando.size,
      atrasadas: paradas.filter((p) => p.atrasada).length,
      paradas,
    };
  },

  async create(tenantId, actor, body) {
    const c = await caminhaoDoTenant(tenantId, body.caminhao_id);
    const inicio = body.inicio ? new Date(body.inicio) : new Date();
    conferirDatas({ inicio, previsao_saida: body.previsao_saida });
    const aberta = await prisma.caminhao_paradas.findFirst({ where: { tenant_id: tenantId, caminhao_id: c.id, fim: null }, select: { id: true } });
    if (aberta) throw httpError(`O ${c.placa} já está marcado como parado. Libere ou edite a parada atual.`, 409);
    const p = await prisma.caminhao_paradas.create({
      data: {
        tenant_id: tenantId,
        caminhao_id: c.id,
        motivo: body.motivo,
        descricao: body.descricao || null,
        local: body.local || null,
        inicio,
        previsao_saida: body.previsao_saida ? new Date(body.previsao_saida) : null,
        criado_por: nomeAtor(actor),
      },
      include,
    });
    return apresentar(p);
  },

  async update(tenantId, id, body) {
    const atual = await paradaDoTenant(tenantId, id);
    const data = {};
    for (const k of ["motivo", "descricao", "local"]) if (k in body) data[k] = body[k] || (k === "motivo" ? atual.motivo : null);
    for (const k of ["inicio", "previsao_saida"]) if (k in body) data[k] = body[k] ? new Date(body[k]) : k === "inicio" ? atual.inicio : null;
    if ("fim" in body && atual.fim) data.fim = body.fim ? new Date(body.fim) : atual.fim;
    conferirDatas({
      inicio: data.inicio ?? atual.inicio,
      previsao_saida: "previsao_saida" in data ? data.previsao_saida : atual.previsao_saida,
      fim: data.fim ?? atual.fim,
    });
    const p = await prisma.caminhao_paradas.update({ where: { id: atual.id }, data, include });
    return apresentar(p);
  },

  async liberar(tenantId, actor, id, { fim } = {}) {
    const atual = await paradaDoTenant(tenantId, id);
    if (atual.fim) throw httpError("Esta parada já foi liberada.", 409);
    const quando = fim ? new Date(fim) : new Date();
    conferirDatas({ inicio: atual.inicio, fim: quando });
    const p = await prisma.caminhao_paradas.update({
      where: { id: atual.id },
      data: { fim: quando, liberado_por: nomeAtor(actor) },
      include,
    });
    return apresentar(p);
  },

  async remove(tenantId, id) {
    const atual = await paradaDoTenant(tenantId, id);
    await prisma.caminhao_paradas.delete({ where: { id: atual.id } });
    return { id: atual.id };
  },
};
