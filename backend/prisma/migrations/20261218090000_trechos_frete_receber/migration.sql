-- Frete dos trechos de volta em Fretes a receber: cliente, vencimento e recebimento por trecho.
ALTER TABLE "viagem_trechos" ADD COLUMN "cliente_id" INTEGER;
ALTER TABLE "viagem_trechos" ADD COLUMN "frete_vencimento" DATE;
ALTER TABLE "viagem_trechos" ADD COLUMN "frete_recebido_em" DATE;

CREATE INDEX "viagem_trechos_tenant_id_frete_recebido_em_idx" ON "viagem_trechos"("tenant_id", "frete_recebido_em");
CREATE INDEX "viagem_trechos_cliente_id_idx" ON "viagem_trechos"("cliente_id");

ALTER TABLE "viagem_trechos" ADD CONSTRAINT "viagem_trechos_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "fiscal_clientes"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- Trechos já gravados: liga ao cliente com o mesmo nome (razão social ou fantasia) da mesma empresa.
UPDATE "viagem_trechos" t
SET "cliente_id" = c."id"
FROM "fiscal_clientes" c
WHERE t."cliente_id" IS NULL
  AND t."cliente_nome" IS NOT NULL
  AND c."tenant_id" = t."tenant_id"
  AND (lower(c."razao_social") = lower(t."cliente_nome") OR lower(c."nome_fantasia") = lower(t."cliente_nome"));
