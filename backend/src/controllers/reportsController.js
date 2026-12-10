import archiver from "archiver";
import prisma from "../lib/prisma.js";
import { ReportsService } from "../services/ReportsService.js";
import { ContadorService } from "../services/ContadorService.js";
import { logger } from "../utils/logger.js";
import { catchAsync } from "../utils/catchAsync.js";
import { costPerKmQuerySchema, pacoteContadorQuerySchema } from "../schemas/reportsSchema.js";
import { requireTenantId } from "../utils/tenant.js";

function converterDatasQuery(query) {
  const dataRegex = /^\d{2}\/\d{2}\/\d{4}$/;
  for (const key in query) {
    if (
      key.toLowerCase().includes("date") &&
      typeof query[key] === "string" &&
      dataRegex.test(query[key])
    ) {
      const [dia, mes, ano] = query[key].split("/");
      query[key] = `${ano}-${mes}-${dia}`;
    }
  }
  return query;
}

const actor = (req) => req.context?.user || {};

export const reportsController = {
  getPacoteContadorResumo: catchAsync(async (req, res) => {
    const tenantId = requireTenantId(req);
    const { mes } = pacoteContadorQuerySchema.parse(req.query);
    const data = await ContadorService.resumo(tenantId, actor(req), req.tenantFeatures, mes);
    res.status(200).json({ success: true, data });
  }),

  baixarPacoteContador: catchAsync(async (req, res) => {
    const tenantId = requireTenantId(req);
    const { mes } = pacoteContadorQuerySchema.parse(req.query);
    const tenant = await prisma.tenants.findUnique({ where: { id: tenantId }, select: { nome: true } });
    const pacote = await ContadorService.montar(tenantId, actor(req), req.tenantFeatures, mes, tenant?.nome);

    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="contador-${mes}.zip"`);
    const archive = archiver("zip", { zlib: { level: 9 } });
    archive.on("warning", (err) => logger.warn("archiver warning no pacote do contador", { message: err.message }));
    archive.on("error", (err) => {
      logger.error("Falha ao gerar o pacote do contador", { tenantId, mes, message: err.message });
      res.destroy(err);
    });
    archive.pipe(res);
    for (const t of pacote.textos) archive.append(t.conteudo, { name: t.nome });
    for (const a of pacote.arquivos) archive.file(a.absoluto, { name: a.nome });
    await archive.finalize();
  }),

  getOverview: catchAsync(async (req, res) => {
    const tenantId = requireTenantId(req);
    const data = await ReportsService.getOverview(tenantId);

    res.status(200).json({
      success: true,
      data,
    });
  }),

  getCostPerKm: catchAsync(async (req, res) => {
    const tenantId = requireTenantId(req);
    converterDatasQuery(req.query);
    const parsed = costPerKmQuerySchema.parse(req.query);
    const data = await ReportsService.getCostPerKm(tenantId, parsed);
    res.status(200).json({
      success: true,
      data,
    });
  }),

  getCostPerKmTrend: catchAsync(async (req, res) => {
    const tenantId = requireTenantId(req);
    converterDatasQuery(req.query);
    const parsed = costPerKmQuerySchema.parse(req.query);
    const data = await ReportsService.getCostPerKmTrend(tenantId, parsed);
    res.status(200).json({
      success: true,
      data,
    });
  }),
};
