import test from "node:test";
import assert from "node:assert/strict";
import {
  montarPayloadMdfe,
  montarPagamentosMdfe,
  montarInfLotacaoMdfe,
  normalizarSegurosMdfe,
} from "../../src/services/fiscal/MdfeService.js";
import { emitirMdfeSchema } from "../../src/schemas/fiscalSchema.js";

/**
 * FASE 0 — divergências confirmadas com o payload real do provedor:
 *  0.1 infANTT bancário/PIX -> pagamentos[].infoBancaria
 *  0.2 seguro do MDF-e é LISTA, com numerosAverbacao em array
 *  0.3 prodPred mais rico: c_ean + infLotacao (CEP + lat/long)
 *  0.4 totalizadores valor/peso vão de fato no payload enviado
 * Funções puras — sem banco.
 */

const parse = (over = {}) =>
  emitirMdfeSchema.parse({
    data_emissao: "2026-09-01T12:00:00-03:00",
    uf_carregamento: "SP",
    uf_descarregamento: "MG",
    rodoviario: {},
    cte_ids: [1],
    ...over,
  });

// ------------------------------------------------------------------ 0.1
test("0.1 infoBancaria: sem campos bancários -> payload NÃO ganha pagamentos", () => {
  const dto = parse({ inf_antt: { rntrc: "123456789" } });
  assert.equal(montarPagamentosMdfe(dto), undefined);
  const payload = montarPayloadMdfe(dto, "ABC1D23", [], [], []);
  assert.ok(!("pagamentos" in payload));
});

test("0.1 infoBancaria: só um campo (pix) já basta", () => {
  const dto = parse({ inf_antt: { pix: "só-pix" } });
  const pg = montarPagamentosMdfe(dto);
  assert.equal(pg[0].infoBancaria.pix, "só-pix");
  assert.equal(pg[0].infoBancaria.codBanco, undefined);
});

// ------------------------------------------------------------------ 0.2
test("0.2 seguros: múltiplos seguros com múltiplas averbações vão como array no payload", () => {
  const dto = parse({
    seguros: [
      { indicadorResponsavel: 1, cnpjSegurador: "111", numerosAverbacao: ["A1", "A2"] },
      { indicadorResponsavel: 2, cnpjSegurador: "222", numerosAverbacao: ["B1"] },
    ],
  });
  const payload = montarPayloadMdfe(dto, "ABC1D23", [], [], []);
  assert.equal(payload.seguros.length, 2);
  assert.deepEqual(payload.seguros[0].numerosAverbacao, ["A1", "A2"]);
  assert.deepEqual(payload.seguros[1].numerosAverbacao, ["B1"]);
});

test("0.2 normalizarSegurosMdfe: linhas p/ fiscal_mdfe_seguros (provider e snake_case)", () => {
  const linhas = normalizarSegurosMdfe({
    seguros: [
      { indicadorResponsavel: 1, cnpjSegurador: "12345678000195", numeroApolice: "AP1", numerosAverbacao: ["X", "Y"] },
      { responsavel: 2, cnpj_seguradora: "999", numero_apolice: "AP2", numero_averbacao: "Z" },
    ],
  });
  assert.equal(linhas.length, 2);
  assert.deepEqual(linhas[0], {
    responsavel: 1,
    cnpj_seguradora: "12345678000195",
    numero_apolice: "AP1",
    nome_seguradora: null,
    numeros_averbacao: ["X", "Y"],
  });
  assert.deepEqual(linhas[1].numeros_averbacao, ["Z"]);
});

test("0.2 normalizarSegurosMdfe: sem dto.seguros -> [] (colunas singulares seg_* seguem como fallback)", () => {
  assert.deepEqual(normalizarSegurosMdfe({}), []);
  assert.deepEqual(normalizarSegurosMdfe({ seguros: [] }), []);
});

// ------------------------------------------------------------------ 0.3
test("0.3 montarInfLotacaoMdfe: ausente/vazio -> undefined; só carrega -> só localCarrega", () => {
  assert.equal(montarInfLotacaoMdfe(undefined), undefined);
  assert.equal(montarInfLotacaoMdfe({}), undefined);
  assert.equal(montarInfLotacaoMdfe({ carrega: {}, descarrega: {} }), undefined);
  assert.deepEqual(montarInfLotacaoMdfe({ carrega: { cep: "12345678" } }), {
    localCarrega: { cep: "12345678" },
  });
});

// ------------------------------------------------------------------ 0.4
test("0.4 totalizadores: valor/peso do DTO vão no payload enviado ao provedor", () => {
  const dto = parse({ valor: 15000.5, peso: 24000 });
  const payload = montarPayloadMdfe(dto, "ABC1D23", [], [], []);
  assert.equal(payload.valor, 15000.5);
  assert.equal(payload.peso, 24000);
});

