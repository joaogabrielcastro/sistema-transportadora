import test from "node:test";
import assert from "node:assert/strict";
import {
  montarPayloadCte,
} from "../../src/services/fiscal/CteService.js";
import { emitirCteSchema } from "../../src/schemas/fiscalSchema.js";

/**
 * Cobre a montagem do payload de CT-e: peso no grupo Carga, NF-e transportada
 * em Carga.Documentos[].Chave e a chave do CT-e referenciado
 * (Complemento/Substituto). Funções puras — sem banco.
 */

test("CT-e Normal não leva ChaveCteReferenciado", () => {
  const dto = emitirCteSchema.parse({
    cliente_id: 1,
    tipo_cte: "0",
    cfop: "6353",
    natureza_operacao: "Transporte",
    dt_emissao: "2026-08-22T10:00:00-03:00",
    servico: { valor_prestacao: 100 },
    tomador: { cpf_cnpj: "12345678000195" },
  });
  const payload = montarPayloadCte(dto, undefined);
  assert.equal(payload.ChaveCteReferenciado, undefined);
  assert.equal(payload.TipoCte, 0);
});

test("Observacao e Retira entram no payload oficial quando presentes no DTO", () => {
  const dto = emitirCteSchema.parse({
    cliente_id: 1,
    tipo_cte: "0",
    cfop: "5352",
    natureza_operacao: "Transporte",
    dt_emissao: "2026-08-22T10:00:00-03:00",
    observacao: "Entrega em horário comercial.",
    retira: false,
    servico: { valor_prestacao: 100 },
    tomador: { cpf_cnpj: "12345678000195" },
  });
  const payload = montarPayloadCte(dto, undefined);
  assert.equal(payload.Observacao, "Entrega em horário comercial.");
  assert.equal(payload.Retira, false);
});

