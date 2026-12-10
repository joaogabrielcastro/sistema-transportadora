-- Adicional fiscal do plano Gestão (assinatura Stripe separada do plano).
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "fiscal_addon_subscription_id" VARCHAR(255);
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "fiscal_addon_status" VARCHAR(32);
CREATE UNIQUE INDEX IF NOT EXISTS "tenants_fiscal_addon_subscription_id_key" ON "tenants"("fiscal_addon_subscription_id");
