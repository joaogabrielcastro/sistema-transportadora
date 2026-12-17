import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { diasAte } from "./vencimentos.js";

describe("diasAte", () => {
  it("conta dias a partir do dia de Brasília", () => {
    assert.equal(diasAte("2026-12-20T00:00:00.000Z", "2026-12-17"), 3);
    assert.equal(diasAte("2026-12-17T00:00:00.000Z", "2026-12-17"), 0);
    assert.equal(diasAte("2026-12-04T00:00:00.000Z", "2026-12-17"), -13);
  });
  it("sem data ou data inválida volta null", () => {
    assert.equal(diasAte(null, "2026-12-17"), null);
    assert.equal(diasAte("xx", "2026-12-17"), null);
  });
});
