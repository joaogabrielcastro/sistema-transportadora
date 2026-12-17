-- Relatórios de gastos filtram por empresa e período juntos.
CREATE INDEX IF NOT EXISTS "gastos_tenant_id_data_gasto_idx" ON "gastos"("tenant_id", "data_gasto");
