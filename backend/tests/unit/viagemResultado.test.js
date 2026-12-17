import test from "node:test";
import assert from "node:assert/strict";
import { mediaDieselPorKm, montarResultado, KM_MINIMO_MEDIA } from "../../src/services/viagens/viagemResultado.js";

// Abastecimentos reais do TAW2H21 em setembro/2026 (relatório SAT da Trans Motin).
const TAW2H21_SET = [
  { km: 90936, valor: 3257.1, litros: 592.2 },
  { km: 92242, valor: 3736.15, litros: 679.3 },
  { km: 93454, valor: 1001.17, litros: 150.1 },
  { km: 93704, valor: 3000.25, litros: 545.5 },
  { km: 94917, valor: 1030.84, litros: 150.05 },
  { km: 95167, valor: 3136.1, litros: 570.2 },
  { km: 96361, valor: 1063.5, litros: 150 },
  { km: 96611, valor: 3108.6, litros: 565.2 },
  { km: 97820, valor: 1063.5, litros: 150 },
];

test("média de diesel por km: o primeiro abastecimento só marca o km de partida", () => {
  const m = mediaDieselPorKm([...TAW2H21_SET].reverse());
  assert.equal(m.km_base, 97820 - 90936);
  assert.equal(m.abastecimentos, 9);
  const valorDepois = 20397.21 - 3257.1;
  assert.ok(Math.abs(m.custo_km - valorDepois / 6884) < 1e-9);
  // 2.960,35 litros em 6.884 km ≈ 2,33 km/l.
  assert.ok(Math.abs(1 / m.litros_km - 6884 / 2960.35) < 1e-9);
});

test("média de diesel por km: sem dados suficientes não calcula", () => {
  assert.equal(mediaDieselPorKm([]), null);
  assert.equal(mediaDieselPorKm([{ km: 1000, valor: 500 }]), null);
  assert.equal(mediaDieselPorKm([{ km: 1000, valor: 500 }, { km: 1000 + KM_MINIMO_MEDIA - 1, valor: 400 }]), null);
  // Km zerado ou valor zerado são ignorados.
  assert.equal(mediaDieselPorKm([{ km: 0, valor: 500 }, { km: 900, valor: 0 }, { km: 1500, valor: 300 }]), null);
  // Sem litros em algum abastecimento: calcula o custo, mas não os litros por km.
  const m = mediaDieselPorKm([{ km: 1000, valor: 500, litros: 80 }, { km: 2000, valor: 600, litros: null }]);
  assert.equal(m.custo_km, 0.6);
  assert.equal(m.litros_km, null);
});

test("resultado: ida + volta carregado − comissão − despesas − diesel pelos km", () => {
  const media = mediaDieselPorKm(TAW2H21_SET);
  const r = montarResultado({
    freteIda: 4460,
    freteTrechos: 6796.38,
    trechosComFrete: 1,
    comissaoPct: 14,
    despesasSemDiesel: 410,
    dieselLancado: 3736.15,
    km: 1306,
    media,
  });
  assert.equal(r.receita, 11256.38);
  assert.equal(r.comissao, 1575.89);
  assert.equal(r.diesel_metodo, "km");
  assert.equal(r.diesel, Math.round(1306 * media.custo_km * 100) / 100);
  assert.equal(r.diesel_lancado, 3736.15, "o diesel lançado na viagem não entra no cálculo");
  assert.equal(r.custo_total, Math.round((1575.89 + 410 + r.diesel) * 100) / 100);
  assert.equal(r.lucro, Math.round((11256.38 - r.custo_total) * 100) / 100);
  assert.equal(r.situacao, "lucro");
});

test("resultado: prejuízo quando o custo passa do frete", () => {
  const r = montarResultado({ freteIda: 1000, comissaoPct: 10, despesasSemDiesel: 300, km: 500, media: { custo_km: 2, km_base: 5000 } });
  assert.equal(r.lucro, 1000 - 100 - 300 - 1000);
  assert.equal(r.situacao, "prejuizo");
  assert.equal(r.margem_pct, -40);
});

test("resultado: sem média do caminhão usa o diesel lançado na viagem", () => {
  const r = montarResultado({ freteIda: 5000, dieselLancado: 1200, km: 600, media: null });
  assert.equal(r.diesel_metodo, "lancado");
  assert.equal(r.diesel, 1200);
  assert.equal(r.lucro, 3800);
  assert.equal(r.comissao, 0);
});

test("resultado: viagem sem nenhum frete não tem lucro", () => {
  const r = montarResultado({ freteIda: null, despesasSemDiesel: 200 });
  assert.equal(r.lucro, null);
  assert.equal(r.receita, null);
  assert.equal(r.situacao, null);
  // Só a volta com frete já conta.
  const volta = montarResultado({ freteIda: null, freteTrechos: 3000, trechosComFrete: 1 });
  assert.equal(volta.receita, 3000);
  assert.equal(volta.lucro, 3000);
});
