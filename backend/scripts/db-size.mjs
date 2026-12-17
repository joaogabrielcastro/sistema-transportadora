/**
 * Tamanho do banco e das maiores tabelas, para a conferência mensal.
 * Uso: node scripts/db-size.mjs
 * Só lê; não altera nada.
 */
import "dotenv/config";
import prisma from "../src/lib/prisma.js";
import { RAW_EVENT_RETENTION_DAYS } from "../src/services/telemetry/telemetryPolicy.js";

const mb = (b) => `${(Number(b) / 1024 / 1024).toFixed(1)} MB`;

try {
  const [{ total }] = await prisma.$queryRaw`
    SELECT pg_database_size(current_database()) AS total`;
  console.log(`Banco: ${mb(total)}`);

  const tabelas = await prisma.$queryRaw`
    SELECT relname AS tabela, pg_total_relation_size(relid) AS bytes
    FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC LIMIT 10`;
  console.log("\nMaiores tabelas:");
  for (const t of tabelas) {
    console.log(`  ${t.tabela.padEnd(34)} ${mb(t.bytes).padStart(10)}`);
  }

  const [ev] = await prisma.$queryRaw`
    SELECT count(*)::bigint AS n, min(recebido_em) AS mais_antigo FROM telemetry_events`;
  console.log(
    `\nTelemetria bruta: ${Number(ev.n)} eventos; mais antigo ${ev.mais_antigo?.toISOString?.() ?? "—"}; retenção ${RAW_EVENT_RETENTION_DAYS} dias.`,
  );
} finally {
  await prisma.$disconnect();
}
