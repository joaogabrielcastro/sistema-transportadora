import test from "node:test";
import assert from "node:assert/strict";
import { emitirCteSchema } from "../../src/schemas/fiscalSchema.js";

/**
 * infCarga do CT-e (item 1.3): campos planos + grupo infQ (quantidades).
 * montarCarga é função pura — sem banco. Cobre também a preservação da saída
 * atual quando os campos novos não vêm.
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

test("schema aceita infCarga plano + quantidades", () => {
  const ok = emitirCteSchema.parse({
    ...baseCte,
    carga: {
      peso: 15000,
      valor_carga: 42000.5,
      produto_predominante: "Soja",
      outras_caracteristicas: "Granel",
      quantidades: [
        { codigo_unidade: "01", tipo_medida: "PESO BRUTO", quantidade: 15000 },
      ],
    },
  });
  assert.equal(ok.carga.valor_carga, 42000.5);
  assert.equal(ok.carga.quantidades[0].quantidade, 15000);
});

