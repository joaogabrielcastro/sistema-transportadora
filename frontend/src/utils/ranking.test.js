import test from "node:test";
import assert from "node:assert/strict";
import { faixaNota, PESOS_LABEL } from "./ranking.js";

test("faixaNota separa ótima, boa, atenção e crítica", () => {
  assert.equal(faixaNota(100).label, "Ótima");
  assert.equal(faixaNota(90).label, "Ótima");
  assert.equal(faixaNota(89).label, "Boa");
  assert.equal(faixaNota(60).label, "Atenção");
  assert.equal(faixaNota(10).label, "Crítica");
});

test("pesos seguem a ordem de gravidade", () => {
  assert.deepEqual(PESOS_LABEL.map((p) => p.peso), [10, 6, 4, 4]);
});
