-- Telemetria com rastreador emprestado (comodato) cobrada pelo Stripe.
ALTER TABLE "telemetry_subscriptions" ADD COLUMN IF NOT EXISTS "modalidade" VARCHAR(32);
ALTER TABLE "telemetry_subscriptions" ADD COLUMN IF NOT EXISTS "setup_fee" DECIMAL(12,2);
ALTER TABLE "telemetry_subscriptions" ADD COLUMN IF NOT EXISTS "contract_ends_at" TIMESTAMPTZ(6);
ALTER TABLE "telemetry_subscriptions" ADD COLUMN IF NOT EXISTS "stripe_subscription_id" VARCHAR(255);
CREATE UNIQUE INDEX IF NOT EXISTS "telemetry_subscriptions_stripe_subscription_id_key" ON "telemetry_subscriptions"("stripe_subscription_id");
