import { Router } from "express";
import { paradasController as c } from "../controllers/paradasController.js";
import { requirePermission } from "../middleware/requirePermission.js";
import { PERMISSIONS as P } from "../utils/permissions.js";

/** Caminhão parado (oficina, sinistro…) e disponibilidade da frota. Todos os planos. */
const router = Router();
const read = requirePermission(P.FROTA_READ);
const write = requirePermission(P.FROTA_READ, P.FROTA_WRITE);

router.get("/", read, c.list);
router.get("/disponibilidade", read, c.disponibilidade);
router.post("/", write, c.create);
router.patch("/:id", write, c.update);
router.post("/:id/liberar", write, c.liberar);
router.delete("/:id", write, c.remove);

export default router;
