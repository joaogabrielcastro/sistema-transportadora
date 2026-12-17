import prisma from "../lib/prisma.js";
import { logger } from "../utils/logger.js";

/**
 * Regra única de KM do caminhão:
 * - Registros (gasto, manutenção, pneu): só aumentam km_atual, nunca regridem.
 * - Edição manual do caminhão: permite qualquer valor >= 0 (correção).
 * - Exclusão de registro: recalcula km_atual pelo maior KM dos registros restantes.
 */

export function resolveKmUpdate(atual, novoKm, { allowRegression = false } = {}) {
  if (novoKm == null || novoKm === "") {
    return { apply: false, km: null, reason: "empty" };
  }

  const km = Number(novoKm);
  if (!Number.isFinite(km) || km < 0) {
    return { apply: false, km: null, reason: "invalid" };
  }

  const current = Number(atual ?? 0);

  if (!allowRegression && km < current) {
    return { apply: false, km: null, reason: "regression" };
  }

  if (!allowRegression && km === current) {
    return { apply: false, km: null, reason: "unchanged" };
  }

  return { apply: true, km, reason: allowRegression ? "manual" : "registro" };
}

async function persistKm(caminhaoId, km, client, tenantId) {
  const where = { id: Number(caminhaoId) };
  if (tenantId != null) where.tenant_id = Number(tenantId);
  const result = await client.caminhoes.updateMany({
    where,
    data: { km_atual: km },
  });
  return result.count > 0;
}

/**
 * Atualiza km_atual a partir de gasto / manutenção / pneu (sem regressão).
 */
export async function syncKmFromRegistro(caminhaoId, novoKm, { tx = null, tenantId = null } = {}) {
  if (!caminhaoId) return false;

  const client = tx || prisma;
  const where = { id: Number(caminhaoId) };
  if (tenantId != null) where.tenant_id = Number(tenantId);
  const caminhao = await client.caminhoes.findFirst({
    where,
    select: { km_atual: true },
  });

  if (!caminhao) return false;

  const decision = resolveKmUpdate(caminhao.km_atual, novoKm, {
    allowRegression: false,
  });

  if (!decision.apply) {
    if (decision.reason === "regression") {
      logger.debug("KM de registro ignorado (menor que o atual)", {
        caminhaoId,
        novoKm,
        atual: caminhao.km_atual,
      });
    }
    return false;
  }

  await persistKm(caminhaoId, decision.km, client, tenantId);
  return true;
}

/**
 * Atualização explícita na ficha do caminhão (permite correção para baixo).
 */
export async function setKmManual(caminhaoId, novoKm, { tx = null, tenantId = null } = {}) {
  if (!caminhaoId) return false;

  const client = tx || prisma;
  const where = { id: Number(caminhaoId) };
  if (tenantId != null) where.tenant_id = Number(tenantId);
  const caminhao = await client.caminhoes.findFirst({
    where,
    select: { km_atual: true },
  });

  if (!caminhao) return false;

  const decision = resolveKmUpdate(caminhao.km_atual, novoKm, {
    allowRegression: true,
  });

  if (!decision.apply) return false;

  await persistKm(caminhaoId, decision.km, client, tenantId);

  if (decision.km < Number(caminhao.km_atual ?? 0)) {
    logger.info("KM do caminhão corrigido manualmente", {
      caminhaoId,
      de: caminhao.km_atual,
      para: decision.km,
    });
  }

  return true;
}

const toKm = (value) => {
  if (value == null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

/**
 * Recalcula km_atual pelo maior KM entre gastos, manutenções e pneus do veículo.
 * Se não houver registros com KM, mantém o valor atual.
 */
export async function recalculateKmAtual(caminhaoId, { tx = null, tenantId = null } = {}) {
  if (!caminhaoId) return false;

  const client = tx || prisma;
  const id = Number(caminhaoId);
  const truckWhere = { id };
  if (tenantId != null) truckWhere.tenant_id = Number(tenantId);

  const [gastosAgg, checklistAgg, pneusAgg, caminhao] = await Promise.all([
    client.gastos.aggregate({
      where: { caminhao_id: id, km_registro: { not: null } },
      _max: { km_registro: true },
    }),
    client.checklist.aggregate({
      where: { caminhao_id: id, km_manutencao: { not: null } },
      _max: { km_manutencao: true },
    }),
    client.pneus.aggregate({
      where: { caminhao_id: id, km_instalacao: { not: null } },
      _max: { km_instalacao: true },
    }),
    client.caminhoes.findFirst({
      where: truckWhere,
      select: { km_atual: true },
    }),
  ]);

  if (!caminhao) return false;

  const candidatos = [
    toKm(gastosAgg._max.km_registro),
    toKm(checklistAgg._max.km_manutencao),
    toKm(pneusAgg._max.km_instalacao),
  ].filter((km) => km != null);

  if (candidatos.length === 0) {
    return false;
  }

  const novoKm = Math.max(...candidatos);
  const atual = Number(caminhao.km_atual ?? 0);

  if (novoKm === atual) return false;

  await persistKm(id, novoKm, client, tenantId);
  logger.info("KM do caminhão recalculado após alteração de registros", {
    caminhaoId: id,
    de: atual,
    para: novoKm,
  });
  return true;
}

/** Maior distância aceita entre duas leituras seguidas do hodômetro (km). */
export const TELEMETRIA_SALTO_MAX_KM = 1500;
/** Hodômetro acima disso é leitura inválida do barramento (ex.: 0xFFFFFFFF). */
const TELEMETRIA_KM_MAX = 9_999_999;

/**
 * Decide se a leitura do hodômetro do rastreador pode atualizar km_atual.
 * Só vale quando confirmada pela leitura anterior do mesmo caminhão
 * (evita que um valor lixo do barramento CAN suba o km de uma vez).
 */
export function resolveKmTelemetria(atual, odometroKm, anteriorKm) {
  const km = Math.floor(Number(odometroKm));
  if (!Number.isFinite(km) || km <= 0 || km > TELEMETRIA_KM_MAX) {
    return { apply: false, reason: "invalid" };
  }
  if (km <= Number(atual ?? 0)) return { apply: false, reason: "not_ahead" };
  const prev = Number(anteriorKm);
  if (anteriorKm == null || !Number.isFinite(prev) || prev <= 0) {
    return { apply: false, reason: "unconfirmed" };
  }
  const delta = km - prev;
  if (delta < 0 || delta > TELEMETRIA_SALTO_MAX_KM) {
    return { apply: false, reason: "jump" };
  }
  return { apply: true, km };
}

/**
 * Atualiza km_atual pelo hodômetro do rastreador (FMS/CAN), sem regredir.
 * Grava no máximo uma vez por km rodado.
 */
export async function syncKmFromTelemetria({ tenantId, caminhaoId, odometroKm, recordedAt }) {
  if (!caminhaoId || odometroKm == null) return false;
  const tenant = Number(tenantId);
  const id = Number(caminhaoId);
  const caminhao = await prisma.caminhoes.findFirst({
    where: { id, tenant_id: tenant },
    select: { km_atual: true },
  });
  if (!caminhao) return false;
  if (Math.floor(Number(odometroKm)) <= Number(caminhao.km_atual ?? 0)) return false;

  const anterior = await prisma.telemetry_events.findFirst({
    where: {
      tenant_id: tenant,
      caminhao_id: id,
      odometro_km: { not: null },
      registrado_em: { lt: new Date(recordedAt) },
    },
    orderBy: { registrado_em: "desc" },
    select: { odometro_km: true },
  });

  const decision = resolveKmTelemetria(caminhao.km_atual, odometroKm, anterior?.odometro_km);
  if (!decision.apply) return false;

  const result = await prisma.caminhoes.updateMany({
    where: {
      id,
      tenant_id: tenant,
      OR: [{ km_atual: null }, { km_atual: { lt: decision.km } }],
    },
    data: { km_atual: decision.km },
  });
  return result.count > 0;
}
