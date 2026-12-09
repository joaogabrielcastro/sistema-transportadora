-- Viagens: cliente, carga e valor do frete (para o lucro da viagem).
-- Só colunas opcionais; viagens existentes não mudam. Idempotente.

ALTER TABLE "viagens" ADD COLUMN IF NOT EXISTS "cliente_nome" VARCHAR(160);
ALTER TABLE "viagens" ADD COLUMN IF NOT EXISTS "carga_descricao" VARCHAR(160);
ALTER TABLE "viagens" ADD COLUMN IF NOT EXISTS "carga_peso_kg" DECIMAL(12,2);
ALTER TABLE "viagens" ADD COLUMN IF NOT EXISTS "valor_frete" DECIMAL(12,2);

CREATE INDEX IF NOT EXISTS "viagens_tenant_id_cliente_nome_idx" ON "viagens" ("tenant_id", "cliente_nome");
