import test from "node:test";
import assert from "node:assert/strict";
import { acharCabecalho, detectarColunas, lerCsv, montarLinhas } from "./planilhaAbastecimentos.js";

test("reconhece colunas de extrato de cartão combustível", () => {
  const m = detectarColunas(["Data da Transação", "Placa", "Nome do Posto", "Qtde (L)", "Preço Unitário", "Valor Total (R$)", "Hodômetro"]);
  assert.equal(m.data, 0);
  assert.equal(m.placa, 1);
  assert.equal(m.posto, 2);
  assert.equal(m.litros, 3);
  assert.equal(m.valor, 5, "não confunde com preço unitário");
  assert.equal(m.km, 6);
});

test("CSV com ponto e vírgula, aspas e linha de título antes do cabeçalho", () => {
  const csv = 'Extrato dezembro\nData;Placa;Litros;Valor;KM\n01/12/2026;ABC-1D23;"300,5";"1.802,99";100500\n;;;;\nTotal;;300,5;1.802,99;\n';
  const matriz = lerCsv(csv);
  const cab = acharCabecalho(matriz);
  assert.equal(cab.indice, 1);
  const linhas = montarLinhas(matriz, cab.indice, cab.mapa);
  assert.equal(linhas.length, 1, "linha de total fica de fora");
  assert.deepEqual(linhas[0], { linha: 3, data: "01/12/2026", placa: "ABC-1D23", litros: "300,5", valor: "1.802,99", km: "100500", posto: "", documento: "" });
});

test("CSV com vírgula como separador", () => {
  const m = lerCsv("data,placa,litros,valor\n2026-12-01,ABC1D23,300.5,1802.99\n");
  assert.deepEqual(m[1], ["2026-12-01", "ABC1D23", "300.5", "1802.99"]);
});
