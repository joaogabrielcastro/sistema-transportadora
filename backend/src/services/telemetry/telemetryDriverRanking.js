import prisma from "../../lib/prisma.js";

/**
 * Ranking de motoristas: quem dirige melhor (eventos de condução a cada
 * 100 km), quem gasta menos combustível (km/l da telemetria) e quem tem
 * menos ocorrências. O motorista de cada ponto vem do iButton ou do vínculo
 * do caminhão no momento (telemetry_events.motorista_id).
 */

/** Pontos perdidos por evento a cada 100 km. */
export const PESOS = Object.freeze({
  overspeed: 10,
  harsh_braking: 6,
  harsh_acceleration: 4,
  harsh_cornering: 4,
});

/** Abaixo disso a nota não é confiável (poucos km no período). */
export const KM_MINIMO = 50;

/** Saltos maiores entre dois pontos são falha do odômetro, não estrada. */
const SALTO_MAX_KM = 50;
const SALTO_MAX_L = 30;

const arred = (n, casas = 1) => {
  const f = 10 ** casas;
  return Math.round(n * f) / f;
};

/**
 * Nota de 0 a 100: começa em 100 e perde os pesos acima por evento a cada 100 km.
 * @param {Record<string, number>} eventos
 * @param {number} km
 */
export function notaConducao(eventos, km) {
  if (!(km >= KM_MINIMO)) return null;
  const perda = Object.entries(PESOS).reduce(
    (t, [tipo, peso]) => t + ((eventos[tipo] || 0) / km) * 100 * peso,
    0,
  );
  return Math.max(0, Math.round(100 - perda));
}

/** km e litros por motorista, somando os avanços do odômetro e do consumo entre pontos seguidos do mesmo motorista. */
async function kmELitrosPorMotorista(tid, inicio, fim) {
  const rows = await prisma.$queryRaw`
    WITH p AS (
      SELECT motorista_id,
             odometro_km,
             fuel_consumed_l,
             velocidade_kmh,
             LAG(odometro_km) OVER w AS odo_ant,
             LAG(fuel_consumed_l) OVER w AS litros_ant,
             LAG(motorista_id) OVER w AS motorista_ant
        FROM telemetry_events
       WHERE tenant_id = ${tid}
         AND registrado_em >= ${inicio}
         AND registrado_em < ${fim}
      WINDOW w AS (PARTITION BY device_id ORDER BY registrado_em)
    )
    SELECT motorista_id,
           COALESCE(SUM(CASE WHEN motorista_ant = motorista_id
                              AND odometro_km - odo_ant BETWEEN 0 AND ${SALTO_MAX_KM}
                             THEN odometro_km - odo_ant END), 0)::float8 AS km,
           SUM(CASE WHEN motorista_ant = motorista_id
                     AND fuel_consumed_l - litros_ant BETWEEN 0 AND ${SALTO_MAX_L}
                    THEN fuel_consumed_l - litros_ant END)::float8 AS litros,
           MAX(velocidade_kmh)::float8 AS velocidade_max
      FROM p
     WHERE motorista_id IS NOT NULL
     GROUP BY motorista_id`;
  return new Map(rows.map((r) => [Number(r.motorista_id), r]));
}

/**
 * @param {number} tenantId
 * @param {{ from?: string, to?: string }} periodo
 */
export async function rankingMotoristas(tenantId, { from, to } = {}) {
  const tid = Number(tenantId);
  const fim = to ? new Date(to) : new Date();
  const inicio = from ? new Date(from) : new Date(fim.getTime() - 30 * 86400000);

  const [rodagem, eventos, motoristas] = await Promise.all([
    kmELitrosPorMotorista(tid, inicio, fim),
    prisma.telemetry_driving_events.groupBy({
      by: ["motorista_id", "tipo"],
      where: {
        tenant_id: tid,
        motorista_id: { not: null },
        ocorrido_em: { gte: inicio, lt: fim },
        tipo: { in: Object.keys(PESOS) },
      },
      _count: { _all: true },
    }),
    prisma.motoristas.findMany({
      where: { tenant_id: tid },
      select: { id: true, nome: true, ativo: true },
    }),
  ]);

  const eventosPor = new Map();
  for (const g of eventos) {
    const cur = eventosPor.get(g.motorista_id) || {};
    cur[g.tipo] = g._count._all;
    eventosPor.set(g.motorista_id, cur);
  }

  const ids = new Set([...rodagem.keys(), ...eventosPor.keys()]);
  const nomes = new Map(motoristas.map((m) => [m.id, m]));

  const linhas = [...ids]
    .filter((id) => nomes.has(id))
    .map((id) => {
      const r = rodagem.get(id) || {};
      const km = arred(Number(r.km || 0));
      const litros = r.litros != null ? arred(Number(r.litros)) : null;
      const ev = Object.fromEntries(Object.keys(PESOS).map((t) => [t, eventosPor.get(id)?.[t] || 0]));
      const total = Object.values(ev).reduce((a, b) => a + b, 0);
      return {
        motorista_id: id,
        nome: nomes.get(id).nome,
        ativo: nomes.get(id).ativo,
        km,
        eventos: ev,
        eventos_total: total,
        eventos_100km: km >= KM_MINIMO ? arred((total / km) * 100) : null,
        km_por_litro: litros && litros >= 5 && km >= KM_MINIMO ? arred(km / litros, 2) : null,
        litros,
        velocidade_max: r.velocidade_max != null ? Math.round(Number(r.velocidade_max)) : null,
        nota: notaConducao(ev, km),
      };
    });

  const comNota = linhas
    .filter((l) => l.nota != null)
    .sort((a, b) => b.nota - a.nota || (b.km_por_litro ?? 0) - (a.km_por_litro ?? 0) || b.km - a.km);
  comNota.forEach((l, i) => {
    l.posicao = i + 1;
  });
  const semNota = linhas.filter((l) => l.nota == null).sort((a, b) => b.km - a.km);

  const consumos = comNota.map((l) => l.km_por_litro).filter((v) => v != null);
  return {
    from: inicio.toISOString(),
    to: fim.toISOString(),
    km_minimo: KM_MINIMO,
    pesos: PESOS,
    media_nota: comNota.length ? Math.round(comNota.reduce((t, l) => t + l.nota, 0) / comNota.length) : null,
    media_km_por_litro: consumos.length ? arred(consumos.reduce((a, b) => a + b, 0) / consumos.length, 2) : null,
    ranking: comNota,
    sem_km_suficiente: semNota,
  };
}
