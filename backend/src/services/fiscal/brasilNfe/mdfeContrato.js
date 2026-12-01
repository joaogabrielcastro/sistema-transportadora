/**
 * Tradução do MDF-e (DTO snake_case do ATrack) para o JSON de
 * POST /fiscal/EnviarManifestoTransporte da Brasil NFe.
 *
 * Contrato conferido na documentação oficial (https://www.brasilnfe.com.br/api/mdf-e).
 * Os nomes do XSD da SEFAZ (infMunDescarga, veicReboque, infANTT, ide, tot...)
 * NÃO são aceitos pela API: o vínculo dos CT-e vai em `descarregamentos[].chaveDfe`,
 * reboques/CIOT/contratantes/pagamentos dentro de `Rodoviario`.
 *
 * Funções puras — sem banco nem rede.
 */
import { compactar } from "./cteContrato.js";

const somenteDigitos = (v) => (v == null ? "" : String(v).replace(/\D/g, ""));
const texto = (v) => {
  if (v == null) return undefined;
  const s = String(v).trim();
  return s ? s : undefined;
};
const inteiro = (v) => {
  if (v == null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : undefined;
};
const numero = (v) => {
  if (v == null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};
const placaLimpa = (v) => texto(v)?.replace(/[^A-Za-z0-9]/g, "").toUpperCase();

/** Tipo de rodado (tpRod): 1 truck, 2 toco, 3 cavalo mecânico, 4 VAN, 5 utilitário, 6 outros. */
export function tipoRodadoPorVeiculo(tipoVeiculo) {
  if (tipoVeiculo === "cavalo") return 3;
  if (tipoVeiculo === "truck") return 1;
  return 6;
}

/** Veículo de tração (dados de `fiscal_veiculo_dados` do caminhão). */
export function montarTracaoMdfe({ placa, tipoVeiculo, dados = {}, override = {} }) {
  return compactar({
    tipoRodado: inteiro(override.tipo_rodado) ?? tipoRodadoPorVeiculo(tipoVeiculo),
    tipoCarroceria: inteiro(override.tipo_carroceria ?? dados.tipo_carroceria) ?? 0,
    placa: placaLimpa(placa),
    renavam: texto(override.renavam ?? dados.renavam),
    uf: texto(override.uf ?? dados.uf)?.toUpperCase(),
    tara: inteiro(override.tara_kg ?? dados.tara_kg),
    capKG: inteiro(override.cap_kg ?? dados.cap_kg),
    capM3: inteiro(override.cap_m3 ?? dados.cap_m3),
  });
}

/** Reboque no formato da API (aceita snake_case do cadastro). */
export function montarReboqueMdfe(r) {
  return compactar({
    placa: placaLimpa(r.placa),
    renavam: texto(r.renavam),
    uf: texto(r.uf)?.toUpperCase(),
    tara: inteiro(r.tara_kg ?? r.tara),
    capKG: inteiro(r.cap_kg ?? r.capKG),
    capM3: inteiro(r.cap_m3 ?? r.capM3),
    tipoCarroceria: inteiro(r.tipo_carroceria ?? r.tipoCarroceria),
  });
}

/** Municípios de carregamento: [{ codMunicipio, municipio }]. */
export function montarCarregamentosMdfe(dto) {
  const lista = Array.isArray(dto.municipios_carrega) ? dto.municipios_carrega : [];
  return lista
    .map((m) => compactar({ codMunicipio: inteiro(somenteDigitos(m.codigo_municipio)), municipio: texto(m.nome_municipio) }))
    .filter((m) => m.codMunicipio);
}

/**
 * Descarregamentos: uma linha por documento (chaveDfe), com o município onde a
 * carga daquele documento é descarregada.
 *
 * - Com `municipios_descarga` no DTO, usa o agrupamento informado.
 * - Sem ele, cada CT-e vinculado é descarregado no município do recebedor (ou
 *   do destinatário) informado no próprio CT-e.
 *
 * @param {object} dto
 * @param {Array<{chave: string, codMunicipio?: number, municipio?: string}>} ctesDestino
 */
export function montarDescarregamentosMdfe(dto, ctesDestino = []) {
  if (Array.isArray(dto.municipios_descarga) && dto.municipios_descarga.length > 0) {
    const linhas = [];
    for (const m of dto.municipios_descarga) {
      const cod = inteiro(somenteDigitos(m.codigo_municipio));
      const docs = Array.isArray(m.documentos) ? m.documentos : [];
      for (const d of docs) {
        if (!d.chave) continue;
        linhas.push(compactar({ codMunicipio: cod, municipio: texto(m.nome_municipio), chaveDfe: somenteDigitos(d.chave) }));
      }
    }
    // CT-e vinculados que não foram listados em nenhum município entram pelo destino do CT-e.
    const listadas = new Set(linhas.map((l) => l.chaveDfe));
    for (const c of ctesDestino) {
      if (!listadas.has(c.chave)) linhas.push(compactar({ codMunicipio: c.codMunicipio, municipio: c.municipio, chaveDfe: c.chave }));
    }
    return linhas;
  }
  return ctesDestino.map((c) => compactar({ codMunicipio: c.codMunicipio, municipio: c.municipio, chaveDfe: c.chave }));
}

/** Município de descarga de um CT-e, a partir do DTO gravado (recebedor > destinatário). */
export function destinoDoCte(payloadJson = {}) {
  const end = payloadJson?.recebedor?.endereco?.codigo_municipio
    ? payloadJson.recebedor.endereco
    : payloadJson?.destinatario?.endereco;
  return {
    codMunicipio: inteiro(somenteDigitos(end?.codigo_municipio)),
    municipio: texto(end?.nome_municipio),
    uf: texto(end?.uf)?.toUpperCase(),
  };
}

/** Seguros: aceita a lista `seguros[]` (snake ou nomes da API) ou os campos planos. */
export function montarSegurosMdfe(dto, { cnpjEmitente } = {}) {
  const base = Array.isArray(dto.seguros) && dto.seguros.length > 0
    ? dto.seguros
    : dto.resp_seg != null || dto.cnpj_seguradora || dto.numero_apolice
      ? [{
          responsavel: dto.resp_seg,
          cnpj_seguradora: dto.cnpj_seguradora,
          numero_apolice: dto.numero_apolice,
          nome_seguradora: dto.nome_seguradora,
          numeros_averbacao: dto.numero_averbacao ? [dto.numero_averbacao] : [],
        }]
      : [];
  return base.map((s) => {
    const resp = inteiro(s.responsavel ?? s.indicadorResponsavel) ?? 1;
    const averb = s.numeros_averbacao ?? s.numerosAverbacao ?? (s.numero_averbacao ? [s.numero_averbacao] : []);
    return compactar({
      indicadorResponsavel: resp,
      cpfCnpjResponsavel: somenteDigitos(s.cpf_cnpj_responsavel ?? s.cpfCnpjResponsavel ?? (resp === 1 ? cnpjEmitente : "")) || undefined,
      cnpjSegurador: somenteDigitos(s.cnpj_seguradora ?? s.cnpjSegurador) || undefined,
      nomeSegurador: texto(s.nome_seguradora ?? s.nomeSegurador),
      numeroApolice: texto(s.numero_apolice ?? s.numeroApolice),
      ...(Array.isArray(averb) && averb.filter(Boolean).length > 0
        ? { numerosAverbacao: averb.filter(Boolean).map(String) }
        : {}),
    });
  });
}

/** Produto predominante (tpCarga, descricao, cEan, ncm, infLotacao). */
export function montarProdutoPredominanteMdfe(dto) {
  const p = dto.prod_pred;
  if (!p || !texto(p.descricao)) return undefined;
  const local = (l) =>
    l && typeof l === "object"
      ? compactar({
          cep: somenteDigitos(l.cep) || undefined,
          latitude: l.cep ? undefined : l.latitude != null ? String(l.latitude) : undefined,
          longitude: l.cep ? undefined : l.longitude != null ? String(l.longitude) : undefined,
        })
      : undefined;
  const lot = p.inf_lotacao
    ? compactar({ localCarrega: local(p.inf_lotacao.carrega), localDescarrega: local(p.inf_lotacao.descarrega) })
    : undefined;
  return compactar({
    tpCarga: inteiro(p.tp_carga),
    descricao: texto(p.descricao),
    cEan: texto(p.c_ean),
    ncm: somenteDigitos(p.ncm) || undefined,
    ...(lot && Object.keys(lot).length > 0 ? { infLotacao: lot } : {}),
  });
}

const snakeParaCamel = (k) => k.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
function camelizar(v) {
  if (Array.isArray(v)) return v.map(camelizar);
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).map(([k, val]) => [snakeParaCamel(k), camelizar(val)]));
  }
  return v;
}

/** Pagamentos do frete (infPag) — hoje só os dados bancários/PIX. */
export function montarPagamentosRodoviario(dto) {
  const a = dto.inf_antt ?? {};
  if (Array.isArray(a.pagamentos) && a.pagamentos.length > 0) return camelizar(a.pagamentos);
  const infoBancaria = compactar({
    codBanco: texto(a.cod_banco),
    codAgencia: texto(a.cod_agencia),
    cnpjInstituicaoPagamento: somenteDigitos(a.cnpj_instituicao_pagamento) || undefined,
    pix: texto(a.pix),
  });
  return Object.keys(infoBancaria).length > 0 ? [{ infoBancaria }] : undefined;
}

/**
 * Payload completo de EnviarManifestoTransporte.
 * @param {object} dto DTO validado por emitirMdfeSchema
 * @param {object} ctx
 */
export function montarPayloadMdfeBrasilNfe(dto, ctx = {}) {
  const {
    ambiente,
    identificadorInterno,
    tracao = {},
    condutores = [],
    reboques = [],
    ctesDestino = [],
    totais = {},
    cnpjEmitente,
    contratantes = [],
  } = ctx;
  const ciot = somenteDigitos(dto.inf_antt?.ciot);
  const valePedagio = dto.inf_antt?.vale_pedagio ? camelizar(dto.inf_antt.vale_pedagio) : undefined;
  const pagamentos = montarPagamentosRodoviario(dto);
  const tipoEmitente = dto.tipo_emitente ?? (ctesDestino.length > 0 ? 1 : 2);

  return compactar({
    serie: inteiro(dto.serie),
    numero: inteiro(dto.numero),
    codigo: inteiro(dto.codigo),
    identificadorInterno,
    tipoAmbiente: ambiente,
    tipoEmitente,
    DataEmissao: texto(dto.data_emissao),
    ufCarregamento: texto(dto.uf_carregamento)?.toUpperCase(),
    ufDescarregamento: texto(dto.uf_descarregamento)?.toUpperCase(),
    observacao: texto(dto.observacao),
    observacaoFisco: texto(dto.observacao_fisco),
    modalidade: 1,
    valor: numero(totais.valor ?? dto.valor),
    peso: numero(totais.peso ?? dto.peso),
    Rodoviario: compactar({
      ...tracao,
      ...(ciot ? { CIOT: { codigo: ciot, cpfCnpj: somenteDigitos(dto.inf_antt?.ciot_cpf_cnpj ?? cnpjEmitente) || undefined } } : {}),
      condutores: condutores.map((c) => compactar({ nome: texto(c.nome), cpf: somenteDigitos(c.cpf) || undefined })),
      ...(reboques.length > 0 ? { reboques: reboques.map(montarReboqueMdfe) } : {}),
      ...(contratantes.length > 0 ? { contratantes } : {}),
      ...(valePedagio ? { valePedagio } : {}),
      ...(pagamentos ? { pagamentos } : {}),
    }),
    seguros: (() => {
      const s = montarSegurosMdfe(dto, { cnpjEmitente });
      return s.length > 0 ? s : undefined;
    })(),
    carregamentos: (() => {
      const c = montarCarregamentosMdfe(dto);
      return c.length > 0 ? c : undefined;
    })(),
    descarregamentos: (() => {
      const d = montarDescarregamentosMdfe(dto, ctesDestino);
      return d.length > 0 ? d : undefined;
    })(),
    percursoUfs: Array.isArray(dto.percurso_ufs) && dto.percurso_ufs.length > 0 ? dto.percurso_ufs : undefined,
    produtoPredominante: montarProdutoPredominanteMdfe(dto),
  });
}

/** O que falta para a SEFAZ aceitar o MDF-e (checado antes de transmitir). */
export function pendenciasMdfe(dto, payload) {
  const p = [];
  const r = payload.Rodoviario ?? {};
  if (dto.tipo_emitente === 3) {
    p.push("tipo de emitente 3 (CT-e globalizado) não é aceito pela Brasil NFe — use 1 (prestador) ou 2 (carga própria)");
  }
  if (!r.placa) p.push("placa do veículo de tração");
  if (!(r.tara > 0)) p.push("tara (kg) do veículo de tração — em Dados fiscais do veículo");
  if (!r.uf) p.push("UF de licenciamento do veículo de tração — em Dados fiscais do veículo");
  if (!r.condutores?.length || r.condutores.some((c) => !c.cpf || !c.nome)) p.push("condutor com nome e CPF");
  for (const rb of r.reboques ?? []) {
    if (!(rb.tara > 0) || rb.tipoCarroceria == null || !rb.uf) {
      p.push(`dados do reboque ${rb.placa ?? ""} (tara, UF e tipo de carroceria)`.replace("  ", " "));
    }
  }
  if (!payload.carregamentos?.length) p.push("município de carregamento");
  if (!payload.descarregamentos?.length) p.push("documentos (CT-e) do manifesto");
  for (const d of payload.descarregamentos ?? []) {
    if (!d.codMunicipio) {
      p.push(`município de descarregamento do documento ${d.chaveDfe} (endereço do destinatário no CT-e)`);
    }
  }
  if (!(payload.valor > 0)) p.push("valor total da carga");
  if (!(payload.peso > 0)) p.push("peso bruto total da carga (kg)");
  for (const s of payload.seguros ?? []) {
    if (!s.cnpjSegurador || !s.numeroApolice) p.push("CNPJ da seguradora e número da apólice do seguro");
  }
  if (payload.tipoEmitente === 1 && !payload.produtoPredominante) {
    p.push("produto predominante (obrigatório para prestador de serviço de transporte)");
  }
  return [...new Set(p)];
}
