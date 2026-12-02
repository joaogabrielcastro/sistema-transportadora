/**
 * Tradução do CT-e (DTO snake_case do ATrack) para o JSON de
 * POST /fiscal/EnviarConhecimentoTransporte da Brasil NFe.
 *
 * Contrato conferido na documentação oficial (https://www.brasilnfe.com.br/api/ct-e,
 * leiaute CT-e 4.00). Só os campos do contrato vão no payload: nada de nomes do
 * XSD da SEFAZ (infCteComp, toma, UFIni...), que a API ignora.
 *
 * Funções puras — sem banco nem rede.
 */

const somenteDigitos = (v) => (v == null ? "" : String(v).replace(/\D/g, ""));
const texto = (v) => {
  if (v == null) return undefined;
  const s = String(v).trim();
  return s ? s : undefined;
};
const inteiro = (v) => {
  if (v == null || v === "") return undefined;
  const n = Number(v);
  return Number.isInteger(n) ? n : undefined;
};
const numero = (v) => {
  if (v == null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

/** Remove chaves undefined (e objetos que ficaram vazios). */
export function compactar(obj) {
  if (obj == null || typeof obj !== "object" || Array.isArray(obj)) return obj;
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const c = compactar(v);
      if (c && Object.keys(c).length > 0) out[k] = c;
      continue;
    }
    out[k] = v;
  }
  return out;
}

/** Endereço do participante (Endereco). */
export function montarEnderecoCte(e) {
  if (!e || typeof e !== "object") return undefined;
  const end = compactar({
    Cep: somenteDigitos(e.cep) || undefined,
    Logradouro: texto(e.logradouro),
    Complemento: texto(e.complemento),
    Numero: texto(e.numero),
    Bairro: texto(e.bairro),
    CodMunicipio: somenteDigitos(e.codigo_municipio) || undefined,
    Municipio: texto(e.nome_municipio),
    Uf: texto(e.uf)?.toUpperCase(),
    CodPais: inteiro(e.codigo_pais),
    Pais: texto(e.nome_pais),
  });
  if (!end || Object.keys(end).length === 0) return undefined;
  // Endereço nacional: a API usa 1058/BRASIL por padrão, mas mandamos explícito.
  if (end.Uf && end.CodPais == null) {
    end.CodPais = 1058;
    end.Pais = end.Pais ?? "BRASIL";
  }
  return end;
}

/**
 * Participante (Remetente / Destinatario / Expedidor / Recebedor / Tomador).
 * Aceita o documento em `cnpj_cpf` (participantes) ou `cpf_cnpj` (tomador).
 */
export function montarParticipanteCte(p) {
  if (!p || typeof p !== "object") return undefined;
  const doc = somenteDigitos(p.cnpj_cpf ?? p.cpf_cnpj);
  const out = compactar({
    CpfCnpj: doc || undefined,
    Nome: texto(p.razao_social ?? p.nome),
    NomeFantasia: texto(p.nome_fantasia),
    Ie: texto(p.ie),
    Endereco: montarEnderecoCte(p.endereco),
    Contato: compactar({ Telefone: somenteDigitos(p.fone) || undefined, Email: texto(p.email) }),
  });
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Quem é o tomador (TipoTomador): 0 remetente, 1 expedidor, 2 recebedor,
 * 3 destinatário, 4 outros. Usa `toma` quando informado; senão compara o
 * documento do tomador com o de cada participante.
 */
export function resolverTipoTomador(dto) {
  if (dto.toma != null) return Number(dto.toma);
  const doc = somenteDigitos(dto.tomador?.cpf_cnpj ?? dto.tomador?.cnpj_cpf);
  if (!doc) return 4;
  const ordem = [
    [0, dto.remetente],
    [1, dto.expedidor],
    [2, dto.recebedor],
    [3, dto.destinatario],
  ];
  for (const [tipo, p] of ordem) {
    if (p && somenteDigitos(p.cnpj_cpf ?? p.cpf_cnpj) === doc) return tipo;
  }
  return 4;
}

/** IndicadorIe do tomador: 1 contribuinte, 2 isento, 9 não contribuinte. */
export function resolverIndicadorIeTomador(dto) {
  if (dto.tomador_ind_ie != null) return Number(dto.tomador_ind_ie);
  const ie = texto(dto.tomador?.ie);
  if (!ie) return 9;
  return /^isento$/i.test(ie) ? 2 : 1;
}

export function montarTomadorCte(dto) {
  const base = montarParticipanteCte(dto.tomador) ?? {};
  return compactar({
    IndicadorIe: resolverIndicadorIeTomador(dto),
    TipoTomador: resolverTipoTomador(dto),
    ...base,
  });
}

/**
 * Município de início e de fim da prestação. Explícito em `servico` ou, por
 * padrão, o endereço de quem entrega a carga ao transportador (expedidor, senão
 * remetente) e de quem a recebe (recebedor, senão destinatário).
 */
export function resolverMunicipiosPrestacao(dto) {
  const s = dto.servico ?? {};
  const origem = dto.expedidor?.endereco?.codigo_municipio ? dto.expedidor.endereco : dto.remetente?.endereco;
  const destino = dto.recebedor?.endereco?.codigo_municipio ? dto.recebedor.endereco : dto.destinatario?.endereco;
  return {
    codInicio: inteiro(somenteDigitos(s.cod_municipio_inicio ?? origem?.codigo_municipio)),
    nomeInicio: texto(s.municipio_inicio ?? origem?.nome_municipio),
    ufInicio: texto(s.uf_inicio ?? origem?.uf)?.toUpperCase(),
    codFim: inteiro(somenteDigitos(s.cod_municipio_fim ?? destino?.codigo_municipio)),
    nomeFim: texto(s.municipio_fim ?? destino?.nome_municipio),
    ufFim: texto(s.uf_fim ?? destino?.uf)?.toUpperCase(),
  };
}

/** Servico (vPrest + município de início/fim + componentes). */
export function montarServicoCte(dto) {
  const s = dto.servico ?? {};
  const mun = resolverMunicipiosPrestacao(dto);
  const prestacao = numero(s.valor_prestacao);
  const componentes = Array.isArray(s.componentes)
    ? s.componentes
        .filter((c) => c && texto(c.nome))
        .map((c) => compactar({ Nome: texto(c.nome), Valor: numero(c.valor) }))
    : [];
  return compactar({
    Tipo: inteiro(s.tipo) ?? 0,
    CodMunicipioInicio: mun.codInicio,
    MunicipioInicio: mun.nomeInicio,
    CodMunicipioFim: mun.codFim,
    MunicipioFim: mun.nomeFim,
    ValorPrestacao: prestacao,
    ValorReceber: numero(s.valor_receber) ?? prestacao,
    ...(componentes.length > 0 ? { Componentes: componentes } : {}),
  });
}

/** Unidade de medida do infQ: aceita código (0..5) ou sigla (KG, M3, TON...). */
const UNIDADES = { M3: 0, KG: 1, TON: 2, UN: 3, UNIDADE: 3, LT: 4, LITRO: 4, LITROS: 4, MMBTU: 5 };
export function codigoUnidadeMedida(v) {
  if (v == null || v === "") return undefined;
  const n = inteiro(v);
  if (n != null) return n;
  return UNIDADES[String(v).trim().toUpperCase()];
}

/** Carga (infCarga + infQ + infDoc). Não vai no CT-e de complemento. */
export function montarCargaCte(dto) {
  const c = dto.carga ?? {};
  const detalhes = Array.isArray(c.quantidades)
    ? c.quantidades
        .map((q) =>
          compactar({
            CodUnidadeMedida: codigoUnidadeMedida(q.codigo_unidade),
            Quantidade: numero(q.quantidade),
            TipoMedida: texto(q.tipo_medida),
          }),
        )
        .filter((q) => q.Quantidade != null)
    : [];
  // Peso informado fora do infQ: vira uma linha em KG (a SEFAZ exige ao menos um infQ).
  const peso = numero(c.peso);
  if (peso != null && !detalhes.some((d) => d.CodUnidadeMedida === 1)) {
    detalhes.push({ CodUnidadeMedida: 1, Quantidade: peso, TipoMedida: "PESO BRUTO" });
  }

  const chaves = [];
  if (dto.chave_nfe_referenciada) chaves.push(somenteDigitos(dto.chave_nfe_referenciada));
  const outros = [];
  for (const d of Array.isArray(dto.documentos) ? dto.documentos : []) {
    if (d.tipo === "nfe" && d.chave) chaves.push(somenteDigitos(d.chave));
    else if (d.tipo === "outros") {
      const tpDoc = inteiro(d.tipo_documento) ?? 99;
      outros.push(
        compactar({
          TipoDocumento: tpDoc,
          // Descrição é obrigatória quando o tipo é 99 (Outros).
          Descricao: texto(d.descricao) ?? (tpDoc === 99 ? "Outros" : undefined),
          Numero: texto(d.numero),
          DtEmissao: texto(d.data_emissao),
          Valor: numero(d.valor),
          DtPrevisao: texto(d.data_previsao),
        }),
      );
    }
  }
  const documentos = [...new Set(chaves.filter(Boolean))].map((Chave) => ({ Chave }));

  return compactar({
    ValorTotal: numero(c.valor_carga),
    ValorCargaAverbacao: numero(c.valor_carga_averbacao),
    ProdutoPredominante: texto(c.produto_predominante),
    ...(detalhes.length > 0 ? { Detalhes: detalhes } : {}),
    ...(documentos.length > 0 ? { Documentos: documentos } : {}),
    ...(outros.length > 0 ? { OutrosDocumentos: outros } : {}),
  });
}

/** Modal rodoviário. No complemento vai só o Tipo. */
export function montarModalCte(dto) {
  if (String(dto.tipo_cte) === "1") return { Tipo: 1 };
  const occs = Array.isArray(dto.modal?.occs) ? dto.modal.occs : [];
  return { Tipo: 1, Rodoviario: { OCCs: occs } };
}

/**
 * O que falta para a SEFAZ aceitar o CT-e (checado antes de transmitir, com
 * mensagem em português, em vez de esperar a rejeição).
 * @returns {string[]} lista de pendências (vazia = pode enviar)
 */
export function pendenciasCte(dto, payload) {
  const p = [];
  const tipo = String(dto.tipo_cte);
  if (!payload.Tomador?.CpfCnpj) p.push("CPF/CNPJ do tomador");
  if (!payload.Tomador?.Nome) p.push("nome / razão social do tomador");
  if (!(payload.Servico?.ValorPrestacao > 0)) p.push("valor da prestação do serviço");
  if ((dto.documentos ?? []).some((d) => d.tipo === "nf")) {
    p.push(
      "NF modelo 1/1A (papel) não é aceita pela Brasil NFe — informe a chave da NF-e ou cadastre como outro documento",
    );
  }
  if (tipo !== "1") {
    if (!payload.Remetente?.CpfCnpj) p.push("CPF/CNPJ do remetente");
    if (!payload.Destinatario?.CpfCnpj) p.push("CPF/CNPJ do destinatário");
    if (!payload.Servico?.CodMunicipioInicio) {
      p.push("código IBGE do município de início (endereço do remetente ou expedidor)");
    }
    if (!payload.Servico?.CodMunicipioFim) {
      p.push("código IBGE do município de fim (endereço do destinatário ou recebedor)");
    }
    if (!(payload.Carga?.ValorTotal > 0)) p.push("valor total da carga");
    if (!payload.Carga?.ProdutoPredominante) p.push("produto predominante da carga");
    if (!payload.Carga?.Detalhes?.length) p.push("peso ou quantidade da carga");
    if (!payload.Carga?.Documentos?.length && !payload.Carga?.OutrosDocumentos?.length) {
      p.push("ao menos um documento transportado (chave da NF-e)");
    }
  }
  return p;
}

/**
 * Payload completo de EnviarConhecimentoTransporte.
 * @param {object} dto DTO já validado por emitirCteSchema
 * @param {object} opts
 * @param {string} [opts.chaveReferenciada] chave do CT-e complementado/substituído
 * @param {number} opts.ambiente 1 produção, 2 homologação
 * @param {string} [opts.identificadorInterno]
 * @param {string} [opts.tomadorNome] razão social do cliente, quando o tomador veio só com o documento
 */
export function montarPayloadCteBrasilNfe(dto, { chaveReferenciada, ambiente, identificadorInterno, tomadorNome, imposto } = {}) {
  const tipo = inteiro(dto.tipo_cte) ?? 0;
  const tomadorDto = {
    ...dto,
    tomador: { razao_social: tomadorNome, ...(dto.tomador ?? {}) },
  };
  if (!tomadorDto.tomador.razao_social) tomadorDto.tomador.razao_social = tomadorNome;
  return compactar({
    IdentificadorInterno: identificadorInterno,
    ModeloDocumento: 57,
    TipoAmbiente: ambiente,
    TipoCte: tipo,
    ChaveSubstituida: tipo === 3 ? chaveReferenciada : undefined,
    AlteraTomador: tipo === 3 ? dto.ind_alt_toma === true : undefined,
    ChavesComplementadas: tipo === 1 && chaveReferenciada ? [chaveReferenciada] : undefined,
    Retira: typeof dto.retira === "boolean" ? dto.retira : undefined,
    DtEmissao: texto(dto.dt_emissao),
    Cfop: inteiro(dto.cfop),
    NaturezaOperacao: texto(dto.natureza_operacao),
    Observacao: texto(dto.observacao),
    Modal: montarModalCte(dto),
    Carga: tipo === 1 ? undefined : montarCargaCte(dto),
    Imposto: imposto,
    Servico: montarServicoCte(dto),
    Tomador: montarTomadorCte(tomadorDto),
    Remetente: montarParticipanteCte(dto.remetente),
    Destinatario: montarParticipanteCte(dto.destinatario),
    Expedidor: montarParticipanteCte(dto.expedidor),
    Recebedor: montarParticipanteCte(dto.recebedor),
  });
}
