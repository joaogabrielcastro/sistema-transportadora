import test from "node:test";
import assert from "node:assert/strict";
import { emitirMdfeSchema } from "../../src/schemas/fiscalSchema.js";
import {
  calcularTotMdfe,
  montarPayloadEncerrarMdfe,
  montarPayloadMdfe,
} from "../../src/services/fiscal/MdfeService.js";
import { pendenciasMdfe } from "../../src/services/fiscal/brasilNfe/mdfeContrato.js";

/**
 * Contrato oficial de POST /fiscal/EnviarManifestoTransporte e
 * EncerrarManifestoTransporte (https://www.brasilnfe.com.br/api/mdf-e).
 */

const CHAVE_CTE_A = "41".padEnd(44, "1");
const CHAVE_CTE_B = "41".padEnd(44, "2");

function dto(extra = {}) {
  return emitirMdfeSchema.parse({
    data_emissao: "2026-12-01T10:00:00-03:00",
    uf_carregamento: "PR",
    uf_descarregamento: "SP",
    cte_ids: [1, 2],
    tipo_emitente: 1,
    resp_seg: 1,
    cnpj_seguradora: "11222333000181",
    nome_seguradora: "Seguradora X",
    numero_apolice: "AP-2026-1",
    numero_averbacao: "AV-1",
    municipios_carrega: [{ codigo_municipio: "4106902", nome_municipio: "Curitiba" }],
    percurso_ufs: [],
    prod_pred: { descricao: "Soja a granel", ncm: "12019000", tp_carga: "01" },
    inf_antt: { ciot: "123456789012" },
    rodoviario: {},
    ...extra,
  });
}

const ctesVinculados = {
  chaves: [CHAVE_CTE_A, CHAVE_CTE_B],
  ctes: [
    {
      chave_acesso: CHAVE_CTE_A,
      valor_carga: 30000,
      payload_json: {
        carga: { peso: 15000 },
        destinatario: { endereco: { codigo_municipio: "3548500", nome_municipio: "Santos", uf: "SP" } },
      },
    },
    {
      chave_acesso: CHAVE_CTE_B,
      valor_carga: 20000,
      payload_json: {
        carga: { peso: 12000 },
        destinatario: { endereco: { codigo_municipio: "3550308", nome_municipio: "São Paulo", uf: "SP" } },
        recebedor: { endereco: { codigo_municipio: "3518701", nome_municipio: "Guarujá", uf: "SP" } },
      },
    },
  ],
};

function payload(d = dto()) {
  return montarPayloadMdfe(d, {
    placa: "ABC-1D23",
    tipoVeiculo: "cavalo",
    dadosFiscais: { tara_kg: 9000, cap_kg: 0, uf: "pr", tipo_carroceria: "00", renavam: "12345678901" },
    condutores: [{ nome: "João da Silva", cpf: "52998224725" }],
    reboques: [{ placa: "RBQ1D23", renavam: "1", tara: 7000, capKG: 25000, tipoCarroceria: 3, uf: "PR" }],
    ctesVinculados,
    tot: calcularTotMdfe(ctesVinculados.ctes),
    identificadorInterno: "mdfe-7",
    cnpjEmitente: "12345678000195",
    contratantes: [{ cpfCnpj: "11444777000161", nome: "Cliente SA" }],
  });
}

test("totais: valor da MERCADORIA (não do frete) e peso somados dos CT-e", () => {
  const tot = calcularTotMdfe([
    { valor_frete: 1500, valor_carga: 30000, payload_json: { carga: { peso: 15000 } } },
    { valor_frete: 900, valor_carga: 20000, payload_json: { carga: { peso: 12000 } } },
  ]);
  assert.equal(tot.vCarga, 50000);
  assert.equal(tot.qCarga, 27000);
  assert.equal(tot.qCTe, 2);
});

test("CT-e vinculados vão em descarregamentos[].chaveDfe com o município do destino", () => {
  const p = payload();
  assert.deepEqual(p.descarregamentos, [
    { codMunicipio: 3548500, municipio: "Santos", chaveDfe: CHAVE_CTE_A },
    { codMunicipio: 3518701, municipio: "Guarujá", chaveDfe: CHAVE_CTE_B },
  ]);
  assert.deepEqual(p.carregamentos, [{ codMunicipio: 4106902, municipio: "Curitiba" }]);
  for (const k of ["documentosVinculados", "infMunDescarga", "infMunCarrega", "infANTT", "ide", "tot", "pagamentos"]) {
    assert.equal(p[k], undefined, `${k} não existe no contrato`);
  }
});

test("Rodoviario: tração completa, CIOT, condutores, reboques e contratantes", () => {
  const r = payload().Rodoviario;
  assert.equal(r.placa, "ABC1D23");
  assert.equal(r.tipoRodado, 3);
  assert.equal(r.tipoCarroceria, 0);
  assert.equal(r.tara, 9000);
  assert.equal(r.uf, "PR");
  assert.equal(r.renavam, "12345678901");
  assert.deepEqual(r.CIOT, { codigo: "123456789012", cpfCnpj: "12345678000195" });
  assert.deepEqual(r.condutores, [{ nome: "João da Silva", cpf: "52998224725" }]);
  assert.equal(r.reboques[0].tipoCarroceria, 3);
  assert.deepEqual(r.contratantes, [{ cpfCnpj: "11444777000161", nome: "Cliente SA" }]);
});

test("topo: valor/peso dos CT-e, seguros e produto predominante no formato da API", () => {
  const p = payload();
  assert.equal(p.tipoAmbiente != null, true);
  assert.equal(p.tipoEmitente, 1);
  assert.equal(p.modalidade, 1);
  assert.equal(p.identificadorInterno, "mdfe-7");
  assert.equal(p.valor, 50000);
  assert.equal(p.peso, 27000);
  assert.deepEqual(p.seguros, [
    {
      indicadorResponsavel: 1,
      cpfCnpjResponsavel: "12345678000195",
      cnpjSegurador: "11222333000181",
      nomeSegurador: "Seguradora X",
      numeroApolice: "AP-2026-1",
      numerosAverbacao: ["AV-1"],
    },
  ]);
  assert.deepEqual(p.produtoPredominante, { tpCarga: 1, descricao: "Soja a granel", ncm: "12019000" });
});

test("pendências: completo passa; falta de tara/UF/destino/apólice é acusada", () => {
  assert.deepEqual(pendenciasMdfe(dto(), payload()), []);

  const semDados = montarPayloadMdfe(dto({ numero_apolice: null }), {
    placa: "ABC1D23",
    tipoVeiculo: "truck",
    dadosFiscais: {},
    condutores: [{ nome: "João", cpf: "52998224725" }],
    ctesVinculados: { chaves: [CHAVE_CTE_A], ctes: [{ chave_acesso: CHAVE_CTE_A, payload_json: {} }] },
    tot: calcularTotMdfe([{ payload_json: {} }]),
    cnpjEmitente: "12345678000195",
  });
  const falta = pendenciasMdfe(dto({ numero_apolice: null }), semDados);
  for (const trecho of ["tara", "UF de licenciamento", "município de descarregamento", "valor total", "peso bruto", "apólice"]) {
    assert.ok(falta.some((f) => f.includes(trecho)), `faltou acusar: ${trecho} (${falta.join(" | ")})`);
  }
});

test("tipo de emitente 3 (globalizado) é recusado com mensagem clara", () => {
  const d = dto({ tipo_emitente: 3 });
  assert.ok(pendenciasMdfe(d, payload(d)).some((f) => f.includes("CT-e globalizado")));
});

test("encerramento: município, UF e data vão quando informados; UF só com município", () => {
  const mdfe = { chave_acesso: "4".repeat(44), numero_protocolo: "941" };
  const completo = montarPayloadEncerrarMdfe(mdfe, {
    codigo_municipio: "3548500",
    uf: "sp",
    data_encerramento: "2026-12-02T15:00:00-03:00",
  });
  assert.equal(completo.codMunicipio, 3548500);
  assert.equal(completo.uf, "SP");
  assert.equal(completo.dataEncerramento, "2026-12-02");
  assert.equal(completo.numeroSequencial, 1);

  const soUf = montarPayloadEncerrarMdfe(mdfe, { uf: "SP" });
  assert.equal(soUf.uf, undefined);
  assert.equal(soUf.codMunicipio, undefined);
});
