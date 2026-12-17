import { catchAsync } from "../utils/catchAsync.js";
import { requireTenantId } from "../utils/tenant.js";
import { ParadaService } from "../services/paradas/ParadaService.js";
import { liberarParadaSchema, listParadasQuerySchema, paradaSchema, paradaUpdateSchema } from "../schemas/paradaSchema.js";

const actor = (req) => req.context?.user || {};

export const paradasController = {
  list: catchAsync(async (req, res) => {
    res.json({ success: true, data: await ParadaService.list(requireTenantId(req), listParadasQuerySchema.parse(req.query)) });
  }),
  disponibilidade: catchAsync(async (req, res) => {
    res.json({ success: true, data: await ParadaService.disponibilidade(requireTenantId(req)) });
  }),
  create: catchAsync(async (req, res) => {
    res.status(201).json({ success: true, data: await ParadaService.create(requireTenantId(req), actor(req), paradaSchema.parse(req.body)) });
  }),
  update: catchAsync(async (req, res) => {
    res.json({ success: true, data: await ParadaService.update(requireTenantId(req), req.params.id, paradaUpdateSchema.parse(req.body)) });
  }),
  liberar: catchAsync(async (req, res) => {
    res.json({ success: true, data: await ParadaService.liberar(requireTenantId(req), actor(req), req.params.id, liberarParadaSchema.parse(req.body || {})) });
  }),
  remove: catchAsync(async (req, res) => {
    res.json({ success: true, data: await ParadaService.remove(requireTenantId(req), req.params.id) });
  }),
};
