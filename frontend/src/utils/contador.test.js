import test from "node:test";
import assert from "node:assert/strict";
import { mesAnterior, MES_VALIDO } from "./contador.js";

test("mesAnterior usa o horário de Brasília e vira o ano", () => {
  assert.equal(mesAnterior(new Date("2026-12-10T12:00:00Z")), "2026-11");
  assert.equal(mesAnterior(new Date("2027-01-15T12:00:00Z")), "2026-12");
  // 01/02 às 01h UTC ainda é 31/01 em Brasília.
  assert.equal(mesAnterior(new Date("2027-02-01T01:00:00Z")), "2026-12");
});

test("MES_VALIDO aceita só AAAA-MM", () => {
  assert.ok(MES_VALIDO.test("2026-11"));
  assert.ok(!MES_VALIDO.test("2026-13"));
  assert.ok(!MES_VALIDO.test(""));
});
