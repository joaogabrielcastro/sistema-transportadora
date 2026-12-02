/**
 * Mensagens do CIOT no formato do contrato oficial da ANTT:
 * "Documento de Contrato de Serviço — Pagamento Eletrônico de Frete (PEF)",
 * DCS PEF v1.2 (SUROC/ANTT, 18/05/2026).
 *
 * Funções puras (sem banco, sem rede): recebem o DTO do contrato de frete e
 * devolvem o JSON de cada serviço. Os nomes de campo seguem a tabela de
 * leiaute do manual; quando o exemplo JSON do manual diverge da tabela, a
 * tabela vale e a divergência fica comentada para conferir na homologação.
 */

/** Códigos de sucesso do manual ("Manutenção realizada com sucesso"). */
export const CODIGO_DADOS_INSERIDOS = "110";
export const CODIGO_CONSULTA_OK = "111";

/** TipoPagamento (campo 16.1). */
export const MEIO_PAGAMENTO = Object.freeze({
  CARTAO_IP: 1,
  CONTA_CORRENTE: 2,
  CONTA_POUPANCA: 3,
  CONTA_PAGAMENTO: 4,
  OUTROS: 5,
  PIX: 6,
});

const MEIOS_COM_CONTA = new Set([1, 2, 3, 4]);
const MEIOS_COM_AGENCIA = new Set([2, 3, 4]);

function digitos(v) {
  return String(v ?? "").replace(/\D/g, "");
}

function vazio(v) {
  return v == null || String(v).trim() === "";
}

function texto(v) {
  return vazio(v) ? undefined : String(v).trim();
}

function numero(v) {
  if (vazio(v)) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

/** RNTRC com 9 dígitos (regra B60: 8 dígitos ganham zero à esquerda). */
export function rntrcAntt(v) {
  const d = digitos(v);
  if (!d) return undefined;
  return d.length === 8 ? `0${d}` : d;
}

/** Placa sem hífen; "XXXXXXX" só para implemento sem emplacamento (B4). */
export function placaAntt(v) {
  return String(v ?? "")
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase();
}

const TZ_BR = "America/Sao_Paulo";

function partesDataBr(valor) {
  const d = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(d.getTime())) return null;
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ_BR,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
  const hora = p.hour === "24" ? "00" : p.hour;
  return { data: `${p.year}-${p.month}-${p.day}`, hora: `${hora}:${p.minute}:${p.second}` };
}

/**
 * Data/hora no formato do manual: yyyy-MM-ddTHH:mm:ss, no horário de
 * Brasília. Texto sem fuso ("2026-12-03T14:30") já é hora local: só ajusta
 * o formato. Instantes (Date, ou texto com Z/offset) são convertidos.
 */
export function dataHoraAntt(valor) {
  if (vazio(valor)) return undefined;
  if (!(valor instanceof Date)) {
    const s = String(valor).trim();
    const local = s.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (local) return `${local[1]}T${local[2]}:${local[3]}:${local[4] ?? "00"}`;
  }
  const p = partesDataBr(valor);
  return p ? `${p.data}T${p.hora}` : undefined;
}

/**
 * Data no formato do manual: yyyy-MM-dd. Usa a data como foi digitada: as
 * datas de viagem são gravadas à meia-noite UTC e não podem "voltar um dia"
 * ao converter para Brasília.
 */
export function dataAntt(valor) {
  if (vazio(valor)) return undefined;
  if (valor instanceof Date) {
    return Number.isNaN(valor.getTime()) ? undefined : valor.toISOString().slice(0, 10);
  }
  const s = String(valor).trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const p = partesDataBr(s);
  return p ? p.data : undefined;
}

/** CIOT com código verificador (16 posições: 12 do CIOT + 4 do verificador). */
export function ciotComVerificador(codigo, verificador) {
  const c = String(codigo ?? "").trim();
  const v = String(verificador ?? "").trim();
  if (!c) return undefined;
  return v ? `${c}${v}` : c;
}

/** Códigos de retorno vêm como string ou array de strings. */
export function codigosRetorno(resposta) {
  const c = resposta?.Codigo;
  if (c == null) return [];
  return (Array.isArray(c) ? c : [c]).map((x) => String(x).trim());
}

export function mensagensRetorno(resposta) {
  const m = resposta?.Mensagem;
  if (m == null) return [];
  return (Array.isArray(m) ? m : [m]).map((x) => String(x));
}

export function respostaSucesso(resposta, esperado = CODIGO_DADOS_INSERIDOS) {
  return codigosRetorno(resposta).includes(String(esperado));
}

/**
 * Par origem/destino (itens 14.1 e 14.2). Usa o tipo de localização mais
 * específico informado (LatLong → CEP → município), o mesmo para origem e
 * destino (regra B111).
 */
export function localizacaoPar(od = {}) {
  const tem = (a, b) => !vazio(a) && !vazio(b);
  if (
    tem(od.latitude_origem, od.longitude_origem) &&
    tem(od.latitude_destino, od.longitude_destino)
  ) {
    return {
      Origem: {
        LatitudeOrigem: numero(od.latitude_origem),
        LongitudeOrigem: numero(od.longitude_origem),
      },
      Destino: {
        LatitudeDestino: numero(od.latitude_destino),
        LongitudeDestino: numero(od.longitude_destino),
      },
    };
  }
  if (!vazio(od.cep_origem) && !vazio(od.cep_destino)) {
    return {
      Origem: { CepOrigem: digitos(od.cep_origem) },
      Destino: { CepDestino: digitos(od.cep_destino) },
    };
  }
  return {
    Origem: { CodigoMunicipioOrigem: numero(digitos(od.codigo_municipio_origem)) },
    Destino: { CodigoMunicipioDestino: numero(digitos(od.codigo_municipio_destino)) },
  };
}

/** Item de InfPagamento (16.x). Campos fora do meio escolhido não vão (B99). */
export function montarInfPagamento(p, dto) {
  const meio = numero(p.meio_pagamento) ?? numero(p.tipo_pagamento_antt);
  // Legado: tipo_pagamento 0/1/2 era "antecipado / à vista / a prazo".
  const ind =
    numero(p.ind_pagamento) ?? (Number(p.tipo_pagamento) === 2 ? 1 : 0);
  const item = {
    TipoPagamento: meio,
    CpfCnpjCreditado: digitos(p.cpf_cnpj_creditado) || digitos(dto.cpf_cnpj_contratado),
    IndPagamento: ind,
  };
  if (MEIOS_COM_CONTA.has(meio)) {
    item.CodigoInstituicaoFinanceira = texto(digitos(p.codigo_banco));
    item.NumeroConta = texto(p.numero_conta);
  }
  if (MEIOS_COM_AGENCIA.has(meio)) {
    item.NumeroAgencia = texto(p.numero_agencia);
  }
  if (meio === MEIO_PAGAMENTO.PIX) {
    item.ChavePix = texto(p.chave_pix);
    item.IdentificadorPix = texto(p.identificador_pix);
  }
  if (!vazio(p.codigo_pagamento)) item.CodigoPagamento = texto(p.codigo_pagamento);
  if (ind === 1) {
    item.NumeroParcela = numero(p.numero_parcela) ?? 1;
    item.DataVencimento = dataAntt(p.data_vencimento);
    item.ValorParcela = numero(p.valor);
  }
  return item;
}

/** Declaração da Operação de Transporte (serviço 03). */
export function montarDeclaracaoAntt(dto, idOperacaoTransporte) {
  const tipo = Number(dto.tipo_operacao);
  const contingencia = Boolean(dto.ind_contingencia);
  const od = dto.origem_destino;
  const carga = dto.dados_carga;
  const ind = dto.inf_indicadores_operacionais ?? {};
  const veiculos = Array.isArray(dto.veiculos) ? dto.veiculos : [];

  const payload = {
    IdOperacaoTransporte: idOperacaoTransporte,
    TipoOperacao: tipo,
    CpfCnpjContratado: digitos(dto.cpf_cnpj_contratado),
    RNTRCContratado: rntrcAntt(dto.rntrc_contratado),
    CpfCnpjContratante: digitos(dto.cpf_cnpj_contratante),
    RNTRCContratante: rntrcAntt(dto.rntrc_contratante),
    // Não vai para TAC-Agregado (campo 7).
    CpfCnpjDestinatario:
      tipo === 3 ? undefined : texto(digitos(dto.cpf_cnpj_destinatario)),
    ValorFrete: numero(dto.valor_frete),
    DataDeclaracao: dataHoraAntt(dto.data_declaracao ?? new Date()),
    IndContingencia: contingencia,
    JustificativaContingencia: contingencia
      ? texto(dto.justificativa_contingencia)
      : undefined,
    // TAC-Agregado: a ANTT usa a data da declaração (regra B56).
    DataInicioViagem: tipo === 3 ? undefined : dataAntt(dto.data_inicio_viagem),
    DataFimViagem: dataAntt(dto.data_fim_viagem),
    // Tabela do manual: RNTRCVeiculo (o exemplo JSON escreve "RNTRC").
    Veiculos: veiculos.map((v) => ({
      Placa: placaAntt(v.placa),
      RNTRCVeiculo: rntrcAntt(v.rntrc_veiculo),
      NumeroEixos: String(v.numero_eixos ?? "").trim(),
    })),
    InfPagamento: (dto.inf_pagamento ?? []).map((p) => montarInfPagamento(p, dto)),
  };

  if (tipo === 1 || tipo === 2) {
    if (od) {
      payload.OrigemDestino = [
        {
          ...localizacaoPar(od),
          DistanciaPercorrida: numero(od.distancia_percorrida),
        },
      ];
    }
    if (carga) {
      payload.DadosCarga = {
        CodigoNaturezaCarga: numero(digitos(carga.codigo_natureza_carga)),
        PesoCarga: numero(carga.peso_carga),
        CodigoTipoCarga: numero(carga.codigo_tipo_carga),
        ContratantesCargFrac:
          tipo === 2 && Array.isArray(carga.contratantes_carga_frac)
            ? carga.contratantes_carga_frac.map(digitos).filter(Boolean)
            : undefined,
      };
    }
  }

  if (tipo === 1) {
    payload.InfIndicadoresOperacionais = {
      IndAltoDesempenho: Boolean(ind.ind_alto_desempenho),
      IndRetornoVazio: Boolean(ind.ind_retorno_vazio),
      ComposicaoVeicular:
        ind.composicao_veicular != null
          ? Boolean(ind.composicao_veicular)
          : veiculos.length > 1,
    };
  }

  return compactar(payload);
}

/** Cancelamento (serviço 04). */
export function montarCancelamentoAntt(ciot, motivo) {
  return compactar({
    CodigoIdentificacaoOperacao: ciotComVerificador(
      ciot.codigo_identificacao_operacao,
      ciot.codigo_verificador,
    ),
    MotivoCancelamento: texto(motivo),
  });
}

/**
 * Encerramento (serviço 06).
 * - Lotação: PesoCarga obrigatório (B65). A tabela do manual chama o campo de
 *   PesoCarga; o exemplo JSON usa DadosCarga.PesoTotalCarga. Os dois vão até
 *   a homologação confirmar qual a ANTT lê.
 * - TAC-Agregado: OrigemDestino com distância e quantidade de viagens (B43).
 * - Demais tipos: sem dados de viagem (B44).
 */
export function montarEncerramentoAntt(ciot, contrato, extras = {}) {
  const tipo = Number(contrato.tipo_operacao);
  const payload = {
    CodigoIdentificacaoOperacao: ciotComVerificador(
      ciot.codigo_identificacao_operacao,
      ciot.codigo_verificador,
    ),
  };
  if (tipo === 1) {
    const peso = numero(extras.peso_carga) ?? numero(contrato.dados_carga?.peso_carga);
    payload.PesoCarga = peso;
    payload.DadosCarga = { PesoTotalCarga: peso };
  }
  if (tipo === 3 && Array.isArray(extras.viagens)) {
    payload.OrigemDestino = extras.viagens.map((v) => ({
      ...localizacaoPar(v),
      DistanciaPercorrida: numero(v.distancia_percorrida),
      QtdViagens: numero(v.qtd_viagens),
    }));
  }
  return compactar(payload);
}

/** Retificação (serviço 05). Não existe para carga lotação (B121). */
export function montarRetificacaoAntt(ciot, contrato, dados = {}) {
  const tipo = Number(contrato.tipo_operacao);
  const payload = {
    CodigoIdentificacaoOperacao: ciotComVerificador(
      ciot.codigo_identificacao_operacao,
      ciot.codigo_verificador,
    ),
    ValorFrete: numero(dados.valor_frete),
  };
  if (tipo === 3) {
    payload.DataFimViagem = dataAntt(dados.data_fim_viagem);
    if (dados.origem_destino) payload.OrigemDestino = [localizacaoPar(dados.origem_destino)];
  }
  if (tipo === 2 && dados.dados_carga) {
    payload.DadosCarga = {
      CodigoNaturezaCarga: numero(digitos(dados.dados_carga.codigo_natureza_carga)),
      PesoCarga: numero(dados.dados_carga.peso_carga),
      CodigoTipoCarga: numero(dados.dados_carga.codigo_tipo_carga),
    };
  }
  return compactar(payload);
}

export function montarConsultaTransportadorAntt({ cnpjInteressado, cpfCnpj, rntrc }) {
  return {
    CpfCnpjInteressado: digitos(cnpjInteressado),
    CpfCnpjTransportador: digitos(cpfCnpj),
    RNTRCTransportador: rntrcAntt(rntrc),
  };
}

export function montarConsultaFrotaAntt({ cnpjInteressado, cpfCnpj, rntrc, placas }) {
  return {
    ...montarConsultaTransportadorAntt({ cnpjInteressado, cpfCnpj, rntrc }),
    Placas: (placas ?? []).map(placaAntt).filter(Boolean),
  };
}

export function montarConsultaCiotAntt(ciot, anoDeclaracao) {
  return compactar({
    CodigoIdentificacaoOperacao: String(ciot.codigo_identificacao_operacao ?? "").trim(),
    AnoDeclaracao: numero(anoDeclaracao),
  });
}

/**
 * O que impede a declaração pela API da ANTT (transportadora emitindo
 * direto, sem instituição de pagamento). Devolve mensagens em português;
 * vazio = pode enviar. As regras citadas são do DCS PEF v1.2.
 */
export function pendenciasDeclaracaoAntt(dto, { cnpjCertificado } = {}) {
  const p = [];
  const tipo = Number(dto.tipo_operacao);
  const cert = digitos(cnpjCertificado);

  if (tipo === 3) {
    p.push(
      "TAC-Agregado exige contratado autônomo (TAC): esse CIOT só sai por uma instituição de pagamento, não pela API da ANTT.",
    );
  }
  if (cert && digitos(dto.cpf_cnpj_contratado) !== cert) {
    p.push(
      "Pela API da ANTT a transportadora só declara as operações que ela mesma faz: o contratado precisa ser o CNPJ do certificado. Para autônomos, use uma instituição de pagamento.",
    );
  }
  if (Boolean(dto.ind_contingencia) && vazio(dto.justificativa_contingencia)) {
    p.push("Informe a justificativa da contingência.");
  }

  const veiculos = Array.isArray(dto.veiculos) ? dto.veiculos : [];
  if (veiculos.length < 1 || veiculos.length > 5) {
    p.push("Informe de 1 a 5 veículos (regra B49).");
  }
  veiculos.forEach((v, i) => {
    const eixos = Number(v.numero_eixos);
    const [min, max] = i === 0 ? [2, 4] : [1, 4];
    if (!(eixos >= min && eixos <= max)) {
      p.push(
        i === 0
          ? `Veículo ${placaAntt(v.placa) || 1}: o veículo trator deve ter de 2 a 4 eixos.`
          : `Veículo ${placaAntt(v.placa) || i + 1}: o implemento deve ter de 1 a 4 eixos.`,
      );
    }
  });

  if (tipo === 1 || tipo === 2) {
    const od = dto.origem_destino;
    if (!od) {
      p.push("Informe origem e destino.");
    } else {
      const par = localizacaoPar(od);
      const valoresO = Object.values(par.Origem);
      const valoresD = Object.values(par.Destino);
      const o = JSON.stringify(valoresO);
      const d = JSON.stringify(valoresD);
      if ([...valoresO, ...valoresD].some((x) => x == null)) {
        p.push("Informe o município (IBGE), o CEP ou as coordenadas de origem e destino.");
      } else if (o === d) {
        p.push(
          "Origem e destino não podem ser iguais. No mesmo município, informe CEP ou coordenadas (regras B124 a B126).",
        );
      }
      if (!(Number(od.distancia_percorrida) > 0)) {
        p.push("Informe a distância percorrida em km.");
      }
    }
  }

  const pagamentos = Array.isArray(dto.inf_pagamento) ? dto.inf_pagamento : [];
  if (!pagamentos.length) p.push("Informe ao menos um pagamento.");
  pagamentos.forEach((pg, i) => {
    const n = pagamentos.length > 1 ? ` ${i + 1}` : "";
    const meio = numero(pg.meio_pagamento) ?? numero(pg.tipo_pagamento_antt);
    if (!meio || meio < 1 || meio > 6) {
      p.push(`Pagamento${n}: escolha o meio (conta, PIX ou outros).`);
      return;
    }
    if (meio === MEIO_PAGAMENTO.CARTAO_IP) {
      p.push(
        `Pagamento${n}: cartão pré-pago só é aceito quando o CIOT sai por instituição de pagamento (regra B118).`,
      );
    }
    if (MEIOS_COM_CONTA.has(meio) && (vazio(pg.codigo_banco) || vazio(pg.numero_conta))) {
      p.push(`Pagamento${n}: informe banco e conta.`);
    }
    if (MEIOS_COM_AGENCIA.has(meio) && vazio(pg.numero_agencia)) {
      p.push(`Pagamento${n}: informe a agência.`);
    }
    if (meio === MEIO_PAGAMENTO.PIX && vazio(pg.chave_pix)) {
      p.push(`Pagamento${n}: informe a chave PIX.`);
    }
    const ind = numero(pg.ind_pagamento) ?? (Number(pg.tipo_pagamento) === 2 ? 1 : 0);
    if (ind === 1 && (vazio(pg.data_vencimento) || !(Number(pg.valor) > 0))) {
      p.push(`Pagamento${n}: parcela a prazo precisa de vencimento e valor.`);
    }
  });

  return p;
}

/** Remove chaves undefined (recursivo), mantendo false, 0 e arrays. */
export function compactar(obj) {
  if (Array.isArray(obj)) return obj.map(compactar);
  if (obj && typeof obj === "object" && !(obj instanceof Date)) {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v === undefined) continue;
      out[k] = compactar(v);
    }
    return out;
  }
  return obj;
}
