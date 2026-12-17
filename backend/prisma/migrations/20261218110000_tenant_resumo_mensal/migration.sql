-- Mês (AAAA-MM) do último resumo mensal enviado, para não repetir.
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "last_monthly_summary_month" VARCHAR(7);
