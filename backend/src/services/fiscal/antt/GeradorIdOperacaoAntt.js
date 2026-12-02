import { config } from "../../../config/index.js";
import { logger } from "../../../utils/logger.js";

/**
 * Gerador oficial do IdOperacaoTransporte (o número do CIOT).
 *
 * O DCS PEF v1.2 (regra B4) exige que o código seja gerado "conforme padrão
 * definido pela ANTT, utilizando a DLL/Executável disponibilizada". A DLL
 * oficial (GeradorCIOTShared.dll, .NET Standard 2.0) não calcula nada
 * localmente: ela chama um serviço da ANTT em dois passos —
 *
 *   1. POST {base}/token   header `chave: <chave da ANTT>`, corpo `{}`
 *      → `{ "token": "..." }` (a DLL reusa por 59 minutos)
 *   2. POST {base}/gerar   header `Authorization: Bearer <token>`,
 *      corpo `{ "cnpj": "<CNPJ da transportadora>" }`
 *      → `{ "dados": { "ciot": "..." } }` (ou `Dados.CIOT`)
 *
 * Este módulo faz o mesmo em Node. Base e chave vêm de variáveis de ambiente
 * (FISCAL_CIOT_GERADOR_URL / FISCAL_CIOT_GERADOR_CHAVE) — a chave nunca fica
 * no repositório. Valores de base publicados pela ANTT na DLL:
 *   homologação: https://appservices-hml.antt.gov.br/pefServices
 *   produção:    https://mtcuybq605.execute-api.sa-east-1.amazonaws.com/api-ciot-prd/GeradorCIOT
 */

const TOKEN_TTL_MS = 59 * 60 * 1000;
const TIMEOUT_MS = 30_000;

let cache = { base: null, token: null, expira: 0 };

function indisponivel(message) {
  const err = new Error(message);
  err.statusCode = 503;
  return err;
}

async function postJson(url, body, headers) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, json, text };
  } catch (err) {
    throw indisponivel(
      `Falha ao falar com o gerador de CIOT da ANTT: ${err.name === "AbortError" ? "tempo esgotado" : err.message}`,
    );
  } finally {
    clearTimeout(timer);
  }
}

/** Extrai o CIOT da resposta do /gerar (mesma ordem da DLL). */
export function extrairCiotGerado(resposta) {
  if (resposta?.json && typeof resposta.json === "object") {
    const j = resposta.json;
    const v = j?.dados?.ciot ?? j?.Dados?.CIOT;
    if (v != null && String(v).trim()) return String(v).trim();
    return null;
  }
  const bruto = String(resposta?.text ?? "").trim().replace(/^"+|"+$/g, "");
  return bruto || null;
}

export class GeradorIdOperacaoAntt {
  static configurado() {
    return Boolean(config.fiscal.ciotGeradorUrl && config.fiscal.ciotGeradorChave);
  }

  static limparCache() {
    cache = { base: null, token: null, expira: 0 };
  }

  static async token() {
    const base = config.fiscal.ciotGeradorUrl;
    if (cache.base === base && cache.token && Date.now() < cache.expira) {
      return cache.token;
    }
    const r = await postJson(`${base}/token`, {}, { chave: config.fiscal.ciotGeradorChave });
    const token = r.json?.token;
    if (!r.ok || !token) {
      logger.error("Gerador de CIOT da ANTT recusou o token", { status: r.status });
      throw indisponivel(
        `O gerador de CIOT da ANTT não liberou acesso (HTTP ${r.status}). Confira FISCAL_CIOT_GERADOR_CHAVE.`,
      );
    }
    cache = { base, token, expira: Date.now() + TOKEN_TTL_MS };
    return token;
  }

  /**
   * Gera um IdOperacaoTransporte para o CNPJ da transportadora.
   * @param {string} cnpj
   * @returns {Promise<string>}
   */
  static async gerar(cnpj) {
    if (!this.configurado()) {
      throw indisponivel(
        "Gerador de CIOT da ANTT não configurado: defina FISCAL_CIOT_GERADOR_URL e FISCAL_CIOT_GERADOR_CHAVE.",
      );
    }
    const base = config.fiscal.ciotGeradorUrl;
    const token = await this.token();
    const r = await postJson(
      `${base}/gerar`,
      { cnpj: String(cnpj ?? "").replace(/\D/g, "") },
      { Authorization: `Bearer ${token}` },
    );
    if (r.status === 401 || r.status === 403) this.limparCache();
    const ciot = r.ok ? extrairCiotGerado(r) : null;
    if (!ciot) {
      logger.error("Gerador de CIOT da ANTT não devolveu código", {
        status: r.status,
        corpo: String(r.text ?? "").slice(0, 300),
      });
      throw indisponivel(
        `O gerador de CIOT da ANTT não devolveu o código da operação (HTTP ${r.status}).`,
      );
    }
    return ciot;
  }
}
