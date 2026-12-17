/**
 * Lê planilhas de abastecimento (Excel ou CSV) e reconhece as colunas.
 * Sem regra de negócio: a conferência (placa, duplicado, valores) é do backend.
 */

export const CAMPOS_ABASTECIMENTO = [
  { key: "data", label: "Data", obrigatorio: true },
  { key: "placa", label: "Placa", obrigatorio: true },
  { key: "litros", label: "Litros", obrigatorio: true },
  { key: "valor", label: "Valor total (R$)", obrigatorio: true },
  { key: "km", label: "Km do painel", obrigatorio: false },
  { key: "posto", label: "Posto", obrigatorio: false },
  { key: "documento", label: "Nº da nota / cupom", obrigatorio: false },
];

const SINONIMOS = {
  data: ["data", "data abastecimento", "data do abastecimento", "data transacao", "data da transacao", "data/hora", "data hora", "dt", "emissao", "data emissao"],
  placa: ["placa", "placa do veiculo", "placa veiculo", "veiculo", "placa/veiculo"],
  litros: ["litros", "qtd litros", "quantidade litros", "quantidade", "qtd", "qtde", "volume", "litragem", "quantidade (l)", "litros abastecidos"],
  valor: ["valor total", "valor", "total", "valor (r$)", "valor r$", "valor da transacao", "valor transacao", "vlr total", "vlr", "valor pago"],
  km: ["km", "hodometro", "odometro", "quilometragem", "km atual", "km do veiculo", "km painel"],
  posto: ["posto", "nome do posto", "estabelecimento", "fornecedor", "razao social", "nome fantasia"],
  documento: ["nf", "nota", "nota fiscal", "numero nf", "n nf", "documento", "cupom", "cupom fiscal", "autorizacao"],
};

export const normalizarCabecalho = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[º°ª.:]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** { data: índice, placa: índice, ... } a partir do cabeçalho. */
export function detectarColunas(cabecalho) {
  const nomes = cabecalho.map(normalizarCabecalho);
  const usados = new Set();
  const mapa = {};
  for (const campo of Object.keys(SINONIMOS)) {
    const lista = SINONIMOS[campo];
    let idx = nomes.findIndex((n, i) => !usados.has(i) && lista.includes(n));
    if (idx < 0) {
      idx = nomes.findIndex((n, i) => {
        if (usados.has(i) || !n) return false;
        if (campo === "valor" && /(unit|preco|litro|desconto)/.test(n)) return false;
        if (campo === "litros" && /(valor|preco)/.test(n)) return false;
        return lista.some((s) => s.length >= 3 && n.includes(s));
      });
    }
    if (idx >= 0) {
      mapa[campo] = idx;
      usados.add(idx);
    }
  }
  return mapa;
}

/** Acha a linha de cabeçalho nas 10 primeiras (a que reconhece mais colunas obrigatórias). */
export function acharCabecalho(linhas) {
  let melhor = { indice: 0, mapa: {}, pontos: -1 };
  linhas.slice(0, 10).forEach((l, i) => {
    const mapa = detectarColunas(l);
    const pontos = ["data", "placa", "litros", "valor"].filter((k) => mapa[k] != null).length;
    if (pontos > melhor.pontos) melhor = { indice: i, mapa, pontos };
  });
  return melhor;
}

/** CSV com ; ou , e aspas. */
export function lerCsv(texto) {
  const t = String(texto ?? "").replace(/^\uFEFF/, "");
  const primeira = t.split(/\r?\n/, 1)[0] ?? "";
  const sep = (primeira.match(/;/g) || []).length >= (primeira.match(/,/g) || []).length ? ";" : ",";
  const linhas = [];
  let linha = [];
  let campo = "";
  let aspas = false;
  for (let i = 0; i < t.length; i += 1) {
    const ch = t[i];
    if (aspas) {
      if (ch === '"' && t[i + 1] === '"') {
        campo += '"';
        i += 1;
      } else if (ch === '"') aspas = false;
      else campo += ch;
    } else if (ch === '"') aspas = true;
    else if (ch === sep) {
      linha.push(campo);
      campo = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && t[i + 1] === "\n") i += 1;
      linha.push(campo);
      linhas.push(linha);
      linha = [];
      campo = "";
    } else campo += ch;
  }
  if (campo || linha.length) {
    linha.push(campo);
    linhas.push(linha);
  }
  return linhas.filter((l) => l.some((c) => String(c).trim() !== ""));
}

const valorCelula = (v) => {
  if (v == null) return "";
  if (v instanceof Date) {
    // Excel guarda a data sem fuso; usa a parte UTC.
    return v.toISOString().slice(0, 10);
  }
  if (typeof v === "object") {
    if ("result" in v) return valorCelula(v.result);
    if ("text" in v) return String(v.text);
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text).join("");
    return "";
  }
  return v;
};

/** Primeira aba do Excel → matriz de valores. */
export async function lerXlsx(arrayBuffer) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(arrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const linhas = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const valores = [];
    for (let c = 1; c <= row.cellCount; c += 1) valores.push(valorCelula(row.getCell(c).value));
    linhas.push(valores);
  });
  return linhas.filter((l) => l.some((c) => String(c).trim() !== ""));
}

/** Matriz + mapa de colunas → linhas para a API (linha = número na planilha). */
export function montarLinhas(matriz, indiceCabecalho, mapa) {
  const out = [];
  for (let i = indiceCabecalho + 1; i < matriz.length; i += 1) {
    const r = matriz[i];
    const pega = (k) => (mapa[k] != null && mapa[k] !== "" ? r[Number(mapa[k])] ?? "" : "");
    const linha = { linha: i + 1 };
    for (const { key } of CAMPOS_ABASTECIMENTO) linha[key] = typeof pega(key) === "number" ? pega(key) : String(pega(key)).trim();
    if (!linha.placa && !linha.litros && !linha.valor) continue; // linha vazia
    if (!linha.placa && r.some((c) => /^(total|soma|subtotal)\b/.test(normalizarCabecalho(c)))) continue; // linha de total
    out.push(linha);
  }
  return out;
}
