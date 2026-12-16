-- Controle de viagem: trechos de ida e volta, comissão do motorista e categorias de despesa.
ALTER TABLE "viagens" ADD COLUMN "comissao_pct" DECIMAL(5,2);

CREATE TABLE "viagem_trechos" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL,
    "viagem_id" INTEGER NOT NULL,
    "ordem" INTEGER NOT NULL,
    "origem" VARCHAR(160) NOT NULL,
    "destino" VARCHAR(160) NOT NULL,
    "carregado" BOOLEAN NOT NULL DEFAULT true,
    "cliente_nome" VARCHAR(160),
    "carga_descricao" VARCHAR(160),
    "carga_peso_kg" DECIMAL(12,2),
    "valor_frete" DECIMAL(12,2),
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "viagem_trechos_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "viagem_trechos_viagem_id_ordem_key" ON "viagem_trechos"("viagem_id", "ordem");
CREATE INDEX "viagem_trechos_tenant_id_idx" ON "viagem_trechos"("tenant_id");

ALTER TABLE "viagem_trechos" ADD CONSTRAINT "viagem_trechos_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "viagem_trechos" ADD CONSTRAINT "viagem_trechos_viagem_id_fkey" FOREIGN KEY ("viagem_id") REFERENCES "viagens"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

INSERT INTO "tipos_gastos" ("nome_tipo") VALUES
  ('Arla 32'),
  ('Despesas de estrada')
ON CONFLICT ("nome_tipo") DO NOTHING;
