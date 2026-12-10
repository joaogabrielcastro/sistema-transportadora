-- Fretes a receber: vencimento e data em que o frete da viagem foi recebido.
ALTER TABLE "viagens" ADD COLUMN "frete_vencimento" DATE;
ALTER TABLE "viagens" ADD COLUMN "frete_recebido_em" DATE;

CREATE INDEX "viagens_tenant_id_frete_recebido_em_idx" ON "viagens"("tenant_id", "frete_recebido_em");
