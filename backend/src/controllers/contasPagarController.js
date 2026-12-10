import { catchAsync } from "../utils/catchAsync.js";
import { requireTenantId } from "../utils/tenant.js";
import { ContasPagarService } from "../services/financeiro/ContasPagarService.js";
import { contaPagarSchema, listContasPagarQuerySchema, pagarContaSchema } from "../schemas/contasPagarSchema.js";

export const contasPagarController = {
  list: catchAsync(async (req, res) => {
    res.json({ success: true, data: await ContasPagarService.list(requireTenantId(req), listContasPagarQuerySchema.parse(req.query)) });
  }),
  fornecedores: catchAsync(async (req, res) => {
    res.json({ success: true, data: await ContasPagarService.fornecedores(requireTenantId(req)) });
  }),
  create: catchAsync(async (req, res) => {
    res.status(201).json({ success: true, data: await ContasPagarService.create(requireTenantId(req), contaPagarSchema.parse(req.body)) });
  }),
  pagar: catchAsync(async (req, res) => {
    res.json({ success: true, data: await ContasPagarService.pagar(requireTenantId(req), req.params.id, pagarContaSchema.parse(req.body)) });
  }),
  desfazer: catchAsync(async (req, res) => {
    res.json({ success: true, data: await ContasPagarService.desfazer(requireTenantId(req), req.params.id) });
  }),
};
