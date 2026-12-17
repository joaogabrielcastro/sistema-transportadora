import { test, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  resolveKmUpdate,
  resolveKmTelemetria,
  syncKmFromRegistro,
} from "../../src/services/KmCaminhaoService.js";

test("registro com KM maior que o atual deve atualizar", () => {
  const result = resolveKmUpdate(10000, 15000);
  assert.equal(result.apply, true);
  assert.equal(result.km, 15000);
});

test("registro com KM menor que o atual não regride hodômetro", () => {
  const result = resolveKmUpdate(50000, 30000);
  assert.equal(result.apply, false);
  assert.equal(result.reason, "regression");
});

test("registro com mesmo KM não altera", () => {
  const result = resolveKmUpdate(25000, 25000);
  assert.equal(result.apply, false);
  assert.equal(result.reason, "unchanged");
});

test("edição manual permite regressão", () => {
  const result = resolveKmUpdate(50000, 12000, { allowRegression: true });
  assert.equal(result.apply, true);
  assert.equal(result.km, 12000);
});

test("KM inválido é ignorado", () => {
  assert.equal(resolveKmUpdate(1000, -5).apply, false);
  assert.equal(resolveKmUpdate(1000, "abc").apply, false);
  assert.equal(resolveKmUpdate(1000, null).apply, false);
});

test("syncKmFromRegistro exportada", () => {
  assert.equal(typeof syncKmFromRegistro, "function");
});

describe("resolveKmTelemetria", () => {
  it("atualiza quando a leitura anterior confirma o avanço", () => {
    assert.deepEqual(resolveKmTelemetria(100000, 100050.7, 100049), { apply: true, km: 100050 });
  });
  it("não regride nem repete o km atual", () => {
    assert.equal(resolveKmTelemetria(100050, 100050.9, 100049).apply, false);
    assert.equal(resolveKmTelemetria(100100, 100050, 100049).apply, false);
  });
  it("exige leitura anterior (primeiro ponto não muda o km)", () => {
    assert.equal(resolveKmTelemetria(0, 250000, null).reason, "unconfirmed");
  });
  it("ignora salto grande ou valor lixo do barramento", () => {
    assert.equal(resolveKmTelemetria(100000, 300000, 100000).reason, "jump");
    assert.equal(resolveKmTelemetria(100000, 4294967295, 100000).reason, "invalid");
    assert.equal(resolveKmTelemetria(100000, 99000, 100500).reason, "not_ahead");
  });
  it("aceita km atual zerado com duas leituras coerentes", () => {
    assert.deepEqual(resolveKmTelemetria(0, 250010, 250000), { apply: true, km: 250010 });
  });
});
