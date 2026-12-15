import { config } from "../../../config/index.js";
import { logger } from "../../../utils/logger.js";

/**
 * Gerador oficial do IdOperacaoTransporte (o número do CIOT).
 *
 * O DCS PEF v1.2 (regra B4) exige que o código seja gerado "conforme padrão
 * definido pela ANTT, utilizando a DLL/Executável disponibilizada". A DLL
 * oficial (GeradorCIOTShared.dll, .NET Standard 2.0) roda no helper
 * ciot-helper/ — um serviço .NET separado, com uma rota só:
 *
 *   POST {FISCAL_CIOT_HELPER_URL}/ciot/id
 *   Authorization: Bearer {FISCAL_CIOT_HELPER_TOKEN}
 *   { "cnpj": "<CNPJ da transportadora>", "ambiente": "homologacao" | "producao" }
 *   → { "idOperacao": "<12 dígitos>" }
 *
 * O ambiente enviado sai de FISCAL_CIOT_URL (a mesma base usada para declarar),
 * e o helper recusa (409) se a DLL dele for de outro ambiente — assim o código
 * nunca nasce num ambiente e é declarado no outro.
 */

const TIMEOUT_MS = 45_000;
const ID_OPERACAO = /^\d{12}$/;

function indisponivel(message) {
  const err = new Error(message);
  err.statusCode = 503;
  return err;
}

/** Ambiente da declaração, pela base da API PEF (FISCAL_CIOT_URL). */
export function ambienteCiot(baseUrl = config.fiscal.ciotBaseUrl) {
  const base = String(baseUrl || "").toLowerCase();
  if (!base) return null;
  return base.includes("-hml") || base.includes("homolog") ? "homologacao" : "producao";
}

export class GeradorIdOperacaoAntt {
  static configurado() {
    return Boolean(config.fiscal.ciotHelperUrl && config.fiscal.ciotHelperToken);
  }

  /**
   * Gera um IdOperacaoTransporte para o CNPJ da transportadora.
   * @param {string} cnpj
   * @returns {Promise<string>}
   */
  static async gerar(cnpj) {
    if (!this.configurado()) {
      throw indisponivel(
        "Gerador de CIOT não configurado: defina FISCAL_CIOT_HELPER_URL e FISCAL_CIOT_HELPER_TOKEN.",
      );
    }
    const ambiente = ambienteCiot();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    let res;
    let corpo = null;
    try {
      res = await fetch(`${config.fiscal.ciotHelperUrl}/ciot/id`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.fiscal.ciotHelperToken}`,
        },
        body: JSON.stringify({
          cnpj: String(cnpj ?? "").replace(/\D/g, ""),
          ...(ambiente ? { ambiente } : {}),
        }),
        signal: ctrl.signal,
      });
      const text = await res.text();
      try {
        corpo = text ? JSON.parse(text) : null;
      } catch {
        corpo = null;
      }
    } catch (err) {
      logger.error("Helper do CIOT inacessível", { message: err.message });
      throw indisponivel(
        `Falha ao falar com o gerador de CIOT: ${err.name === "AbortError" ? "tempo esgotado" : err.message}`,
      );
    } finally {
      clearTimeout(timer);
    }

    const id = String(corpo?.idOperacao ?? "").trim();
    if (res.ok && ID_OPERACAO.test(id)) return id;

    logger.error("Helper do CIOT não devolveu código", {
      status: res.status,
      erro: corpo?.erro,
      detalhe: corpo?.detalhe,
    });
    if (res.status === 401) {
      throw indisponivel("O gerador de CIOT recusou o acesso. Confira FISCAL_CIOT_HELPER_TOKEN.");
    }
    if (res.status === 409) {
      throw indisponivel(
        `O gerador de CIOT está em outro ambiente que a declaração (${ambiente}). Confira CIOT_AMBIENTE no helper e FISCAL_CIOT_URL.`,
      );
    }
    throw indisponivel(
      corpo?.erro
        ? `${corpo.erro}${corpo.detalhe ? ` (${corpo.detalhe})` : ""}`
        : `O gerador de CIOT não devolveu o código da operação (HTTP ${res.status}).`,
    );
  }
}
