import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  ciotComVerificador,
  codigosRetorno,
  dataAntt,
  dataHoraAntt,
  montarCancelamentoAntt,
  montarConsultaCiotAntt,
  montarConsultaFrotaAntt,
  montarConsultaTransportadorAntt,
  montarDeclaracaoAntt,
  montarEncerramentoAntt,
  montarRetificacaoAntt,
  pendenciasDeclaracaoAntt,
  respostaSucesso,
} from "../../src/services/fiscal/antt/ciotContrato.js";
import {
  GeradorIdOperacaoAntt,
  ambienteCiot,
} from "../../src/services/fiscal/antt/GeradorIdOperacaoAntt.js";

/** Lotação própria: a transportadora (certificado) é a contratada. */
function lotacao(extra = {}) {
  return {
    tipo_operacao: 1,
    cpf_cnpj_contratado: "11.222.333/0001-81",
    rntrc_contratado: "12345678",
    cpf_cnpj_contratante: "12345678000195",
    cpf_cnpj_destinatario: "98765432000198",
    valor_frete: 4500.5,
    valor_piso_minimo_frete: 4000,
    valor_vale_pedagio: 120,
    data_declaracao: "2026-12-03T09:15",
    data_inicio_viagem: "2026-12-03T00:00:00.000Z",
    data_fim_viagem: "2026-12-05T00:00:00.000Z",
    veiculos: [
      { placa: "ABC-1D23", rntrc_veiculo: "12345678", numero_eixos: 3 },
      { placa: "xyz2e34", rntrc_veiculo: "12345678", numero_eixos: 3 },
    ],
    origem_destino: {
      codigo_municipio_origem: "4106902",
      codigo_municipio_destino: "4118204",
      distancia_percorrida: 92,
    },
    dados_carga: {
      codigo_natureza_carga: "0101",
      peso_carga: 28000,
      codigo_tipo_carga: 1,
      ncm: "10059010",
    },
    inf_pagamento: [
      {
        meio_pagamento: 6,
        ind_pagamento: 0,
        chave_pix: "financeiro@transportadora.com.br",
        valor: 4500.5,
      },
    ],
    inf_indicadores_operacionais: { ind_alto_desempenho: false, ind_retorno_vazio: true },
    ...extra,
  };
}

describe("CIOT — declaração no leiaute do DCS PEF v1.2", () => {
  it("monta os campos com os nomes e formatos do manual", () => {
    const p = montarDeclaracaoAntt(lotacao(), "ABC123DEF456");
    assert.equal(p.IdOperacaoTransporte, "ABC123DEF456");
    assert.equal(p.TipoOperacao, 1);
    assert.equal(p.CpfCnpjContratado, "11222333000181");
    assert.equal(p.RNTRCContratado, "012345678", "RNTRC de 8 dígitos ganha zero (B60)");
    assert.equal(p.CpfCnpjDestinatario, "98765432000198");
    assert.equal(p.ValorFrete, 4500.5);
    assert.equal(p.DataDeclaracao, "2026-12-03T09:15:00");
    assert.equal(p.IndContingencia, false);
    assert.equal(p.JustificativaContingencia, undefined);
    assert.equal(p.DataInicioViagem, "2026-12-03", "não volta um dia por causa do fuso");
    assert.equal(p.DataFimViagem, "2026-12-05");
    assert.deepEqual(p.Veiculos[0], {
      Placa: "ABC1D23",
      RNTRCVeiculo: "012345678",
      NumeroEixos: "3",
    });
    assert.deepEqual(p.OrigemDestino, [
      {
        Origem: { CodigoMunicipioOrigem: 4106902 },
        Destino: { CodigoMunicipioDestino: 4118204 },
        DistanciaPercorrida: 92,
      },
    ]);
    assert.deepEqual(p.DadosCarga, {
      CodigoNaturezaCarga: 101,
      PesoCarga: 28000,
      CodigoTipoCarga: 1,
    });
    assert.deepEqual(p.InfIndicadoresOperacionais, {
      IndAltoDesempenho: false,
      IndRetornoVazio: true,
      ComposicaoVeicular: true,
    });
  });

  it("não envia campos que não existem no leiaute da ANTT", () => {
    const p = montarDeclaracaoAntt(lotacao(), "X");
    for (const campo of ["ValorPisoMinimoFrete", "ValorValePedagio", "Retencoes"]) {
      assert.equal(campo in p, false, campo);
    }
    assert.equal("NCM" in p.DadosCarga, false);
    assert.equal("Valor" in p.InfPagamento[0], false);
  });

  it("pagamento PIX à vista: só os campos do PIX (B99) e creditado padrão = contratado", () => {
    const [pg] = montarDeclaracaoAntt(lotacao(), "X").InfPagamento;
    assert.deepEqual(pg, {
      TipoPagamento: 6,
      CpfCnpjCreditado: "11222333000181",
      IndPagamento: 0,
      ChavePix: "financeiro@transportadora.com.br",
    });
  });

  it("pagamento em conta a prazo: banco, agência, conta e parcela", () => {
    const dto = lotacao({
      inf_pagamento: [
        {
          meio_pagamento: 2,
          ind_pagamento: 1,
          codigo_banco: "341",
          numero_agencia: "0001",
          numero_conta: "12345-6",
          numero_parcela: 1,
          data_vencimento: "2027-01-10",
          valor: 4500.5,
        },
      ],
    });
    const [pg] = montarDeclaracaoAntt(dto, "X").InfPagamento;
    assert.deepEqual(pg, {
      TipoPagamento: 2,
      CpfCnpjCreditado: "11222333000181",
      IndPagamento: 1,
      CodigoInstituicaoFinanceira: "341",
      NumeroConta: "12345-6",
      NumeroAgencia: "0001",
      NumeroParcela: 1,
      DataVencimento: "2027-01-10",
      ValorParcela: 4500.5,
    });
  });

  it("contrato antigo (tipo_pagamento 2 = a prazo) vira IndPagamento 1", () => {
    const dto = lotacao({
      inf_pagamento: [{ tipo_pagamento: 2, meio_pagamento: 5, valor: 10, data_vencimento: "2027-01-01" }],
    });
    assert.equal(montarDeclaracaoAntt(dto, "X").InfPagamento[0].IndPagamento, 1);
  });

  it("CEP tem prioridade sobre município, igual nos dois lados (B111)", () => {
    const dto = lotacao({
      origem_destino: {
        codigo_municipio_origem: "4106902",
        codigo_municipio_destino: "4106902",
        cep_origem: "80010-000",
        cep_destino: "81200-000",
        distancia_percorrida: 12,
      },
    });
    const [od] = montarDeclaracaoAntt(dto, "X").OrigemDestino;
    assert.deepEqual(od.Origem, { CepOrigem: "80010000" });
    assert.deepEqual(od.Destino, { CepDestino: "81200000" });
  });

  it("contingência leva a justificativa", () => {
    const p = montarDeclaracaoAntt(
      lotacao({ ind_contingencia: true, justificativa_contingencia: "ANTT fora do ar" }),
      "X",
    );
    assert.equal(p.IndContingencia, true);
    assert.equal(p.JustificativaContingencia, "ANTT fora do ar");
  });

  it("fracionada leva contratantes da carga e não leva indicadores", () => {
    const p = montarDeclaracaoAntt(
      lotacao({
        tipo_operacao: 2,
        dados_carga: {
          codigo_natureza_carga: "1",
          peso_carga: 500,
          codigo_tipo_carga: 5,
          contratantes_carga_frac: ["11.111.111/0001-11", "22222222000122"],
        },
      }),
      "X",
    );
    assert.deepEqual(p.DadosCarga.ContratantesCargFrac, ["11111111000111", "22222222000122"]);
    assert.equal(p.InfIndicadoresOperacionais, undefined);
  });

  it("TAC-Agregado não leva destinatário nem data de início (B56)", () => {
    const p = montarDeclaracaoAntt(lotacao({ tipo_operacao: 3 }), "X");
    assert.equal(p.CpfCnpjDestinatario, undefined);
    assert.equal(p.DataInicioViagem, undefined);
    assert.equal(p.OrigemDestino, undefined);
  });
});

describe("CIOT — pendências para declarar direto na ANTT", () => {
  const cert = "11222333000181";

  it("lotação completa não tem pendência", () => {
    assert.deepEqual(pendenciasDeclaracaoAntt(lotacao(), { cnpjCertificado: cert }), []);
  });

  it("contratado diferente do certificado (autônomo) precisa de instituição de pagamento", () => {
    const p = pendenciasDeclaracaoAntt(
      lotacao({ cpf_cnpj_contratado: "12345678909" }),
      { cnpjCertificado: cert },
    );
    assert.ok(p.some((m) => m.includes("instituição de pagamento")));
  });

  it("TAC-Agregado não sai pela API da ANTT", () => {
    const p = pendenciasDeclaracaoAntt(lotacao({ tipo_operacao: 3 }), { cnpjCertificado: cert });
    assert.ok(p.some((m) => m.includes("TAC-Agregado")));
  });

  it("cartão pré-pago, conta sem banco e PIX sem chave", () => {
    const p = pendenciasDeclaracaoAntt(
      lotacao({
        inf_pagamento: [
          { meio_pagamento: 1, valor: 1, codigo_banco: "1", numero_conta: "2" },
          { meio_pagamento: 2, valor: 1 },
          { meio_pagamento: 6, valor: 1 },
        ],
      }),
      { cnpjCertificado: cert },
    );
    assert.ok(p.some((m) => m.includes("B118")));
    assert.ok(p.some((m) => m.includes("banco e conta")));
    assert.ok(p.some((m) => m.includes("agência")));
    assert.ok(p.some((m) => m.includes("chave PIX")));
  });

  it("origem igual ao destino e distância ausente", () => {
    const p = pendenciasDeclaracaoAntt(
      lotacao({
        origem_destino: { codigo_municipio_origem: "4106902", codigo_municipio_destino: "4106902" },
      }),
      { cnpjCertificado: cert },
    );
    assert.ok(p.some((m) => m.includes("não podem ser iguais")));
    assert.ok(p.some((m) => m.includes("distância")));
  });

  it("eixos fora da faixa e mais de 5 veículos", () => {
    const v = (eixos) => ({ placa: "AAA1A11", rntrc_veiculo: "1", numero_eixos: eixos });
    const p = pendenciasDeclaracaoAntt(
      lotacao({ veiculos: [v(1), v(5), v(2), v(2), v(2), v(2)] }),
      { cnpjCertificado: cert },
    );
    assert.ok(p.some((m) => m.includes("B49")));
    assert.ok(p.some((m) => m.includes("trator deve ter de 2 a 4")));
    assert.ok(p.some((m) => m.includes("implemento deve ter de 1 a 4")));
  });
});

describe("CIOT — demais serviços", () => {
  const ciot = { codigo_identificacao_operacao: "ABC123DEF456", codigo_verificador: "1234" };

  it("cancelamento usa CIOT com verificador e MotivoCancelamento", () => {
    assert.deepEqual(montarCancelamentoAntt(ciot, "Viagem desmarcada pelo cliente"), {
      CodigoIdentificacaoOperacao: "ABC123DEF4561234",
      MotivoCancelamento: "Viagem desmarcada pelo cliente",
    });
  });

  it("encerramento de lotação leva o peso; TAC-Agregado leva as viagens", () => {
    const lot = montarEncerramentoAntt(ciot, { tipo_operacao: 1, dados_carga: { peso_carga: 28000 } });
    assert.equal(lot.CodigoIdentificacaoOperacao, "ABC123DEF4561234");
    assert.equal(lot.PesoCarga, 28000);
    assert.equal(lot.OrigemDestino, undefined);

    const tac = montarEncerramentoAntt(ciot, { tipo_operacao: 3 }, {
      viagens: [
        {
          codigo_municipio_origem: "4106902",
          codigo_municipio_destino: "4118204",
          distancia_percorrida: 92,
          qtd_viagens: 4,
        },
      ],
    });
    assert.equal(tac.PesoCarga, undefined);
    assert.deepEqual(tac.OrigemDestino[0], {
      Origem: { CodigoMunicipioOrigem: 4106902 },
      Destino: { CodigoMunicipioDestino: 4118204 },
      DistanciaPercorrida: 92,
      QtdViagens: 4,
    });

    const frac = montarEncerramentoAntt(ciot, { tipo_operacao: 2 });
    assert.deepEqual(Object.keys(frac), ["CodigoIdentificacaoOperacao"], "sem dados de viagem (B44)");
  });

  it("retificação de TAC-Agregado leva data fim e valor", () => {
    const r = montarRetificacaoAntt(ciot, { tipo_operacao: 3 }, {
      valor_frete: 5000,
      data_fim_viagem: "2026-12-20",
    });
    assert.deepEqual(r, {
      CodigoIdentificacaoOperacao: "ABC123DEF4561234",
      ValorFrete: 5000,
      DataFimViagem: "2026-12-20",
    });
  });

  it("consultas usam os nomes do manual", () => {
    assert.deepEqual(
      montarConsultaTransportadorAntt({ cnpjInteressado: "11222333000181", cpfCnpj: "123.456.789-09", rntrc: "12345678" }),
      { CpfCnpjInteressado: "11222333000181", CpfCnpjTransportador: "12345678909", RNTRCTransportador: "012345678" },
    );
    assert.deepEqual(
      montarConsultaFrotaAntt({ cnpjInteressado: "1", cpfCnpj: "2", rntrc: "123456789", placas: ["abc-1d23"] }).Placas,
      ["ABC1D23"],
    );
    assert.deepEqual(montarConsultaCiotAntt(ciot, 2026), {
      CodigoIdentificacaoOperacao: "ABC123DEF456",
      AnoDeclaracao: 2026,
    });
  });

  it("códigos de retorno em texto ou lista", () => {
    assert.equal(respostaSucesso({ Codigo: "110" }), true);
    assert.equal(respostaSucesso({ Codigo: 110 }), true);
    assert.equal(respostaSucesso({ Codigo: ["111"] }, "111"), true);
    assert.equal(respostaSucesso({ Codigo: "207" }), false);
    assert.deepEqual(codigosRetorno({}), []);
    assert.equal(ciotComVerificador("A", null), "A");
  });

  it("datas no formato do manual", () => {
    assert.equal(dataAntt("2026-12-03"), "2026-12-03");
    assert.equal(dataHoraAntt("2026-12-03T12:00:00.000Z"), "2026-12-03T09:00:00");
  });
});

describe("CIOT — código da operação pelo helper da DLL oficial", () => {
  const origFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = origFetch;
    delete process.env.FISCAL_CIOT_HELPER_URL;
    delete process.env.FISCAL_CIOT_HELPER_TOKEN;
    delete process.env.FISCAL_CIOT_URL;
  });

  it("sem configuração, recusa com 503 e mensagem clara", async () => {
    await assert.rejects(
      () => GeradorIdOperacaoAntt.gerar("11222333000181"),
      (e) => e.statusCode === 503 && /FISCAL_CIOT_HELPER_URL/.test(e.message),
    );
  });

  it("chama o helper com Bearer, CNPJ só com dígitos e o ambiente da declaração", async () => {
    process.env.FISCAL_CIOT_HELPER_URL = "http://ciot-helper:8080/";
    process.env.FISCAL_CIOT_HELPER_TOKEN = "segredo-interno";
    process.env.FISCAL_CIOT_URL = "https://appservices-hml.antt.gov.br/pefServices/api";
    const chamadas = [];
    globalThis.fetch = async (url, init) => {
      chamadas.push({ url, init });
      return new Response(JSON.stringify({ idOperacao: "560000659352" }), { status: 200 });
    };
    assert.equal(await GeradorIdOperacaoAntt.gerar("11.222.333/0001-81"), "560000659352");
    assert.equal(chamadas[0].url, "http://ciot-helper:8080/ciot/id");
    assert.equal(chamadas[0].init.headers.Authorization, "Bearer segredo-interno");
    assert.deepEqual(JSON.parse(chamadas[0].init.body), {
      cnpj: "11222333000181",
      ambiente: "homologacao",
    });
  });

  it("resposta sem 12 dígitos, token recusado ou ambiente trocado viram 503", async () => {
    process.env.FISCAL_CIOT_HELPER_URL = "http://ciot-helper:8080";
    process.env.FISCAL_CIOT_HELPER_TOKEN = "x";
    const casos = [
      [200, { idOperacao: "ERRO: falhou" }, /código da operação/],
      [401, { erro: "Não autorizado." }, /FISCAL_CIOT_HELPER_TOKEN/],
      [409, { erro: "outro ambiente" }, /CIOT_AMBIENTE/],
      [502, { erro: "Falha ao gerar o código da operação na ANTT.", detalhe: "HTTP 500" }, /HTTP 500/],
    ];
    for (const [status, body, re] of casos) {
      globalThis.fetch = async () => new Response(JSON.stringify(body), { status });
      await assert.rejects(
        () => GeradorIdOperacaoAntt.gerar("11222333000181"),
        (e) => e.statusCode === 503 && re.test(e.message),
      );
    }
  });

  it("ambiente vem da base da API PEF", () => {
    assert.equal(ambienteCiot("https://appservices-hml.antt.gov.br/pefServices/api"), "homologacao");
    assert.equal(ambienteCiot("https://appservices.antt.gov.br/pefServices/api"), "producao");
    assert.equal(ambienteCiot(""), null);
  });
});
