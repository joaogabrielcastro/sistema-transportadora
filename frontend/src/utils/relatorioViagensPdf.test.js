import test from "node:test";
import assert from "node:assert/strict";
import { secoesRelatorioViagens } from "./relatorioViagensPdf.js";

const data = {
  por_caminhao: [{ id: 1, nome: "DEF4G56", viagens: 1, km: 820, frete: 4244.67, lucro: 1890.2, custos_fora_viagem: 2143.47, diesel_ajuste: 0, resultado_periodo: -253.27 }],
  viagens: [{ id: 14, numero: 14, placa: "DEF4G56", origem: "Araucária/PR", destino: "São Paulo/SP", motorista: "Maria", km: 820, receita: 4244.67, comissao: 0, diesel: 0, despesas_sem_diesel: 2354.47, lucro: 1890.2, margem_pct: 44.5 }],
  por_motorista: [{ id: 2, nome: "Maria", viagens: 1, km: 820, ocorrencias: 0, custo_por_km: 2.87, frete: 4244.67, lucro: 1890.2 }],
  por_categoria: [{ categoria: "Pedágio", total: 300 }],
};

test("PDF do relatório: seções na ordem da tela, sem caracteres que o PDF não desenha", () => {
  const s = secoesRelatorioViagens(data, { fin: true });
  assert.deepEqual(s.map((x) => x.title), ["Resultado por caminhão", "Lucro ou prejuízo por viagem", "Por motorista", "Para onde foi o dinheiro"]);
  const texto = JSON.stringify(s);
  assert.doesNotMatch(texto, /[\u00a0\u202f\u2212\u2192]/);
  assert.match(s[0].rows[0][7], /^-R\$ 253,27$/);
  assert.equal(s[1].rows[0][2], "Araucária/PR -> São Paulo/SP");
});

test("sem acesso financeiro, o PDF não leva valores", () => {
  const s = secoesRelatorioViagens(data, { fin: false });
  assert.deepEqual(s.map((x) => x.title), ["Por caminhão", "Por motorista"]);
  assert.deepEqual(s[1].columns, ["Motorista", "Viagens", "Km", "Ocorrências"]);
});
