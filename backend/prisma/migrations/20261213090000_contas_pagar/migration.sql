-- Contas a pagar: usa os próprios gastos (status_pagamento + data_vencimento).
ALTER TABLE "gastos" ADD COLUMN IF NOT EXISTS "fornecedor" VARCHAR(160);
ALTER TABLE "gastos" ADD COLUMN IF NOT EXISTS "pago_em" DATE;
ALTER TABLE "gastos" ADD COLUMN IF NOT EXISTS "parcela_grupo" VARCHAR(36);
ALTER TABLE "gastos" ADD COLUMN IF NOT EXISTS "parcela_num" INTEGER;
ALTER TABLE "gastos" ADD COLUMN IF NOT EXISTS "parcela_total" INTEGER;

CREATE INDEX IF NOT EXISTS "gastos_parcela_grupo_idx" ON "gastos"("parcela_grupo");
CREATE INDEX IF NOT EXISTS "gastos_tenant_id_pago_em_idx" ON "gastos"("tenant_id", "pago_em");

-- Fornecedor já digitado nos detalhes do gasto (peças).
UPDATE "gastos"
   SET "fornecedor" = LEFT(TRIM("detalhes"->>'fornecedor'), 160)
 WHERE "fornecedor" IS NULL
   AND "detalhes" IS NOT NULL
   AND jsonb_typeof("detalhes") = 'object'
   AND COALESCE(TRIM("detalhes"->>'fornecedor'), '') <> '';
