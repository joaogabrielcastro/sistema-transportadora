import { catchAsync } from "../utils/catchAsync.js";
import { requireTenantId } from "../utils/tenant.js";
import { ClienteService } from "../services/clientes/ClienteService.js";
import { clienteSchema, clienteUpdateSchema, listClientesQuerySchema } from "../schemas/clienteSchema.js";

const actor = (req) => req.context?.user || {};

export const clientesController = {
  list: catchAsync(async (req, res) => {
    res.json({ success: true, data: await ClienteService.list(requireTenantId(req), actor(req), listClientesQuerySchema.parse(req.query)) });
  }),
  get: catchAsync(async (req, res) => {
    res.json({ success: true, data: await ClienteService.get(requireTenantId(req), actor(req), req.params.id) });
  }),
  create: catchAsync(async (req, res) => {
    res.status(201).json({ success: true, data: await ClienteService.create(requireTenantId(req), actor(req), clienteSchema.parse(req.body)) });
  }),
  update: catchAsync(async (req, res) => {
    res.json({ success: true, data: await ClienteService.update(requireTenantId(req), actor(req), req.params.id, clienteUpdateSchema.parse(req.body)) });
  }),
  remove: catchAsync(async (req, res) => {
    res.json({ success: true, data: await ClienteService.remove(requireTenantId(req), req.params.id) });
  }),
};
