CREATE TABLE "caminhao_paradas" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL,
    "caminhao_id" INTEGER NOT NULL,
    "motivo" VARCHAR(30) NOT NULL,
    "descricao" VARCHAR(500),
    "local" VARCHAR(160),
    "inicio" TIMESTAMPTZ(6) NOT NULL,
    "previsao_saida" TIMESTAMPTZ(6),
    "fim" TIMESTAMPTZ(6),
    "criado_por" VARCHAR(120),
    "liberado_por" VARCHAR(120),
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "caminhao_paradas_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "caminhao_paradas_tenant_id_fim_idx" ON "caminhao_paradas"("tenant_id", "fim");
CREATE INDEX "caminhao_paradas_caminhao_id_idx" ON "caminhao_paradas"("caminhao_id");
ALTER TABLE "caminhao_paradas" ADD CONSTRAINT "caminhao_paradas_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "caminhao_paradas" ADD CONSTRAINT "caminhao_paradas_caminhao_id_fkey" FOREIGN KEY ("caminhao_id") REFERENCES "caminhoes"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
