import { AbastecimentoImportService } from "../services/AbastecimentoImportService.js";
import { gastosModel } from "../models/gastosModel.js";
import { gastoSchema, gastoUpdateSchema } from "../schemas/gastoSchema.js";
import { catchAsync } from "../utils/catchAsync.js";
import { GastoService } from "../services/GastoService.js";
import { CombustivelNfeService } from "../services/NfeXmlService.js";
import { normalizeDatesForDb } from "../utils/dates.js";
import { parseListLimit } from "../utils/listLimits.js";
import { requireTenantId } from "../utils/tenant.js";

export const gastosController = {
  createGasto: catchAsync(async (req, res) => {
    const tenantId = requireTenantId(req);
    const gastoValidado = gastoSchema.parse(req.body);
    const novoGasto = await GastoService.createWithCaminhaoUpdate(
      tenantId,
      normalizeDatesForDb(gastoValidado),
    );

    res.status(201).json({
      success: true,
      data: novoGasto,
      message: "Gasto criado com sucesso",
    });
  }),

  getAllGastos: catchAsync(async (req, res) => {
    const tenantId = requireTenantId(req);
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseListLimit(req.query.limit, 10);
    const { caminhaoId } = req.query;

    const { data, count } = await gastosModel.getAll(tenantId, {
      page,
      limit,
      caminhaoId,
    });

    res.status(200).json({
      success: true,
      data,
      pagination: {
        totalPages: Math.ceil(count / limit),
        currentPage: page,
        totalItems: count,
        itemsPerPage: limit,
      },
    });
  }),

  getGastoById: catchAsync(async (req, res) => {
    const tenantId = requireTenantId(req);
    const gasto = await gastosModel.getById(tenantId, req.params.id);
    if (!gasto) {
      return res
        .status(404)
        .json({ success: false, error: "Gasto não encontrado." });
    }

    res.status(200).json({ success: true, data: gasto });
  }),

  getGastosByCaminhao: catchAsync(async (req, res) => {
    const tenantId = requireTenantId(req);
    const { id } = req.params;
    const limit = parseListLimit(req.query.limit);
    const result = await gastosModel.getByCaminhaoId(tenantId, id, { limit });
    res.status(200).json({
      success: true,
      data: result.data,
      meta: {
        total: result.total,
        limit: result.limit,
        truncated: result.truncated,
      },
    });
  }),

  updateGasto: catchAsync(async (req, res) => {
    const tenantId = requireTenantId(req);
    const gastoValidado = gastoUpdateSchema.parse(req.body);
    const gastoAtualizado = await GastoService.updateWithCaminhaoUpdate(
      tenantId,
      req.params.id,
      normalizeDatesForDb(gastoValidado),
    );
    res.status(200).json({
      success: true,
      data: gastoAtualizado,
      message: "Gasto atualizado com sucesso",
    });
  }),

  deleteGasto: catchAsync(async (req, res) => {
    const tenantId = requireTenantId(req);
    await GastoService.deleteWithKmSync(tenantId, req.params.id);
    res.status(204).send();
  }),

  getConsumoCombustivel: catchAsync(async (req, res) => {
    const tenantId = requireTenantId(req);
    const consumoData = await gastosModel.getConsumoCombustivel(
      tenantId,
      req.params.id,
    );
    res.status(200).json({ success: true, data: consumoData });
  }),

  previewXmlCombustivel: catchAsync(async (req, res) => {
    const file = req.file || req.files?.xml?.[0];
    if (!file?.buffer) {
      const err = new Error("Envie o arquivo XML da NF-e do posto.");
      err.statusCode = 400;
      throw err;
    }
    const data = CombustivelNfeService.preview(file.buffer.toString("utf8"));
    res.json({ success: true, data });
  }),

  importarXmlCombustivel: catchAsync(async (req, res) => {
    const tenantId = requireTenantId(req);
    const file = req.file || req.files?.xml?.[0];
    if (!file?.buffer) {
      const err = new Error("Envie o arquivo XML da NF-e do posto.");
      err.statusCode = 400;
      throw err;
    }
    const caminhaoId = req.body?.caminhao_id || req.query?.caminhao_id;
    const data = await CombustivelNfeService.importar(
      tenantId,
      file.buffer.toString("utf8"),
      { caminhao_id: caminhaoId },
    );
    res.status(201).json({
      success: true,
      data,
      message: "Abastecimento lançado a partir do XML da NF-e.",
    });
  }),

  analisarImportacaoAbastecimentos: catchAsync(async (req, res) => {
    const tenantId = requireTenantId(req);
    const data = await AbastecimentoImportService.analisar(tenantId, req.body?.linhas);
    res.json({ success: true, data });
  }),

  importarAbastecimentos: catchAsync(async (req, res) => {
    const tenantId = requireTenantId(req);
    const data = await AbastecimentoImportService.importar(tenantId, req.body?.linhas);
    res.status(201).json({
      success: true,
      data,
      message: `${data.importados} abastecimento(s) importado(s).`,
    });
  }),
};
