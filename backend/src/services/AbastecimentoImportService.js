import prisma from "../lib/prisma.js";
import { GastoService } from "./GastoService.js";
import { resolveCombustivelTipoId } from "../utils/tiposGastos.js";

export const MAX_LINHAS_IMPORTACAO = 1000;

const badRequest = (message) => {
  const err = new Error(message);
  err.statusCode = 400;
  throw err;
};

const limpa = (v) => (v == null ? "" : String(v).trim());

export const normalizaPlaca = (v) => limpa(v).toUpperCase().replace(/[^A-Z0-9]/g, "");

/** "1.234,56", "1234.56", "R$ 1.234,5", 1234.56 → número; vazio/ inválido → null. */
export function numeroBr(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = limpa(v).replace(/[R$\sL]/gi, "");
  if (!s) return null;
  const virgula = s.lastIndexOf(",");
  const ponto = s.lastIndexOf(".");
  if (virgula > -1 && ponto > -1) {
    s = virgula > ponto ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (virgula > -1) {
    s = s.replace(",", ".");
  } else if (ponto > -1 && /^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, "");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** "31/12/2026", "31/12/26", "2026-12-31", "2026-12-31T10:00" → "2026-12-31"; inválida → null. */
export function dataIso(v) {
  const s = limpa(v);
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  let ano;
  let mes;
  let dia;
  if (m) {
    [, ano, mes, dia] = m;
  } else {
    m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\b/);
    if (!m) return null;
    [, dia, mes, ano] = m;
    if (ano.length === 2) ano = `20${ano}`;
  }
  const d = new Date(Date.UTC(Number(ano), Number(mes) - 1, Number(dia)));
  if (
    d.getUTCFullYear() !== Number(ano) ||
    d.getUTCMonth() !== Number(mes) - 1 ||
    d.getUTCDate() !== Number(dia)
  ) {
    return null;
  }
  return d.toISOString().slice(0, 10);
}

const chaveDup = (caminhaoId, data, litros, valor) =>
  `${caminhaoId}|${data}|${Number(litros).toFixed(3)}|${Number(valor).toFixed(2)}`;

export class AbastecimentoImportService {
  /**
   * Confere as linhas sem gravar nada.
   * Linha: { linha, data, placa, litros, valor, km?, posto?, documento? }
   */
  static async analisar(tenantId, linhas) {
    if (!Array.isArray(linhas) || linhas.length === 0) {
      badRequest("A planilha não tem linhas para importar.");
    }
    if (linhas.length > MAX_LINHAS_IMPORTACAO) {
      badRequest(`Importe no máximo ${MAX_LINHAS_IMPORTACAO} linhas por vez.`);
    }
    const tid = Number(tenantId);
    const caminhoes = await prisma.caminhoes.findMany({
      where: { tenant_id: tid },
      select: { id: true, placa: true, km_atual: true },
    });
    const porPlaca = new Map(caminhoes.map((c) => [normalizaPlaca(c.placa), c]));

    const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    const prontas = linhas.map((l, i) => {
      const numeroLinha = Number(l?.linha) || i + 2;
      const erros = [];
      const data = dataIso(l?.data);
      if (!data) erros.push("data inválida");
      else if (data > hoje) erros.push("data no futuro");
      const placa = normalizaPlaca(l?.placa);
      const caminhao = placa ? porPlaca.get(placa) : null;
      if (!placa) erros.push("sem placa");
      else if (!caminhao) erros.push(`placa ${placa} não está na frota`);
      const litros = numeroBr(l?.litros);
      if (litros == null || litros <= 0) erros.push("litros inválidos");
      else if (litros > 3000) erros.push("mais de 3.000 litros");
      const valor = numeroBr(l?.valor);
      if (valor == null || valor <= 0) erros.push("valor inválido");
      else if (valor > 99_999_999) erros.push("valor alto demais");
      let km = null;
      if (limpa(l?.km)) {
        const k = numeroBr(l.km);
        if (k == null || k < 0 || k > 9_999_999) erros.push("km inválido");
        else km = Math.round(k);
      }
      return {
        linha: numeroLinha,
        data,
        placa,
        caminhao_id: caminhao?.id ?? null,
        litros,
        valor,
        km,
        posto: limpa(l?.posto).slice(0, 160) || null,
        documento: limpa(l?.documento).slice(0, 60) || null,
        preco_litro: litros && valor ? Math.round((valor / litros) * 1000) / 1000 : null,
        status: erros.length ? "erro" : "ok",
        motivo: erros.join("; ") || null,
      };
    });

    // Duplicados: mesmo caminhão, dia, litros e valor (no arquivo ou já lançado).
    const validas = prontas.filter((p) => p.status === "ok");
    if (validas.length) {
      const datas = validas.map((p) => p.data).sort();
      const existentes = await prisma.gastos.findMany({
        where: {
          tenant_id: tid,
          caminhao_id: { in: [...new Set(validas.map((p) => p.caminhao_id))] },
          quantidade_combustivel: { gt: 0 },
          data_gasto: {
            gte: new Date(`${datas[0]}T00:00:00Z`),
            lte: new Date(`${datas[datas.length - 1]}T00:00:00Z`),
          },
        },
        select: { id: true, caminhao_id: true, data_gasto: true, quantidade_combustivel: true, valor: true },
      });
      const noBanco = new Map(
        existentes.map((g) => [
          chaveDup(g.caminhao_id, g.data_gasto.toISOString().slice(0, 10), g.quantidade_combustivel, g.valor),
          g.id,
        ]),
      );
      const noArquivo = new Map();
      for (const p of validas) {
        const k = chaveDup(p.caminhao_id, p.data, p.litros, p.valor);
        if (noBanco.has(k)) {
          p.status = "duplicado";
          p.motivo = `já lançado (gasto #${noBanco.get(k)})`;
        } else if (noArquivo.has(k)) {
          p.status = "duplicado";
          p.motivo = `repetido na planilha (linha ${noArquivo.get(k)})`;
        } else {
          noArquivo.set(k, p.linha);
        }
      }
    }

    const ok = prontas.filter((p) => p.status === "ok");
    return {
      linhas: prontas,
      resumo: {
        total: prontas.length,
        ok: ok.length,
        erros: prontas.filter((p) => p.status === "erro").length,
        duplicados: prontas.filter((p) => p.status === "duplicado").length,
        litros: Math.round(ok.reduce((s, p) => s + p.litros, 0) * 100) / 100,
        valor: Math.round(ok.reduce((s, p) => s + p.valor, 0) * 100) / 100,
      },
    };
  }

  /** Grava só as linhas válidas e não duplicadas. Linhas com problema ficam de fora. */
  static async importar(tenantId, linhas) {
    const tipoId = await resolveCombustivelTipoId();
    if (!tipoId) badRequest("Cadastre o tipo de gasto Combustível antes de importar.");
    const analise = await this.analisar(tenantId, linhas);
    const ok = analise.linhas
      .filter((p) => p.status === "ok")
      // Em ordem de data e km, para o km do caminhão avançar certo.
      .sort((a, b) => a.data.localeCompare(b.data) || (a.km ?? 0) - (b.km ?? 0));

    const criados = [];
    for (const p of ok) {
      const g = await GastoService.createWithCaminhaoUpdate(tenantId, {
        caminhao_id: p.caminhao_id,
        tipo_gasto_id: tipoId,
        data_gasto: new Date(`${p.data}T00:00:00Z`),
        valor: p.valor,
        quantidade_combustivel: p.litros,
        km_registro: p.km,
        fornecedor: p.posto,
        descricao: `Abastecimento importado${p.posto ? ` — ${p.posto}` : ""}${p.documento ? ` (doc. ${p.documento})` : ""}`.slice(0, 500),
        status_pagamento: "pago",
        detalhes: {
          origem: "importacao_planilha",
          posto: p.posto ?? "",
          preco_litro: p.preco_litro ?? "",
          documento: p.documento ?? "",
        },
      });
      criados.push(g.id);
    }
    return { ...analise.resumo, importados: criados.length, ids: criados };
  }
}
