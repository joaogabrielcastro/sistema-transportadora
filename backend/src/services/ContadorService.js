import fs from "node:fs/promises";
import prisma from "../lib/prisma.js";
import { PERMISSIONS, hasPermission } from "../utils/permissions.js";
import { MDFE_STATUS } from "./fiscal/fiscalStatus.js";
import {
  nomeArquivoDoc,
  resolverCaminhoAbsoluto,
} from "./fiscal/FiscalDownloadService.js";

/**
 * Pacote mensal para o contador: um .zip com os XML e PDF de CT-e e MDF-e do
 * mês, planilhas de resumo (CSV que abre no Excel) e a planilha de gastos.
 */

/** Documentos que valem para a contabilidade (autorizados, encerrados ou cancelados). */
const STATUS_DOC = [MDFE_STATUS.PROCESSADO, MDFE_STATUS.ENCERRADO, MDFE_STATUS.CANCELADO];

const STATUS_LABEL = {
  processado: "Autorizado",
  encerrado: "Encerrado",
  cancelado: "Cancelado",
};

function httpError(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

/**
 * "AAAA-MM" → início e fim do mês no horário de Brasília (UTC-3, sem horário de verão).
 * @param {string} mes
 */
export function periodoDoMes(mes) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(mes || ""));
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) {
    throw httpError("Informe o mês no formato AAAA-MM.", 400);
  }
  const ano = Number(m[1]);
  const mesN = Number(m[2]);
  const inicio = new Date(Date.UTC(ano, mesN - 1, 1, 3, 0, 0));
  const fim = new Date(Date.UTC(ano, mesN, 1, 3, 0, 0));
  // Colunas DATE (ex.: gastos.data_gasto) chegam como meia-noite UTC.
  const inicioDia = new Date(Date.UTC(ano, mesN - 1, 1));
  const fimDia = new Date(Date.UTC(ano, mesN, 1));
  return { inicio, fim, inicioDia, fimDia };
}

/** Célula CSV com ";" (padrão do Excel em português). */
function cel(v) {
  if (v == null) return "";
  const s = String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Número com vírgula decimal, sem separador de milhar (o Excel lê como número). */
function num(v, casas = 2) {
  if (v == null || v === "") return "";
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(casas).replace(".", ",") : "";
}

/** Data e hora de Brasília: "dd/mm/aaaa hh:mm" (ou só a data). */
function dataBr(d, comHora = false) {
  if (!d) return "";
  // Data sem hora (coluna DATE) não pode ser deslocada pelo fuso.
  const opts = { timeZone: comHora ? "America/Sao_Paulo" : "UTC", day: "2-digit", month: "2-digit", year: "numeric" };
  if (comHora) Object.assign(opts, { hour: "2-digit", minute: "2-digit", hour12: false });
  return new Intl.DateTimeFormat("pt-BR", opts).format(new Date(d)).replace(",", "");
}

/** CSV com BOM UTF-8 para o Excel acertar os acentos. */
export function montarCsv(cabecalho, linhas) {
  const corpo = [cabecalho, ...linhas].map((l) => l.map(cel).join(";")).join("\r\n");
  return `\uFEFF${corpo}\r\n`;
}

const emissaoNoMes = (inicio, fim) => ({
  OR: [
    { data_emissao: { gte: inicio, lt: fim } },
    { data_emissao: null, autorizado_em: { gte: inicio, lt: fim } },
  ],
});

export class ContadorService {
  /** O que entra conforme as permissões e os módulos da empresa. */
  static escopo(actor, features = {}) {
    const fiscal = features.transporte_fiscal === true;
    return {
      cte: fiscal && hasPermission(actor.permissions, PERMISSIONS.CTE_READ),
      mdfe: fiscal && hasPermission(actor.permissions, PERMISSIONS.MDFE_READ),
      gastos: hasPermission(actor.permissions, PERMISSIONS.GASTOS_READ),
    };
  }

  static async carregar(tenantId, mes, escopo) {
    const { inicio, fim, inicioDia, fimDia } = periodoDoMes(mes);
    const tid = Number(tenantId);
    const [ctes, mdfes, gastos] = await Promise.all([
      escopo.cte
        ? prisma.fiscal_ctes.findMany({
            where: { tenant_id: tid, status: { in: STATUS_DOC }, ...emissaoNoMes(inicio, fim) },
            orderBy: [{ data_emissao: "asc" }, { id: "asc" }],
            select: {
              id: true, numero: true, serie: true, chave_acesso: true, status: true, cliente_id: true,
              data_emissao: true, autorizado_em: true, valor_frete: true, valor_carga: true, uf_ini: true, uf_fim: true,
              icms_cst: true, icms_base: true, icms_aliquota: true, icms_valor: true,
              cancelado_em: true, cancelado_protocolo: true, numero_protocolo: true, xml_path: true, pdf_path: true,
            },
          })
        : [],
      escopo.mdfe
        ? prisma.fiscal_mdfes.findMany({
            where: { tenant_id: tid, status: { in: STATUS_DOC }, ...emissaoNoMes(inicio, fim) },
            orderBy: [{ data_emissao: "asc" }, { id: "asc" }],
            select: {
              id: true, numero: true, serie: true, chave_acesso: true, status: true, data_emissao: true,
              autorizado_em: true, numero_protocolo: true, ide_uf_ini: true, ide_uf_fim: true, tot_qcte: true,
              tot_valor_carga: true, encerrado_em: true, cancelado_em: true, cancelado_protocolo: true,
              xml_path: true, pdf_path: true, caminhao_id: true,
            },
          })
        : [],
      escopo.gastos
        ? prisma.gastos.findMany({
            where: { tenant_id: tid, data_gasto: { gte: inicioDia, lt: fimDia } },
            orderBy: [{ data_gasto: "asc" }, { id: "asc" }],
            select: {
              id: true, data_gasto: true, valor: true, descricao: true, empresa: true, quantidade_combustivel: true,
              km_registro: true, status_pagamento: true, data_vencimento: true,
              caminhoes: { select: { placa: true } },
              tipos_gastos: { select: { nome_tipo: true } },
              viagens: { select: { numero: true } },
            },
          })
        : [],
    ]);
    const clienteIds = [...new Set(ctes.map((c) => c.cliente_id).filter(Boolean))];
    const caminhaoIds = [...new Set(mdfes.map((m) => m.caminhao_id).filter(Boolean))];
    const [clientes, caminhoes] = await Promise.all([
      clienteIds.length
        ? prisma.fiscal_clientes.findMany({ where: { tenant_id: tid, id: { in: clienteIds } }, select: { id: true, razao_social: true, cnpj_cpf: true } })
        : [],
      caminhaoIds.length
        ? prisma.caminhoes.findMany({ where: { tenant_id: tid, id: { in: caminhaoIds } }, select: { id: true, placa: true } })
        : [],
    ]);
    return {
      ctes,
      mdfes,
      gastos,
      clientes: new Map(clientes.map((c) => [c.id, c])),
      placas: new Map(caminhoes.map((c) => [c.id, c.placa])),
    };
  }

  /** Prévia: quantos documentos e quanto em gastos entram no pacote. */
  static async resumo(tenantId, actor, features, mes) {
    const escopo = this.escopo(actor, features);
    const { ctes, mdfes, gastos } = await this.carregar(tenantId, mes, escopo);
    const soma = (arr, f) => Math.round(arr.reduce((t, x) => t + Number(x[f] ?? 0), 0) * 100) / 100;
    const ativos = ctes.filter((c) => c.status !== "cancelado");
    return {
      mes,
      escopo,
      cte: escopo.cte
        ? { qtd: ctes.length, cancelados: ctes.length - ativos.length, valor_frete: soma(ativos, "valor_frete"), icms: soma(ativos, "icms_valor") }
        : null,
      mdfe: escopo.mdfe
        ? { qtd: mdfes.length, cancelados: mdfes.filter((m) => m.status === "cancelado").length }
        : null,
      gastos: escopo.gastos ? { qtd: gastos.length, total: soma(gastos, "valor") } : null,
    };
  }

  /**
   * Monta as entradas do zip: arquivos do disco e textos gerados.
   * @returns {Promise<{ arquivos: {nome:string, absoluto:string}[], textos: {nome:string, conteudo:string}[] }>}
   */
  static async montar(tenantId, actor, features, mes, empresaNome = "") {
    const escopo = this.escopo(actor, features);
    if (!escopo.cte && !escopo.mdfe && !escopo.gastos) {
      throw httpError("Sem permissão para ver documentos fiscais ou gastos.", 403);
    }
    const { ctes, mdfes, gastos, clientes, placas } = await this.carregar(tenantId, mes, escopo);
    const arquivos = [];
    const faltando = [];

    const juntarArquivos = async (docs, pasta, label) => {
      for (const d of docs) {
        for (const formato of ["xml", "pdf"]) {
          const rel = formato === "xml" ? d.xml_path : d.pdf_path;
          const rotulo = `${label} ${[d.numero, d.serie].filter(Boolean).join("/") || d.id}`;
          if (!rel) {
            faltando.push(`${rotulo}: ${formato.toUpperCase()} não gravado`);
            continue;
          }
          try {
            const absoluto = resolverCaminhoAbsoluto(rel);
            await fs.access(absoluto);
            const sub = d.status === "cancelado" ? `${pasta}/cancelados` : pasta;
            arquivos.push({ nome: `${sub}/${formato}/${nomeArquivoDoc(d, formato)}`, absoluto });
          } catch {
            faltando.push(`${rotulo}: arquivo ${formato.toUpperCase()} ausente no servidor`);
          }
        }
      }
    };
    await juntarArquivos(ctes, "CT-e", "CT-e");
    await juntarArquivos(mdfes, "MDF-e", "MDF-e");

    const textos = [];
    if (escopo.cte) {
      textos.push({
        nome: "CT-e/resumo-cte.csv",
        conteudo: montarCsv(
          ["Número", "Série", "Chave de acesso", "Emissão", "Situação", "Tomador", "CNPJ/CPF do tomador", "UF início", "UF fim",
            "Valor do frete", "Valor da carga", "CST ICMS", "Base ICMS", "Alíquota ICMS", "Valor ICMS", "Protocolo", "Cancelado em", "Protocolo do cancelamento"],
          ctes.map((c) => {
            const cli = clientes.get(c.cliente_id);
            return [
              c.numero, c.serie, c.chave_acesso, dataBr(c.data_emissao ?? c.autorizado_em, true), STATUS_LABEL[c.status] ?? c.status,
              cli?.razao_social, cli?.cnpj_cpf, c.uf_ini, c.uf_fim, num(c.valor_frete), num(c.valor_carga), c.icms_cst,
              num(c.icms_base), num(c.icms_aliquota), num(c.icms_valor), c.numero_protocolo, dataBr(c.cancelado_em, true), c.cancelado_protocolo,
            ];
          }),
        ),
      });
    }
    if (escopo.mdfe) {
      textos.push({
        nome: "MDF-e/resumo-mdfe.csv",
        conteudo: montarCsv(
          ["Número", "Série", "Chave de acesso", "Emissão", "Situação", "Placa", "UF início", "UF fim", "Qtd. CT-e",
            "Valor da carga", "Protocolo", "Encerrado em", "Cancelado em", "Protocolo do cancelamento"],
          mdfes.map((m) => [
            m.numero, m.serie, m.chave_acesso, dataBr(m.data_emissao ?? m.autorizado_em, true), STATUS_LABEL[m.status] ?? m.status,
            placas.get(m.caminhao_id), m.ide_uf_ini, m.ide_uf_fim, m.tot_qcte, num(m.tot_valor_carga), m.numero_protocolo,
            dataBr(m.encerrado_em, true), dataBr(m.cancelado_em, true), m.cancelado_protocolo,
          ]),
        ),
      });
    }
    if (escopo.gastos) {
      textos.push({
        nome: "gastos.csv",
        conteudo: montarCsv(
          ["Data", "Placa", "Categoria", "Descrição", "Fornecedor", "Valor", "Litros", "Km", "Viagem nº", "Pagamento", "Vencimento"],
          gastos.map((g) => [
            dataBr(g.data_gasto), g.caminhoes?.placa, g.tipos_gastos?.nome_tipo, g.descricao, g.empresa, num(g.valor),
            num(g.quantidade_combustivel, 3), g.km_registro, g.viagens?.numero, g.status_pagamento, dataBr(g.data_vencimento),
          ]),
        ),
      });
    }

    const totalGastos = gastos.reduce((t, g) => t + Number(g.valor ?? 0), 0);
    const [ano, mesN] = mes.split("-");
    const leia = [
      `Pacote para o contador — ${mesN}/${ano}${empresaNome ? ` — ${empresaNome}` : ""}`,
      `Gerado em ${dataBr(new Date(), true)} (horário de Brasília) pelo ATrack.`,
      "",
      escopo.cte ? `CT-e: ${ctes.length} documento(s), ${ctes.filter((c) => c.status === "cancelado").length} cancelado(s). XML e PDF em CT-e/xml e CT-e/pdf; cancelados em CT-e/cancelados.` : null,
      escopo.mdfe ? `MDF-e: ${mdfes.length} documento(s), ${mdfes.filter((m) => m.status === "cancelado").length} cancelado(s). XML e PDF em MDF-e/xml e MDF-e/pdf.` : null,
      escopo.gastos ? `Gastos: ${gastos.length} lançamento(s), total R$ ${totalGastos.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (gastos.csv).` : null,
      "",
      "As planilhas .csv abrem no Excel (separador ponto e vírgula).",
      "Entram os documentos emitidos no mês (autorizados, encerrados e cancelados).",
      faltando.length ? "" : null,
      faltando.length ? "Arquivos que NÃO entraram no pacote:" : null,
      ...faltando.map((f) => `  - ${f}`),
    ].filter((l) => l !== null);
    textos.push({ nome: "LEIA-ME.txt", conteudo: `${leia.join("\r\n")}\r\n` });

    return { arquivos, textos, escopo };
  }
}
