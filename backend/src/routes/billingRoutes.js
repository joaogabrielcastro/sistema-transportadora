import { Router } from "express";
import { billingController } from "../controllers/billingController.js";
import { requireRole } from "../middleware/security.js";

const router = Router();

router.get("/status", billingController.status);
router.post("/checkout-session", requireRole("admin"), billingController.checkout);
router.post(
  "/telemetry-checkout",
  requireRole("admin"),
  billingController.telemetryCheckout,
);
router.post(
  "/fiscal-addon-checkout",
  requireRole("admin"),
  billingController.fiscalAddonCheckout,
);
router.post("/portal-session", requireRole("admin"), billingController.portal);

export default router;
