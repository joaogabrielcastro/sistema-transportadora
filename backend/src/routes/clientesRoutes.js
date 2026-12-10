import { Router } from "express";
import { clientesController as c } from "../controllers/clientesController.js";
import { requirePermission } from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/permissions.js";

/** Cadastro de clientes: todos os planos. Valores só com viagens.financeiro. */
const router = Router();
const read = requirePermission(P.CLIENTES_READ);
const write = requirePermission(P.CLIENTES_READ, P.CLIENTES_WRITE);

router.get("/", read, c.list);
router.post("/", write, c.create);
router.get("/:id", read, c.get);
router.patch("/:id", write, c.update);
router.delete("/:id", write, c.remove);

export default router;
