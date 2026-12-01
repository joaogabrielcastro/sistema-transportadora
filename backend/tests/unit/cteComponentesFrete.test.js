import test from "node:test";
import assert from "node:assert/strict";
import { emitirCteSchema } from "../../src/schemas/fiscalSchema.js";
import { montarPayloadCte } from "../../src/services/fiscal/CteService.js";

/**
 * vPrest.Comp do CT-e (item 1.1): componentes do valor da prestação. Schema +
 * montagem do bloco Servico. Funções puras — sem banco. Sem obrigatoriedade
 * nova: a soma dos componentes NÃO é conferida contra valor_prestacao.
 */

const baseCte = {
  cliente_id: 1,
  tipo_cte: "0",
  cfop: "6353",
  natureza_operacao: "Transporte",
  dt_emissao: "2026-02-01T10:00:00-03:00",
  servico: { valor_prestacao: 100 },
  tomador: { cpf_cnpj: "12345678000195" },
};

test("schema aceita servico.componentes com nome e valor", () => {
  const ok = emitirCteSchema.parse({
    ...baseCte,
    servico: {
      valor_prestacao: 100,
      componentes: [
        { nome: "FRETE PESO", valor: 70 },
        { nome: "GRIS", valor: 20 },
        { nome: "PEDAGIO", valor: 10 },
      ],
    },
  });
  assert.equal(ok.servico.componentes.length, 3);
  assert.equal(ok.servico.componentes[1].nome, "GRIS");
});

test("schema rejeita componente sem nome", () => {
  assert.throws(() =>
    emitirCteSchema.parse({
      ...baseCte,
      servico: { valor_prestacao: 100, componentes: [{ valor: 10 }] },
    }),
  );
});

test("schema NÃO exige que a soma dos componentes bata com valor_prestacao", () => {
  assert.doesNotThrow(() =>
    emitirCteSchema.parse({
      ...baseCte,
      servico: {
        valor_prestacao: 100,
        componentes: [{ nome: "FRETE PESO", valor: 5 }],
      },
    }),
  );
});

test("montarPayloadCte usa montarServico no bloco Servico", () => {
  const dto = emitirCteSchema.parse({
    ...baseCte,
    servico: {
      valor_prestacao: 100,
      componentes: [{ nome: "GRIS", valor: 20 }],
    },
  });
  const payload = montarPayloadCte(dto, undefined, undefined);
  assert.deepEqual(payload.Servico.Componentes, [{ Nome: "GRIS", Valor: 20 }]);
});
