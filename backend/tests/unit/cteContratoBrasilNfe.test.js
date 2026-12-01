import test from "node:test";
import assert from "node:assert/strict";
import { emitirCteSchema } from "../../src/schemas/fiscalSchema.js";
import { montarPayloadCte } from "../../src/services/fiscal/CteService.js";
import {
  montarPayloadCteBrasilNfe,
  pendenciasCte,
  resolverTipoTomador,
} from "../../src/services/fiscal/brasilNfe/cteContrato.js";

/**
 * Contrato oficial de POST /fiscal/EnviarConhecimentoTransporte
 * (https://www.brasilnfe.com.br/api/ct-e). Os nomes de campo abaixo são os do
 * exemplo da documentação — se a tradução mudar, estes testes acusam.
 */

/** Completa 43 dígitos com o DV (módulo 11) da chave de acesso. */
function comDv(base43) {
  let soma = 0;
  let peso = 2;
  for (let i = base43.length - 1; i >= 0; i -= 1) {
    soma += Number(base43[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  const dv = resto < 2 ? 0 : 11 - resto;
  return `${base43}${dv}`;
}
const CHAVE_NFE = comDv("3523099999999999999955001000000001123456789");
const CHAVE_CTE = comDv("4126103965874300019957001000001234100001234");

function cteCompleto(extra = {}) {
  return emitirCteSchema.parse({
    cliente_id: 1,
    tipo_cte: "0",
    cfop: "6352",
    natureza_operacao: "Prestação de Serviço de Transporte",
    dt_emissao: "2026-12-01T10:00:00-03:00",
    observacao: "Entrega em horário comercial.",
    servico: {
      valor_prestacao: 1500.5,
      componentes: [{ nome: "FRETE VALOR", valor: 1500.5 }],
    },
    tomador: { cpf_cnpj: "12345678000195", ie: "1234567890" },
    remetente: {
      cnpj_cpf: "12345678000195",
      razao_social: "Remetente LTDA",
      ie: "1234567890",
      fone: "(41) 99999-8888",
      endereco: {
        logradouro: "Rua A",
        numero: "10",
        bairro: "Centro",
        codigo_municipio: "4106902",
        nome_municipio: "Curitiba",
        uf: "pr",
        cep: "80000-000",
      },
    },
    destinatario: {
      cnpj_cpf: "11222333000181",
      razao_social: "Destino SA",
      endereco: { codigo_municipio: "3548500", nome_municipio: "Santos", uf: "SP" },
    },
    carga: {
      valor_carga: 50000,
      produto_predominante: "Grãos",
      peso: 27000,
    },
    documentos: [{ tipo: "nfe", chave: CHAVE_NFE }],
    ...extra,
  });
}

test("participantes saem no formato da API (CpfCnpj, Nome, Endereco.CodMunicipio...)", () => {
  const p = montarPayloadCteBrasilNfe(cteCompleto(), { ambiente: 2 });
  assert.deepEqual(p.Remetente, {
    CpfCnpj: "12345678000195",
    Nome: "Remetente LTDA",
    Ie: "1234567890",
    Endereco: {
      Cep: "80000000",
      Logradouro: "Rua A",
      Numero: "10",
      Bairro: "Centro",
      CodMunicipio: "4106902",
      Municipio: "Curitiba",
      Uf: "PR",
      CodPais: 1058,
      Pais: "BRASIL",
    },
    Contato: { Telefone: "41999998888" },
  });
  assert.equal(p.Destinatario.CpfCnpj, "11222333000181");
  assert.equal(p.Destinatario.Endereco.CodMunicipio, "3548500");
  // nada de snake_case vazando para o provedor
  assert.ok(!JSON.stringify(p).includes("cnpj_cpf"));
  assert.ok(!JSON.stringify(p).includes("razao_social"));
});

test("tomador: TipoTomador deduzido pelo documento e IndicadorIe pela IE", () => {
  const p = montarPayloadCteBrasilNfe(cteCompleto(), { ambiente: 2, tomadorNome: "Remetente LTDA" });
  assert.equal(p.Tomador.TipoTomador, 0, "tomador = remetente");
  assert.equal(p.Tomador.IndicadorIe, 1);
  assert.equal(p.Tomador.CpfCnpj, "12345678000195");
  assert.equal(p.Tomador.Nome, "Remetente LTDA", "nome vem do cliente quando não informado");

  assert.equal(resolverTipoTomador({ tomador: { cpf_cnpj: "11222333000181" }, destinatario: { cnpj_cpf: "11222333000181" } }), 3);
  assert.equal(resolverTipoTomador({ tomador: { cpf_cnpj: "99999999000191" }, remetente: { cnpj_cpf: "11222333000181" } }), 4);
  assert.equal(resolverTipoTomador({ toma: 1, tomador: { cpf_cnpj: "1" } }), 1, "toma explícito vence");
  const semIe = montarPayloadCteBrasilNfe(cteCompleto({ tomador: { cpf_cnpj: "12345678000195" } }), { ambiente: 2 });
  assert.equal(semIe.Tomador.IndicadorIe, 9);
});

test("Servico: municípios de início/fim saem dos endereços e ValorReceber = prestação", () => {
  const p = montarPayloadCteBrasilNfe(cteCompleto(), { ambiente: 2 });
  assert.deepEqual(p.Servico, {
    Tipo: 0,
    CodMunicipioInicio: 4106902,
    MunicipioInicio: "Curitiba",
    CodMunicipioFim: 3548500,
    MunicipioFim: "Santos",
    ValorPrestacao: 1500.5,
    ValorReceber: 1500.5,
    Componentes: [{ Nome: "FRETE VALOR", Valor: 1500.5 }],
  });
});

test("Servico: expedidor/recebedor têm prioridade sobre remetente/destinatário", () => {
  const p = montarPayloadCteBrasilNfe(
    cteCompleto({
      expedidor: { cnpj_cpf: "11444777000161", endereco: { codigo_municipio: "4115200", nome_municipio: "Maringá", uf: "PR" } },
      recebedor: { cnpj_cpf: "11444777000161", endereco: { codigo_municipio: "4118204", nome_municipio: "Paranaguá", uf: "PR" } },
    }),
    { ambiente: 2 },
  );
  assert.equal(p.Servico.CodMunicipioInicio, 4115200);
  assert.equal(p.Servico.CodMunicipioFim, 4118204);
  assert.equal(p.Recebedor.Endereco.Municipio, "Paranaguá");
});

test("Carga: ValorTotal, ProdutoPredominante, peso em Detalhes (KG) e NF-e em Documentos", () => {
  const p = montarPayloadCteBrasilNfe(cteCompleto(), { ambiente: 2 });
  assert.deepEqual(p.Carga, {
    ValorTotal: 50000,
    ProdutoPredominante: "Grãos",
    Detalhes: [{ CodUnidadeMedida: 1, Quantidade: 27000, TipoMedida: "PESO BRUTO" }],
    Documentos: [{ Chave: CHAVE_NFE }],
  });
});

test("Carga: quantidades com sigla viram código; chaves repetidas não duplicam", () => {
  const p = montarPayloadCteBrasilNfe(
    cteCompleto({
      chave_nfe_referenciada: CHAVE_NFE,
      carga: {
        valor_carga: 10,
        produto_predominante: "Diesel",
        quantidades: [{ codigo_unidade: "LT", tipo_medida: "VOLUME", quantidade: 30000 }],
      },
    }),
    { ambiente: 2 },
  );
  assert.deepEqual(p.Carga.Detalhes, [{ CodUnidadeMedida: 4, Quantidade: 30000, TipoMedida: "VOLUME" }]);
  assert.deepEqual(p.Carga.Documentos, [{ Chave: CHAVE_NFE }]);
});

test("Modal rodoviário no formato da API; topo sem campos fora do contrato", () => {
  const p = montarPayloadCteBrasilNfe(cteCompleto(), { ambiente: 2, identificadorInterno: "cte-1" });
  assert.deepEqual(p.Modal, { Tipo: 1, Rodoviario: { OCCs: [] } });
  assert.equal(p.ModeloDocumento, 57);
  assert.equal(p.TipoAmbiente, 2);
  assert.equal(p.TipoCte, 0);
  assert.equal(p.Cfop, 6352);
  assert.equal(p.IdentificadorInterno, "cte-1");
  const permitidos = new Set([
    "Codigo", "Lote", "Serie", "Numero", "IdentificadorInterno", "ModeloDocumento", "TipoAmbiente", "TipoCte",
    "ChaveSubstituida", "AlteraTomador", "ChavesComplementadas", "Retira", "DtEmissao", "Cfop", "NaturezaOperacao",
    "Observacao", "Modal", "Carga", "DocumentosAnteriores", "Imposto", "Servico", "Tomador", "Destinatario",
    "Remetente", "Expedidor", "Recebedor",
  ]);
  for (const k of Object.keys(p)) assert.ok(permitidos.has(k), `campo fora do contrato: ${k}`);
});

test("Complemento (1) usa ChavesComplementadas e não leva Carga; Substituto (3) usa ChaveSubstituida", () => {
  const comp = montarPayloadCteBrasilNfe(
    cteCompleto({ tipo_cte: "1", cte_referenciado_id: 9, servico: { valor_prestacao: 200 } }),
    { ambiente: 2, chaveReferenciada: CHAVE_CTE },
  );
  assert.equal(comp.TipoCte, 1);
  assert.deepEqual(comp.ChavesComplementadas, [CHAVE_CTE]);
  assert.equal(comp.Carga, undefined);
  assert.deepEqual(comp.Modal, { Tipo: 1 });
  assert.equal(comp.ChaveSubstituida, undefined);

  const sub = montarPayloadCteBrasilNfe(
    cteCompleto({ tipo_cte: "3", cte_referenciado_id: 9, ind_alt_toma: true }),
    { ambiente: 2, chaveReferenciada: CHAVE_CTE },
  );
  assert.equal(sub.ChaveSubstituida, CHAVE_CTE);
  assert.equal(sub.AlteraTomador, true);
  assert.equal(sub.ChavesComplementadas, undefined);
});

test("Imposto mantém os nomes do contrato (ICMS / IBSCBS / Difal)", () => {
  const p = montarPayloadCte(
    cteCompleto({ icms: { cst: "00", base: 1500.5, aliquota: 12, valor: 180.06 } }),
    undefined,
    { crt: 3 },
    "cte-1",
  );
  assert.deepEqual(p.Imposto.ICMS, { CST: "00", BaseCalculo: 1500.5, Aliquota: 12, Valor: 180.06 });
});

test("pendências: CT-e completo passa; incompleto lista o que falta em português", () => {
  const ok = cteCompleto();
  assert.deepEqual(pendenciasCte(ok, montarPayloadCteBrasilNfe(ok, { ambiente: 2, tomadorNome: "X" })), []);

  const incompleto = emitirCteSchema.parse({
    cliente_id: 1,
    tipo_cte: "0",
    cfop: "6352",
    natureza_operacao: "Transporte",
    dt_emissao: "2026-12-01T10:00:00-03:00",
    servico: { valor_prestacao: 100 },
    tomador: { cpf_cnpj: "12345678000195" },
  });
  const falta = pendenciasCte(incompleto, montarPayloadCteBrasilNfe(incompleto, { ambiente: 2 }));
  for (const trecho of ["nome / razão social do tomador", "remetente", "destinatário", "município de início", "município de fim", "valor total da carga", "produto predominante", "peso ou quantidade", "documento transportado"]) {
    assert.ok(falta.some((f) => f.includes(trecho)), `faltou acusar: ${trecho} (${falta.join(" | ")})`);
  }
});

test("pendências: NF em papel (modelo 1/1A) é recusada com mensagem clara", () => {
  const dto = cteCompleto({ documentos: [{ tipo: "nf", numero: "123", serie: "1" }] });
  const falta = pendenciasCte(dto, montarPayloadCteBrasilNfe(dto, { ambiente: 2, tomadorNome: "X" }));
  assert.ok(falta.some((f) => f.includes("NF modelo 1/1A")));
});
