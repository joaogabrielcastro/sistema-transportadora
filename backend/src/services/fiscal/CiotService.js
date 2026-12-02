import prisma from "../../lib/prisma.js";
import { logger } from "../../utils/logger.js";
import { config } from "../../config/index.js";
import {
  consultarFrotaTransportadorSchema,
  consultarSituacaoTransportadorSchema,
  contratoFreteSchema,
  encerrarCiotSchema,
  retificarCiotSchema,
} from "../../schemas/fiscalSchema.js";
import { somenteDigitos } from "../../utils/fiscalDocs.js";
import { GeradorIdOperacaoAntt } from "./antt/GeradorIdOperacaoAntt.js";
import {
  CODIGO_CONSULTA_OK,
  mensagensRetorno,
  montarCancelamentoAntt,
  montarConsultaCiotAntt,
  montarConsultaFrotaAntt,
  montarConsultaTransportadorAntt,
  montarEncerramentoAntt,
  montarRetificacaoAntt,
  pendenciasDeclaracaoAntt,
  respostaSucesso,
  codigosRetorno,
} from "./antt/ciotContrato.js";
import { CiotProviderClient } from "./CiotProviderClient.js";
import {
  findOwnedOr404,
  resolveEmpresaCertificado,
} from "./fiscalShared.js";
import { incertezaDeComunicacao } from "./fiscalStatus.js";
import { resultadoSimulacaoDocumento } from "./fiscalSimulacao.js";
import {
  ContratoFreteService,
  dtoFromContrato,
} from "./ContratoFreteService.js";
import {
  calcularRetencoes,
  janelaCancelamentoHoras,
  montarPayloadDeclaracao,
  resolverCategoriaOperacao,
  retencoesDoContrato,
  verificarPisoMinimoFrete,
} from "./ciotDeclaracao.js";
import {
  carregarCiotDoContrato,
  CIOT_STATUS,
  CONTRATO_STATUS,
  nomeProvedorCiot,
  serializeContrato,
} from "./ciotOperacao.js";

export {
  calcularRetencoes,
  colunasRntrcSnapshot,
  janelaCancelamentoHoras,
  montarRetencoesPayload,
  resolverCategoriaOperacao,
  verificarPisoMinimoFrete,
} from "./ciotDeclaracao.js";

function badRequest(message, extra) {
  const err = new Error(message);
  err.statusCode = 400;
  if (extra) err.details = extra;
  return err;
}

/** Rejeição da ANTT com código e mensagem legíveis. */
function rejeicaoAntt(acao, resposta) {
  const codigos = codigosRetorno(resposta);
  const mensagens = mensagensRetorno(resposta);
  return badRequest(
    `A ANTT recusou ${acao}${mensagens.length ? `: ${mensagens.join(" ")}` : ""}`,
    { codigo: codigos.join(", ") || null, mensagem: mensagens.join(" ") || null },
  );
}

/** Integração direta com a ANTT (ETC emitindo o próprio CIOT). */
function provedorEhAntt() {
  return nomeProvedorCiot() === "antt";
}

function exigirSemPendenciasAntt(dto, cnpjCertificado) {
  if (!provedorEhAntt()) return;
  const pendencias = pendenciasDeclaracaoAntt(dto, { cnpjCertificado });
  if (pendencias.length) {
    throw badRequest(
      `CIOT não pode ser declarado na ANTT: ${pendencias.join(" ")}`,
      { pendencias },
    );
  }
}

function validarCnpjCertificado(cnpjEmpresa, contratado, contratante) {
  const cert = somenteDigitos(cnpjEmpresa);
  if (
    cert !== somenteDigitos(contratado) &&
    cert !== somenteDigitos(contratante)
  ) {
    throw badRequest(
      "O CNPJ da empresa fiscal (certificado usado na conexão) precisa ser o contratado ou o contratante da operação",
    );
  }
}

function dtoProntoParaRegistro(contrato, extras = {}) {
  const dto = contratoFreteSchema.parse({
    ...dtoFromContrato(contrato),
    data_declaracao:
      extras.data_declaracao || new Date().toISOString(),
    ...extras,
  });
  verificarPisoMinimoFrete(dto);
  return dto;
}

async function resolverContratoParaCiot(tenantId, id) {
  const numId = Number(id);
  if (!Number.isInteger(numId) || numId <= 0) {
    const err = new Error("Contrato de frete não encontrado");
    err.statusCode = 404;
    throw err;
  }
  const contrato = await prisma.fiscal_contratos_frete.findFirst({
    where: { id: numId, tenant_id: Number(tenantId) },
  });
  if (contrato) {
    const ciot = await carregarCiotDoContrato(tenantId, contrato.id);
    return { contrato, ciot };
  }
  const ciot = await prisma.fiscal_ciots.findFirst({
    where: { id: numId, tenant_id: Number(tenantId) },
  });
  if (!ciot) {
    const err = new Error("Contrato de frete não encontrado");
    err.statusCode = 404;
    throw err;
  }
  const pai = await findOwnedOr404(
    "fiscal_contratos_frete",
    ciot.contrato_frete_id,
    tenantId,
    "Contrato de frete",
  );
  return { contrato: pai, ciot };
}

export class CiotService {
  static list(tenantId, opts) {
    return ContratoFreteService.list(tenantId, opts);
  }

  static getById(tenantId, id) {
    return ContratoFreteService.getByIdOuCiot(tenantId, id);
  }

  static async simular(tenantId, body) {
    const contratoId =
      body?.contrato_frete_id != null && body.contrato_frete_id !== ""
        ? Number(body.contrato_frete_id)
        : body?.id != null && body.id !== ""
          ? Number(body.id)
          : null;

    let dto;
    let empresa;
    let retencoes;
    if (Number.isInteger(contratoId) && contratoId > 0) {
      const contrato = await findOwnedOr404(
        "fiscal_contratos_frete",
        contratoId,
        tenantId,
        "Contrato de frete",
      );
      empresa = await findOwnedOr404(
        "fiscal_empresas",
        contrato.fiscal_empresa_id,
        tenantId,
        "Empresa fiscal",
      );
      dto = dtoProntoParaRegistro(contrato, {
        data_declaracao: body?.data_declaracao,
      });
      retencoes = retencoesDoContrato(contrato);
    } else {
      dto = contratoFreteSchema.parse(body);
      empresa = await findOwnedOr404(
        "fiscal_empresas",
        dto.fiscal_empresa_id,
        tenantId,
        "Empresa fiscal",
      );
      validarCnpjCertificado(
        empresa.cnpj,
        dto.cpf_cnpj_contratado,
        dto.cpf_cnpj_contratante,
      );
      verificarPisoMinimoFrete(dto);
      retencoes = calcularRetencoes(dto, {
        inssAliquota: config.fiscal.retencaoInssAliquota,
        sestSenatAliquota: config.fiscal.retencaoSestSenatAliquota,
      });
    }

    const payload = montarPayloadDeclaracao(
      dto,
      "CIOT-SIMULACAO",
      retencoes,
    );
    logger.info("CIOT simulado — não transmitido à ANTT", { tenantId });
    return resultadoSimulacaoDocumento({
      tipo: "ciot",
      documento: {
        status: "simulacao",
        valor_frete: dto.valor_frete,
        categoria_operacao: resolverCategoriaOperacao(dto),
        pendencias_antt: provedorEhAntt()
          ? pendenciasDeclaracaoAntt(dto, { cnpjCertificado: empresa?.cnpj })
          : [],
      },
      payload,
      empresa,
    });
  }

  /**
   * Fluxo legado: cria o contrato e registra o CIOT na mesma chamada.
   * Preferir POST /contratos-frete + POST /contratos-frete/:id/ciot.
   */
  static async declarar(tenantId, body) {
    const contrato = await ContratoFreteService.create(tenantId, body, {
      status: CONTRATO_STATUS.ATIVO,
    });
    return this.registrar(tenantId, contrato.id, {
      data_declaracao: body?.data_declaracao,
    });
  }

  static async registrar(tenantId, contratoId, extras = {}) {
    const contratoPre = await findOwnedOr404(
      "fiscal_contratos_frete",
      contratoId,
      tenantId,
      "Contrato de frete",
    );
    if (contratoPre.status === CONTRATO_STATUS.CANCELADO) {
      throw badRequest(
        "Não é possível registrar CIOT de um contrato de frete cancelado.",
      );
    }

    const dto = dtoProntoParaRegistro(contratoPre, extras);
    const { empresa, certificado } = await resolveEmpresaCertificado(
      tenantId,
      contratoPre.fiscal_empresa_id,
    );
    validarCnpjCertificado(
      empresa.cnpj,
      dto.cpf_cnpj_contratado,
      dto.cpf_cnpj_contratante,
    );
    exigirSemPendenciasAntt(dto, empresa.cnpj);

    // O código da operação vem do gerador oficial da ANTT (regra B4). É
    // pedido fora da transação (chamada de rede) e só quando o contrato
    // ainda não tem um código reservado de uma tentativa anterior.
    const ciotAnterior = await carregarCiotDoContrato(tenantId, contratoPre.id);
    const idGerado = ciotAnterior?.id_operacao_transporte
      ? null
      : await GeradorIdOperacaoAntt.gerar(empresa.cnpj);

    const locked = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw`
        SELECT id, status FROM fiscal_contratos_frete
        WHERE id = ${Number(contratoPre.id)} AND tenant_id = ${Number(tenantId)}
        FOR UPDATE
      `;
      const contrato = Array.isArray(rows) ? rows[0] : null;
      if (!contrato) {
        const err = new Error("Contrato de frete não encontrado");
        err.statusCode = 404;
        throw err;
      }
      const ciotExistente = await tx.fiscal_ciots.findFirst({
        where: { contrato_frete_id: contrato.id, tenant_id: Number(tenantId) },
      });
      if (
        ciotExistente &&
        (ciotExistente.status === CIOT_STATUS.REGISTRADO ||
          ciotExistente.status === CIOT_STATUS.ENCERRADO)
      ) {
        throw badRequest(
          "Este contrato de frete já possui um CIOT registrado.",
        );
      }
      if (ciotExistente?.status === CIOT_STATUS.REGISTRANDO) {
        const err = new Error(
          "Registro de CIOT já em andamento para este contrato. Consulte antes de tentar de novo.",
        );
        err.statusCode = 409;
        throw err;
      }

      const reusarId = ciotExistente?.id_operacao_transporte || null;
      const idOperacaoTransporte = reusarId || idGerado;
      if (!idOperacaoTransporte) {
        const err = new Error(
          "Registro de CIOT em andamento para este contrato. Tente de novo.",
        );
        err.statusCode = 409;
        throw err;
      }

      const dataBase = {
        tenant_id: Number(tenantId),
        contrato_frete_id: contrato.id,
        provider: nomeProvedorCiot(),
        id_operacao_transporte: idOperacaoTransporte,
        status: CIOT_STATUS.REGISTRANDO,
        error_code: null,
        error_message: null,
      };

      const ciot = ciotExistente
        ? await tx.fiscal_ciots.update({
            where: { id: ciotExistente.id },
            data: dataBase,
          })
        : await tx.fiscal_ciots.create({ data: dataBase });

      return { contratoId: contrato.id, ciot, idOperacaoTransporte };
    });

    const retencoes = retencoesDoContrato(contratoPre);
    const payload = montarPayloadDeclaracao(
      dto,
      locked.idOperacaoTransporte,
      retencoes,
    );

    let ciot = locked.ciot;
    let resposta;
    let postIniciado = false;
    try {
      postIniciado = true;
      resposta = await CiotProviderClient.declararOperacaoTransporte(
        payload,
        certificado,
      );
    } catch (err) {
      if (postIniciado && (incertezaDeComunicacao(err) || err.incerteza)) {
        await prisma.fiscal_ciots.update({
          where: { id: ciot.id },
          data: {
            error_message: err.message,
            response_data: { incerteza: true, erro: err.message },
          },
        });
        const wrapped = new Error(
          "O registro de CIOT pode ter sido recebido pelo provedor. Consulte antes de registrar de novo.",
        );
        wrapped.statusCode = 503;
        wrapped.details = { incerteza: true, causa: err.message };
        throw wrapped;
      }
      await prisma.fiscal_ciots.update({
        where: { id: ciot.id },
        data: {
          status: CIOT_STATUS.ERRO,
          error_message: err.message,
          response_data: { erro: err.message },
        },
      });
      throw err;
    }

    if (!respostaSucesso(resposta)) {
      await prisma.fiscal_ciots.update({
        where: { id: ciot.id },
        data: {
          status: CIOT_STATUS.ERRO,
          error_code: codigosRetorno(resposta).join(", ").slice(0, 40) || null,
          error_message:
            mensagensRetorno(resposta).join(" ") || "Provedor rejeitou o registro",
          response_data: resposta ?? null,
        },
      });
      throw rejeicaoAntt("a declaração da operação de transporte", resposta);
    }

    const registered = await prisma.fiscal_ciots.update({
      where: { id: ciot.id },
      data: {
        status: CIOT_STATUS.REGISTRADO,
        // O CIOT é o próprio código gerado; a resposta pode repeti-lo como
        // CodigoIdentificacaoOperacao (tabela) ou IdOperacaoTransporte (exemplo).
        codigo_identificacao_operacao:
          resposta.CodigoIdentificacaoOperacao ??
          resposta.IdOperacaoTransporte ??
          locked.idOperacaoTransporte,
        codigo_verificador: resposta.CodigoVerificador ?? null,
        protocolo: resposta.Protocolo ?? null,
        external_id:
          resposta.CodigoIdentificacaoOperacao ??
          resposta.IdOperacaoTransporte ??
          resposta.Protocolo ??
          locked.idOperacaoTransporte,
        registered_at: new Date(),
        response_data: resposta,
        error_code: null,
        error_message: null,
      },
    });

    await prisma.fiscal_contratos_frete.update({
      where: { id: locked.contratoId },
      data: { status: CONTRATO_STATUS.EM_ANDAMENTO },
    });

    const atualizado = await prisma.fiscal_contratos_frete.findFirst({
      where: { id: locked.contratoId, tenant_id: Number(tenantId) },
    });
    logger.info("CIOT registrado", {
      tenantId,
      contratoId: locked.contratoId,
      id_operacao: registered.id_operacao_transporte,
      ciot: registered.codigo_identificacao_operacao,
      provider: registered.provider,
    });
    return serializeContrato(atualizado, registered);
  }

  static async cancelar(tenantId, id, justificativa) {
    const { contrato, ciot } = await resolverContratoParaCiot(tenantId, id);
    if (!ciot || !ciot.codigo_identificacao_operacao) {
      throw badRequest(
        "Este contrato ainda não possui CIOT registrado para cancelar.",
      );
    }
    if (ciot.status === CIOT_STATUS.CANCELADO) {
      throw badRequest("Este CIOT já está cancelado.");
    }
    const { certificado } = await resolveEmpresaCertificado(
      tenantId,
      contrato.fiscal_empresa_id,
    );

    const janelaHoras = janelaCancelamentoHoras(contrato.categoria_operacao);
    const prazoLimite = new Date(contrato.data_inicio_viagem);
    prazoLimite.setHours(prazoLimite.getHours() + janelaHoras);
    if (new Date() > prazoLimite) {
      throw badRequest(
        `Cancelamento não permitido: prazo de ${janelaHoras}h após o início da viagem já expirou`,
      );
    }

    const resposta = await CiotProviderClient.cancelarOperacaoTransporte(
      montarCancelamentoAntt(ciot, justificativa),
      certificado,
    );

    if (!respostaSucesso(resposta)) {
      throw rejeicaoAntt("o cancelamento do CIOT", resposta);
    }

    const updated = await prisma.fiscal_ciots.update({
      where: { id: ciot.id },
      data: {
        status: CIOT_STATUS.CANCELADO,
        cancelled_at: new Date(),
        response_data: resposta,
      },
    });
    // Cancelar o CIOT não cancela o contrato de frete.
    return serializeContrato(contrato, updated);
  }

  static async encerrar(tenantId, id, body) {
    const extras = encerrarCiotSchema.parse(body ?? undefined) ?? {};
    const { contrato, ciot } = await resolverContratoParaCiot(tenantId, id);
    if (!ciot || !ciot.codigo_identificacao_operacao) {
      throw badRequest(
        "Este contrato ainda não possui CIOT registrado para encerrar.",
      );
    }
    const { certificado } = await resolveEmpresaCertificado(
      tenantId,
      contrato.fiscal_empresa_id,
    );

    const tipo = Number(contrato.tipo_operacao);
    if (tipo === 3 && !(extras.viagens?.length > 0)) {
      throw badRequest(
        "Para encerrar um CIOT de TAC-Agregado, informe as viagens feitas (origem, destino, distância e quantidade).",
      );
    }
    const encerramento = montarEncerramentoAntt(ciot, contrato, extras);
    if (tipo === 1 && !(encerramento.PesoCarga > 0)) {
      throw badRequest("Informe o peso da carga para encerrar o CIOT de carga lotação.");
    }

    const resposta = await CiotProviderClient.encerrarOperacaoTransporte(
      encerramento,
      certificado,
    );

    if (!respostaSucesso(resposta)) {
      throw rejeicaoAntt("o encerramento do CIOT", resposta);
    }

    const updated = await prisma.fiscal_ciots.update({
      where: { id: ciot.id },
      data: { status: CIOT_STATUS.ENCERRADO, response_data: resposta },
    });
    // Encerrar o CIOT na ANTT conclui a operação; não é o mesmo que cancelar o contrato.
    await prisma.fiscal_contratos_frete.update({
      where: { id: contrato.id },
      data: { status: CONTRATO_STATUS.CONCLUIDO },
    });
    const atualizado = await prisma.fiscal_contratos_frete.findFirst({
      where: { id: contrato.id, tenant_id: Number(tenantId) },
    });
    return serializeContrato(atualizado, updated);
  }

  static async consultarSituacaoTransportador(tenantId, body) {
    const dto = consultarSituacaoTransportadorSchema.parse(body);
    const { empresa, certificado } = await resolveEmpresaCertificado(
      tenantId,
      dto.fiscal_empresa_id,
    );
    return CiotProviderClient.consultarSituacaoTransportador(
      montarConsultaTransportadorAntt({
        cnpjInteressado: empresa.cnpj,
        cpfCnpj: dto.cpf_cnpj,
        rntrc: dto.rntrc,
      }),
      certificado,
    );
  }

  /** Situação dos veículos na frota do transportador no RNTRC (serviço 02). */
  static async consultarFrotaTransportador(tenantId, body) {
    const dto = consultarFrotaTransportadorSchema.parse(body);
    const { empresa, certificado } = await resolveEmpresaCertificado(
      tenantId,
      dto.fiscal_empresa_id,
    );
    return CiotProviderClient.consultarFrotaTransportador(
      montarConsultaFrotaAntt({
        cnpjInteressado: empresa.cnpj,
        cpfCnpj: dto.cpf_cnpj,
        rntrc: dto.rntrc,
        placas: dto.placas,
      }),
      certificado,
    );
  }

  /**
   * Retificação (serviço 05): fracionada até o encerramento, TAC-Agregado
   * até 30 dias após o fim da viagem. Lotação não pode ser retificada (B121).
   */
  static async retificar(tenantId, id, body) {
    const dados = retificarCiotSchema.parse(body ?? {});
    const { contrato, ciot } = await resolverContratoParaCiot(tenantId, id);
    if (!ciot || !ciot.codigo_identificacao_operacao) {
      throw badRequest("Este contrato ainda não possui CIOT registrado para retificar.");
    }
    if (ciot.status !== CIOT_STATUS.REGISTRADO) {
      throw badRequest("Só é possível retificar um CIOT registrado (não cancelado nem encerrado).");
    }
    const tipo = Number(contrato.tipo_operacao);
    if (tipo === 1) {
      throw badRequest("A ANTT não permite retificar CIOT de carga lotação (regra B121).");
    }
    if (!Object.keys(dados).length) {
      throw badRequest("Informe o que deve ser retificado.");
    }
    const { certificado } = await resolveEmpresaCertificado(
      tenantId,
      contrato.fiscal_empresa_id,
    );
    const resposta = await CiotProviderClient.retificarOperacaoTransporte(
      montarRetificacaoAntt(ciot, contrato, dados),
      certificado,
    );
    if (!respostaSucesso(resposta)) {
      throw rejeicaoAntt("a retificação do CIOT", resposta);
    }

    const atualizarContrato = {};
    if (dados.valor_frete != null) atualizarContrato.valor_frete = dados.valor_frete;
    if (dados.data_fim_viagem) atualizarContrato.data_fim_viagem = new Date(dados.data_fim_viagem);
    if (dados.origem_destino) atualizarContrato.origem_destino = dados.origem_destino;
    if (dados.dados_carga) atualizarContrato.dados_carga = dados.dados_carga;
    const contratoAtual = Object.keys(atualizarContrato).length
      ? await prisma.fiscal_contratos_frete.update({
          where: { id: contrato.id },
          data: atualizarContrato,
        })
      : contrato;
    const updated = await prisma.fiscal_ciots.update({
      where: { id: ciot.id },
      data: { response_data: { ...(ciot.response_data ?? {}), retificacao: resposta } },
    });
    return serializeContrato(contratoAtual, updated);
  }

  static async consultarCiotGerado(tenantId, id) {
    const { contrato, ciot } = await resolverContratoParaCiot(tenantId, id);
    if (!ciot) {
      throw badRequest(
        "Este contrato ainda não possui registro de CIOT para consultar.",
      );
    }
    const { certificado } = await resolveEmpresaCertificado(
      tenantId,
      contrato.fiscal_empresa_id,
    );
    if (!ciot.codigo_identificacao_operacao) {
      throw badRequest("Este contrato ainda não tem número de CIOT para consultar.");
    }
    const ano = new Date(ciot.registered_at ?? ciot.criado_em ?? Date.now()).getFullYear();
    const resposta = await CiotProviderClient.consultarCiotGerado(
      montarConsultaCiotAntt(ciot, ano),
      certificado,
    );
    return { ...resposta, sucesso: respostaSucesso(resposta, CODIGO_CONSULTA_OK) };
  }
}
