import test from "node:test";
import assert from "node:assert/strict";
import { dataIso, numeroBr, normalizaPlaca } from "../../src/services/AbastecimentoImportService.js";

test("números no formato brasileiro e americano", () => {
  assert.equal(numeroBr("1.234,56"), 1234.56);
  assert.equal(numeroBr("R$ 2.500,00"), 2500);
  assert.equal(numeroBr("1234.56"), 1234.56);
  assert.equal(numeroBr("1,234.56"), 1234.56);
  assert.equal(numeroBr("312,4 L"), 312.4);
  assert.equal(numeroBr("200.380"), 200380);
  assert.equal(numeroBr(450.5), 450.5);
  assert.equal(numeroBr(""), null);
  assert.equal(numeroBr("abc"), null);
});

test("datas dd/mm/aaaa, dd/mm/aa e ISO; inválidas viram null", () => {
  assert.equal(dataIso("05/12/2026"), "2026-12-05");
  assert.equal(dataIso("5/12/26"), "2026-12-05");
  assert.equal(dataIso("2026-12-05"), "2026-12-05");
  assert.equal(dataIso("2026-12-05T14:30:00"), "2026-12-05");
  assert.equal(dataIso("31/02/2026"), null);
  assert.equal(dataIso("ontem"), null);
});

test("placa sem traço e em maiúsculas", () => {
  assert.equal(normalizaPlaca(" abc-1d23 "), "ABC1D23");
});
