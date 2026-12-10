import { Router } from "express";
import { contasPagarController as c } from "../controllers/contasPagarController.js";
import { requirePermission } from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/permissions.js";

/** Contas a pagar (gastos em aberto). Plano: requireFeature("contas_pagar") no app. */
const router = Router();
const read = requirePermission(P.GASTOS_READ);
const write = requirePermission(P.GASTOS_READ, P.GASTOS_WRITE);

router.get("/", read, c.list);
router.get("/fornecedores", read, c.fornecedores);
router.post("/", write, c.create);
router.post("/:id/pagar", write, c.pagar);
router.post("/:id/desfazer", write, c.desfazer);

export default router;
