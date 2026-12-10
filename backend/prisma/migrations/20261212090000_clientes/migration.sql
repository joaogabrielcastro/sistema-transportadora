-- Cadastro de clientes: o tomador do CT-e passa a ser o cliente da empresa
-- (contato, cidade, prazo de pagamento). CNPJ/CPF fica opcional para clientes
-- usados só em viagens; o CT-e continua exigindo o documento.
ALTER TABLE "fiscal_clientes" ALTER COLUMN "cnpj_cpf" DROP NOT NULL;
ALTER TABLE "fiscal_clientes"
  ADD COLUMN "nome_fantasia" VARCHAR(160),
  ADD COLUMN "telefone" VARCHAR(30),
  ADD COLUMN "email" VARCHAR(160),
  ADD COLUMN "cidade" VARCHAR(120),
  ADD COLUMN "uf" VARCHAR(2),
  ADD COLUMN "endereco" VARCHAR(255),
  ADD COLUMN "prazo_pagamento_dias" INTEGER,
  ADD COLUMN "observacoes" TEXT,
  ADD COLUMN "ativo" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT now();

ALTER TABLE "viagens" ADD COLUMN "cliente_id" INTEGER;
ALTER TABLE "viagens" ADD CONSTRAINT "viagens_cliente_id_fkey"
  FOREIGN KEY ("cliente_id") REFERENCES "fiscal_clientes"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
CREATE INDEX "viagens_cliente_id_idx" ON "viagens"("cliente_id");

-- Clientes que hoje só existem como nome nas viagens viram cadastro.
INSERT INTO "fiscal_clientes" ("tenant_id", "razao_social", "cnpj_cpf")
SELECT DISTINCT ON (v."tenant_id", lower(btrim(v."cliente_nome")))
  v."tenant_id", btrim(v."cliente_nome"), NULL
FROM "viagens" v
WHERE v."cliente_nome" IS NOT NULL AND btrim(v."cliente_nome") <> ''
  AND NOT EXISTS (
    SELECT 1 FROM "fiscal_clientes" c
    WHERE c."tenant_id" = v."tenant_id"
      AND lower(btrim(c."razao_social")) = lower(btrim(v."cliente_nome"))
  )
ORDER BY v."tenant_id", lower(btrim(v."cliente_nome")), v."saida_em" DESC;

UPDATE "viagens" v SET "cliente_id" = c."id"
FROM (
  SELECT DISTINCT ON ("tenant_id", lower(btrim("razao_social")))
    "id", "tenant_id", lower(btrim("razao_social")) AS chave
  FROM "fiscal_clientes"
  ORDER BY "tenant_id", lower(btrim("razao_social")), "id"
) c
WHERE v."cliente_id" IS NULL AND v."cliente_nome" IS NOT NULL
  AND c."tenant_id" = v."tenant_id" AND c.chave = lower(btrim(v."cliente_nome"));
