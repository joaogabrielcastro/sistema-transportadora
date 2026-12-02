/**
 * Documentos fiscais encadeados: o que o MDF-e (e o contrato de frete) herdam
 * dos CT-e já autorizados, para o usuário não redigitar a mesma informação.
 *
 * Regra geral: o que o usuário informou vence; só os campos VAZIOS são
 * preenchidos a partir dos CT-e. Funções puras — sem banco.
 */

const texto = (v) => {
  if (v == null) return null;
  const s = String(v).trim();
  return s || null;
};
const uf = (v) => texto(v)?.toUpperCase() ?? null;
const vazio = (v) => v == null || (typeof v === "string" && v.trim() === "") || (Array.isArray(v) && v.length === 0);

/** Endereço de onde a carga sai (expedidor, senão remetente) e onde chega (recebedor, senão destinatário). */
export function origemDestinoDoCte(payloadJson = {}) {
  const p = payloadJson ?? {};
  const origem = p.expedidor?.endereco?.codigo_municipio ? p.expedidor.endereco : p.remetente?.endereco ?? {};
  const destino = p.recebedor?.endereco?.codigo_municipio ? p.recebedor.endereco : p.destinatario?.endereco ?? {};
  return {
    origem: {
      codigo_municipio: texto(origem.codigo_municipio),
      nome_municipio: texto(origem.nome_municipio),
      uf: uf(origem.uf),
    },
    destino: {
      codigo_municipio: texto(destino.codigo_municipio),
      nome_municipio: texto(destino.nome_municipio),
      uf: uf(destino.uf),
    },
  };
}

/** Valor único de uma lista (ignorando vazios) ou null quando há mais de um. */
function unico(valores) {
  const set = [...new Set(valores.filter((v) => v != null && v !== ""))];
  return set.length === 1 ? set[0] : null;
}

/**
 * Preenche os campos vazios do MDF-e a partir dos CT-e vinculados.
 *
 * @param {object} dto payload do MDF-e (ainda não validado)
 * @param {Array<{payload_json?: object, caminhao_id?: number, motorista_id?: number,
 *   contrato_frete_id?: number, uf_ini?: string, uf_fim?: string}>} ctes
 * @returns {{ dto: object, herdados: string[], conflitos: string[] }}
 */
export function mdfeHerdaDosCtes(dto = {}, ctes = []) {
  const out = { ...dto };
  const herdados = [];
  const conflitos = [];
  if (!Array.isArray(ctes) || ctes.length === 0) return { dto: out, herdados, conflitos };

  const rotas = ctes.map((c) => origemDestinoDoCte(c.payload_json));
  const ufsIni = [...new Set(ctes.map((c, i) => uf(c.uf_ini) ?? rotas[i].origem.uf).filter(Boolean))];
  const ufsFim = [...new Set(ctes.map((c, i) => uf(c.uf_fim) ?? rotas[i].destino.uf).filter(Boolean))];

  if (vazio(out.uf_carregamento)) {
    if (ufsIni.length === 1) {
      out.uf_carregamento = ufsIni[0];
      herdados.push("UF de carregamento");
    } else if (ufsIni.length > 1) {
      conflitos.push(`CT-e com UFs de carregamento diferentes (${ufsIni.join(", ")}): o MDF-e tem uma UF de carregamento — emita um MDF-e por UF`);
    }
  }
  if (vazio(out.uf_descarregamento)) {
    if (ufsFim.length === 1) {
      out.uf_descarregamento = ufsFim[0];
      herdados.push("UF de descarregamento");
    } else if (ufsFim.length > 1) {
      conflitos.push(`CT-e com UFs de descarregamento diferentes (${ufsFim.join(", ")}): o MDF-e tem uma UF de descarregamento — emita um MDF-e por UF`);
    }
  }

  if (vazio(out.municipios_carrega)) {
    const vistos = new Map();
    for (const r of rotas) {
      if (r.origem.codigo_municipio && !vistos.has(r.origem.codigo_municipio)) {
        vistos.set(r.origem.codigo_municipio, {
          codigo_municipio: r.origem.codigo_municipio,
          nome_municipio: r.origem.nome_municipio,
        });
      }
    }
    if (vistos.size > 0) {
      out.municipios_carrega = [...vistos.values()];
      herdados.push("municípios de carregamento");
    }
  }

  if (out.caminhao_id == null && !texto(out.rodoviario?.placa)) {
    const id = unico(ctes.map((c) => c.caminhao_id ?? c.payload_json?.caminhao_id ?? null));
    if (id != null) {
      out.caminhao_id = Number(id);
      herdados.push("veículo");
    }
  }
  if (out.motorista_id == null && vazio(out.rodoviario?.condutores)) {
    const id = unico(ctes.map((c) => c.motorista_id ?? c.payload_json?.motorista_id ?? null));
    if (id != null) {
      out.motorista_id = Number(id);
      herdados.push("motorista");
    }
  }
  if (out.contrato_frete_id == null && !texto(out.inf_antt?.ciot)) {
    const id = unico(ctes.map((c) => c.contrato_frete_id ?? c.payload_json?.contrato_frete_id ?? null));
    if (id != null) {
      out.contrato_frete_id = Number(id);
      herdados.push("contrato de frete / CIOT");
    }
  }
  if (!texto(out.prod_pred?.descricao) && vazio(out.produto_predominante)) {
    const produto = unico(ctes.map((c) => texto(c.payload_json?.carga?.produto_predominante)));
    if (produto) {
      out.prod_pred = { ...(out.prod_pred ?? {}), descricao: produto };
      herdados.push("produto predominante");
    }
  }
  return { dto: out, herdados, conflitos };
}

/**
 * Sugestão de preenchimento do contrato de frete (CIOT) a partir de um CT-e:
 * destinatário, municípios de origem/destino e peso.
 */
export function contratoFreteSugeridoDoCte(cte = {}) {
  const p = cte.payload_json ?? {};
  const { origem, destino } = origemDestinoDoCte(p);
  const docDest = String(p.destinatario?.cnpj_cpf ?? p.destinatario?.cpf_cnpj ?? "").replace(/\D/g, "");
  return {
    cte_id: cte.id ?? null,
    caminhao_id: cte.caminhao_id ?? p.caminhao_id ?? null,
    cpf_cnpj_destinatario: docDest || null,
    codigo_municipio_origem: origem.codigo_municipio,
    codigo_municipio_destino: destino.codigo_municipio,
    peso_carga: p.carga?.peso ?? null,
    valor_carga: p.carga?.valor_carga ?? null,
  };
}
