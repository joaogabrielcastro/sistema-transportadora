/**
 * Helpers para inputs numéricos com pontuação pt-BR.
 * Display: 598.245 ou 1.234,56
 * Valor emitido no onChange: string "crua" para parseInt/parseFloat (598245 / 1234.56)
 */

/**
 * Quantidade de casas decimais a partir de `step` HTML.
 * @param {string|number|undefined|null} step
 * @returns {number|null} null = inteiro
 */
export function decimalsFromStep(step) {
  if (step == null || step === "") return null;
  if (step === "any") return 6;
  const n = Number(step);
  if (!Number.isFinite(n) || n <= 0 || Number.isInteger(n)) return null;
  const s = String(step);
  const dot = s.indexOf(".");
  if (dot === -1) return null;
  return Math.min(6, s.length - dot - 1);
}

/**
 * Converte texto digitado (com pontuação BR) no valor cru do formulário.
 * @param {string} input
 * @param {{ maxDecimals?: number|null }} [opts]
 * @returns {string} "" | dígitos | "1234.56" | "1234."
 */
export function parseNumberInputValue(input, opts = {}) {
  const maxDecimals = opts.maxDecimals ?? null;
  if (input == null) return "";

  let raw = String(input).trim();
  if (!raw) return "";
  // Texto vindo do próprio campo (exibição pt-BR): "." é sempre milhar e "," é decimal.
  if (opts.groupingDots) raw = raw.replace(/\./g, "");

  // 0 casas = inteiro (senão o "." de milhar exibido seria relido como decimal).
  const allowDecimal = maxDecimals != null && maxDecimals > 0;
  const neg = raw.startsWith("-");
  let body = neg ? raw.slice(1) : raw;

  if (!allowDecimal) {
    const digits = body.replace(/\D/g, "");
    if (!digits) return "";
    const normalized = String(BigInt(digits)); // preserva inteiros grandes sem notação científica
    return neg ? `-${normalized}` : normalized;
  }

  // Aceita ponto ou vírgula como decimal; pontos de milhar são removidos
  // Estratégia: último separador ("," ou ".") com dígitos depois = decimal
  const lastComma = body.lastIndexOf(",");
  const lastDot = body.lastIndexOf(".");
  const decIdx = Math.max(lastComma, lastDot);

  let intDigits;
  let fracDigits = "";
  let hasDecSep = false;

  if (decIdx === -1) {
    intDigits = body.replace(/\D/g, "");
  } else {
    // Se o separador está no final ou parece decimal (poucos dígitos após)
    const after = body.slice(decIdx + 1).replace(/\D/g, "");
    const before = body.slice(0, decIdx).replace(/\D/g, "");
    // Milhar BR: ponto com exatamente 3 dígitos depois e mais pontos antes → trata como milhar
    const isThousandDot =
      body[decIdx] === "." &&
      after.length === 3 &&
      !body.slice(decIdx + 1).includes(",") &&
      lastComma === -1 &&
      body.indexOf(".") !== lastDot;

    if (isThousandDot) {
      intDigits = body.replace(/\D/g, "");
    } else {
      hasDecSep = true;
      intDigits = before;
      fracDigits = after.slice(0, maxDecimals);
    }
  }

  if (!intDigits && !hasDecSep) return "";
  if (!intDigits) intDigits = "0";

  // Remove zeros à esquerda
  intDigits = String(BigInt(intDigits || "0"));

  let out = intDigits;
  if (hasDecSep) {
    out += `.${fracDigits}`;
  }
  if (neg && out !== "0" && out !== "0.") {
    out = `-${out}`;
  }
  return out;
}

/**
 * Formata valor numérico (ou string crua) para exibição pt-BR.
 * @param {string|number|null|undefined} value
 * @param {{ maxDecimals?: number|null, useGrouping?: boolean }} [opts]
 *   `useGrouping: false` desliga o separador de milhar ("." pt-BR) na exibição.
 *   Só quem passa isso explicitamente muda de comportamento — o default segue
 *   agrupando, igual a antes. Motivo: com milhar aceso, ao continuar digitando
 *   um valor >= 1000 o "." de milhar que aparece no display é relido como
 *   separador decimal por `parseNumberInputValue`, e o campo "trava" (ex.: vira
 *   "1,00"). Campos que digitam valores grandes sem agrupamento (monetários /
 *   percentuais fiscais) passam `useGrouping: false` e não sofrem isso.
 */
export function formatNumberInputDisplay(value, opts = {}) {
  const maxDecimals = opts.maxDecimals ?? null;
  const useGrouping = opts.useGrouping !== false;
  if (value === null || value === undefined || value === "") return "";

  const raw = String(value).trim();
  if (!raw) return "";
  if (raw === "-") return "-";

  const neg = raw.startsWith("-");
  const body = neg ? raw.slice(1) : raw;
  const trailingDec = /[.,]$/.test(body);
  const allowDecimal = maxDecimals != null && maxDecimals > 0;

  const groupInt = (digitsStr) =>
    useGrouping
      ? new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(
          BigInt(digitsStr),
        )
      : String(BigInt(digitsStr));

  if (!allowDecimal) {
    const digits = body.replace(/\D/g, "");
    if (!digits) return neg ? "-" : "";
    const formatted = groupInt(digits);
    return neg ? `-${formatted}` : formatted;
  }

  const cleaned = body.replace(",", ".");
  const parts = cleaned.split(".");
  const intDigits = (parts[0] || "").replace(/\D/g, "") || (parts.length > 1 ? "0" : "");
  const fracDigits = (parts[1] || "").replace(/\D/g, "").slice(0, maxDecimals);
  const hasFracPart = parts.length > 1;

  if (!intDigits && !hasFracPart) return neg ? "-" : "";

  const intFormatted = groupInt(intDigits || "0");

  let out = neg ? `-${intFormatted}` : intFormatted;
  if (hasFracPart) {
    out += `,${fracDigits}`;
    if (trailingDec && fracDigits === "") {
      // já tem vírgula
    }
  }
  return out;
}

/**
 * Converte uma edição feita no campo (texto exibido antes → texto novo) no valor cru.
 *
 * Como a exibição usa "." de milhar, digitar ou apagar um caractere num valor como
 * "2.214" não pode fazer o "." virar decimal (o campo travava em "2,21").
 * Regras para edições de um caractere (digitar/apagar):
 * - o "." exibido é sempre milhar;
 * - "." ou "," digitado vira a vírgula decimal (ignorado se já houver vírgula).
 * Colar um valor inteiro (ex.: "1234.56") segue a leitura antiga, que reconhece o formato.
 * @param {string} prevDisplay texto que o campo mostrava
 * @param {string} nextText texto depois da edição
 * @param {{ maxDecimals?: number|null }} [opts]
 * @returns {string}
 */
export function parseNumberInputEdit(prevDisplay, nextText, opts = {}) {
  const prev = String(prevDisplay ?? "");
  let next = String(nextText ?? "");
  const allowDecimal = opts.maxDecimals != null && opts.maxDecimals > 0;
  const umCaractere = Math.abs(next.length - prev.length) <= 1;
  if (!umCaractere) return parseNumberInputValue(next, opts);

  if (allowDecimal && next.length === prev.length + 1) {
    let i = 0;
    while (i < prev.length && prev[i] === next[i]) i += 1;
    const typed = next[i];
    if (typed === "." || typed === ",") {
      next = prev.includes(",") ? prev : `${next.slice(0, i)},${next.slice(i + 1)}`;
    }
  }
  return parseNumberInputValue(next, { ...opts, groupingDots: true });
}
