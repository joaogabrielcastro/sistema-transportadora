import test from "node:test";
import assert from "node:assert/strict";
import {
  validarMunicipiosDescarga,
} from "../../src/services/fiscal/MdfeService.js";

/**
 * MDF-e — grupo infMunDescarga (item 2.1). Agrupamento de documentos por
 * município de descarga + cross-check de CT-e vinculado. Funções puras — sem
 * banco.
 */

// Chaves de 44 dígitos com dígito verificador (módulo 11) válido.
const CHAVE_A = "35240000000000000000000000000000000000000000";
const CHAVE_B = "35240000000000000000000000000000000000000018";

test("validarMunicipiosDescarga: CT-e sem vínculo em cte_ids lança 400", () => {
  const dto = {
    municipios_descarga: [
      { codigo_municipio: "3106200", documentos: [{ tipo: "cte", chave: CHAVE_B }] },
    ],
  };
  assert.throws(
    () => validarMunicipiosDescarga(dto, [CHAVE_A]),
    (err) => {
      assert.equal(err.statusCode, 400);
      return /infMunDescarga/.test(err.message);
    },
  );
});

test("validarMunicipiosDescarga: CT-e vinculado e NF-e livre passam", () => {
  const dto = {
    municipios_descarga: [
      {
        codigo_municipio: "3106200",
        documentos: [
          { tipo: "cte", chave: CHAVE_A },
          { tipo: "nfe", chave: CHAVE_B },
        ],
      },
    ],
  };
  assert.doesNotThrow(() => validarMunicipiosDescarga(dto, [CHAVE_A]));
});

test("validarMunicipiosDescarga: sem o campo, não faz nada", () => {
  assert.doesNotThrow(() => validarMunicipiosDescarga({}, []));
});
