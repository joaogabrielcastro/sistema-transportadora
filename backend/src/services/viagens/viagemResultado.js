import { resolveCombustivelTipoId } from "../../utils/tiposGastos.js";

/**
 * Resultado (lucro ou prejuízo) de cada viagem:
 *
 *   fretes (ida + trechos) − comissão do motorista − despesas da viagem
 *   (sem o diesel) − diesel pelos km
 *
 * O diesel não sai dos abastecimentos lançados na viagem, porque um tanque
 * cheio serve a mais de uma viagem. Ele é calculado pelos km da viagem vezes
 * o custo médio do diesel por km do caminhão (abastecimentos dos 90 dias
 * anteriores à chegada). Sem dados para a média, usa o diesel lançado na viagem.
 */

/** Janela de abastecimentos usada na média do caminhão. */
export const JANELA_DIESEL_DIAS = 90;
/** Abaixo disso a média de diesel por km não é confiável. */
export const KM_MINIMO_MEDIA = 200;

const DIA_MS = 86_400_000;
const money = (n) => Math.round(Number(n) * 100) / 100;

/**
 * Custo médio do diesel por km pelo método "tanque cheio a tanque cheio":
 * o primeiro abastecimento só marca o km de partida; o que foi abastecido
 * depois dele foi gasto nos km rodados entre o primeiro e o último.
 *
 * @param {{ km: number, valor: number, litros?: number|null }[]} abastecimentos
 * @returns {{ custo_km: number, litros_km: number|null, km_base: number, abastecimentos: number } | null}
 */
export function mediaDieselPorKm(abastecimentos) {
  const lista = (abastecimentos || [])
    .filter((a) => Number.isFinite(Number(a.km)) && Number(a.km) > 0 && Number(a.valor) > 0)
    .map((a) => ({ km: Number(a.km), valor: Number(a.valor), litros: a.litros == null ? null : Number(a.litros) }))
    .sort((a, b) => a.km - b.km);
  if (lista.length < 2) return null;
  const kmBase = lista[lista.length - 1].km - lista[0].km;
  if (kmBase < KM_MINIMO_MEDIA) return null;
  const depois = lista.slice(1);
  const valor = depois.reduce((s, a) => s + a.valor, 0);
  const temLitros = depois.every((a) => a.litros != null && a.litros > 0);
  const litros = temLitros ? depois.reduce((s, a) => s + a.litros, 0) : null;
  return {
    custo_km: valor / kmBase,
    litros_km: litros != null ? litros / kmBase : null,
    km_base: kmBase,
    abastecimentos: lista.length,
  };
}

/**
 * Monta o resultado de uma viagem a partir dos números já somados.
 * Sem nenhum frete informado não há lucro a calcular (lucro = null).
 */
export function montarResultado({
  freteIda = null,
  freteTrechos = 0,
  trechosComFrete = 0,
  comissaoPct = null,
  despesasSemDiesel = 0,
  dieselLancado = 0,
  km = null,
  media = null,
}) {
  const temFrete = freteIda != null || trechosComFrete > 0;
  const receita = money((freteIda == null ? 0 : Number(freteIda)) + Number(freteTrechos || 0));
  const pct = comissaoPct == null ? null : Number(comissaoPct);
  const comissao = pct != null && pct > 0 ? money((receita * pct) / 100) : 0;

  let diesel = money(dieselLancado || 0);
  let dieselMetodo = diesel > 0 ? "lancado" : "sem_diesel";
  if (km != null && km > 0 && media) {
    diesel = money(km * media.custo_km);
    dieselMetodo = "km";
  }
  const outras = money(despesasSemDiesel || 0);
  const custoTotal = money(comissao + outras + diesel);
  const lucro = temFrete ? money(receita - custoTotal) : null;
  return {
    receita: temFrete ? receita : null,
    frete_ida: freteIda == null ? null : money(freteIda),
    frete_trechos: money(freteTrechos || 0),
    comissao_pct: pct,
    comissao,
    despesas_sem_diesel: outras,
    diesel,
    diesel_metodo: dieselMetodo,
    diesel_lancado: money(dieselLancado || 0),
    diesel_custo_km: dieselMetodo === "km" ? Math.round(media.custo_km * 1000) / 1000 : null,
    diesel_litros_km: dieselMetodo === "km" && media.litros_km != null ? Math.round(media.litros_km * 10000) / 10000 : null,
    diesel_km_base: dieselMetodo === "km" ? media.km_base : null,
    custo_total: custoTotal,
    lucro,
    margem_pct: lucro != null && receita > 0 ? Math.round((lucro / receita) * 1000) / 10 : null,
    situacao: lucro == null ? null : lucro >= 0 ? "lucro" : "prejuizo",
  };
}

/**
 * Calcula o resultado de várias viagens com poucas consultas.
 * Cada viagem precisa de: id, caminhao_id, status, km_inicial, km_final,
 * saida_em, chegada_em, valor_frete, comissao_pct.
 *
 * @returns {Promise<Map<number, ReturnType<typeof montarResultado>>>}
 */
export async function calcularResultados(client, viagens) {
  const out = new Map();
  if (!viagens?.length) return out;
  const ids = viagens.map((v) => v.id);
  const combustivelId = await resolveCombustivelTipoId();

  const [trechos, despesas] = await Promise.all([
    client.viagem_trechos.findMany({
      where: { viagem_id: { in: ids } },
      select: { viagem_id: true, valor_frete: true },
    }),
    client.gastos.groupBy({
      by: ["viagem_id", "tipo_gasto_id"],
      where: { viagem_id: { in: ids } },
      _sum: { valor: true },
    }),
  ]);

  const fretesTrecho = new Map();
  for (const t of trechos) {
    if (t.valor_frete == null) continue;
    const cur = fretesTrecho.get(t.viagem_id) || { total: 0, qtd: 0 };
    cur.total += Number(t.valor_frete);
    cur.qtd += 1;
    fretesTrecho.set(t.viagem_id, cur);
  }
  const desp = new Map();
  for (const d of despesas) {
    const cur = desp.get(d.viagem_id) || { semDiesel: 0, diesel: 0 };
    const valor = Number(d._sum.valor || 0);
    if (combustivelId != null && d.tipo_gasto_id === combustivelId) cur.diesel += valor;
    else cur.semDiesel += valor;
    desp.set(d.viagem_id, cur);
  }

  // Abastecimentos dos caminhões com viagem encerrada (para a média de diesel por km).
  const encerradas = viagens.filter((v) => v.km_final != null && v.chegada_em);
  const porCaminhao = new Map();
  if (combustivelId != null && encerradas.length) {
    const caminhoes = [...new Set(encerradas.map((v) => v.caminhao_id))];
    const refs = encerradas.map((v) => new Date(v.chegada_em).getTime());
    const de = new Date(Math.min(...refs) - JANELA_DIESEL_DIAS * DIA_MS);
    const ate = new Date(Math.max(...refs) + DIA_MS);
    const abastecimentos = await client.gastos.findMany({
      where: {
        caminhao_id: { in: caminhoes },
        tipo_gasto_id: combustivelId,
        km_registro: { not: null },
        data_gasto: { gte: de, lte: ate },
      },
      select: { caminhao_id: true, data_gasto: true, km_registro: true, valor: true, quantidade_combustivel: true },
    });
    for (const a of abastecimentos) {
      const list = porCaminhao.get(a.caminhao_id) || [];
      list.push({
        data: new Date(a.data_gasto).getTime(),
        km: a.km_registro,
        valor: Number(a.valor),
        litros: a.quantidade_combustivel == null ? null : Number(a.quantidade_combustivel),
      });
      porCaminhao.set(a.caminhao_id, list);
    }
  }

  for (const v of viagens) {
    const ft = fretesTrecho.get(v.id) || { total: 0, qtd: 0 };
    const d = desp.get(v.id) || { semDiesel: 0, diesel: 0 };
    const encerrada = v.km_final != null && v.chegada_em;
    const km = encerrada ? Math.max(0, v.km_final - v.km_inicial) : null;
    let media = null;
    if (encerrada && km > 0) {
      const ref = new Date(v.chegada_em).getTime();
      const janela = (porCaminhao.get(v.caminhao_id) || []).filter(
        (a) => a.data >= ref - JANELA_DIESEL_DIAS * DIA_MS && a.data <= ref + DIA_MS,
      );
      media = mediaDieselPorKm(janela);
    }
    out.set(
      v.id,
      montarResultado({
        freteIda: v.valor_frete,
        freteTrechos: ft.total,
        trechosComFrete: ft.qtd,
        comissaoPct: v.comissao_pct,
        despesasSemDiesel: d.semDiesel,
        dieselLancado: d.diesel,
        km,
        media,
      }),
    );
  }
  return out;
}
