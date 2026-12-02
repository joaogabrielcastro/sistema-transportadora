#!/usr/bin/env node
/**
 * Ajusta testes grátis criados quando o período era maior (ex.: 15 dias).
 *
 * Para cada empresa em teste (subscription_status = "trialing"), sem
 * assinatura Stripe e não isenta, cujo fim do teste passa de hoje + N dias,
 * o fim do teste passa a ser hoje + N dias. N = --dias (padrão 5, o período
 * oficial do produto; não lê BILLING_TRIAL_DAYS, que pode estar antigo).
 * Ninguém perde acesso na hora: quem tinha mais que N dias fica com N.
 *
 * Uso:
 *   node scripts/ajustar-trial.mjs            # só mostra o que mudaria
 *   node scripts/ajustar-trial.mjs --aplicar  # grava no banco
 *   node scripts/ajustar-trial.mjs --dias=7   # outro limite
 *
 * Requer DATABASE_URL no ambiente ou em backend/.env
 */
import "dotenv/config";
import prisma from "../src/lib/prisma.js";
import { config } from "../src/config/index.js";

const aplicar = process.argv.includes("--aplicar");
const argDias = process.argv.find((a) => a.startsWith("--dias="));
const dias = argDias ? Number(argDias.split("=")[1]) : 5;
if (!Number.isInteger(dias) || dias < 1) {
  console.error("--dias precisa ser um número inteiro maior que zero.");
  process.exit(1);
}
if (config.billing.trialDays !== dias) {
  console.warn(
    `Atenção: BILLING_TRIAL_DAYS está em ${config.billing.trialDays}. ` +
      `Novos cadastros vão continuar entrando com ${config.billing.trialDays} dias ` +
      "até a variável ser corrigida no servidor (Coolify).",
  );
}
const limite = new Date();
limite.setDate(limite.getDate() + dias);

async function main() {
  const tenants = await prisma.tenants.findMany({
    where: {
      subscription_status: "trialing",
      billing_exempt: false,
      stripe_subscription_id: null,
      trial_ends_at: { gt: limite },
    },
    select: { id: true, slug: true, nome: true, trial_ends_at: true },
    orderBy: { id: "asc" },
  });

  if (!tenants.length) {
    console.log(`Nenhuma empresa com teste maior que ${dias} dias.`);
    return;
  }

  console.log(
    `${tenants.length} empresa(s) com teste maior que ${dias} dias` +
      ` — novo fim: ${limite.toISOString()}`,
  );
  for (const t of tenants) {
    console.log(`  #${t.id} ${t.slug} (${t.nome}): ${t.trial_ends_at.toISOString()}`);
  }

  if (!aplicar) {
    console.log("\nNada foi gravado. Rode com --aplicar para ajustar.");
    return;
  }

  const r = await prisma.tenants.updateMany({
    where: { id: { in: tenants.map((t) => t.id) } },
    data: { trial_ends_at: limite },
  });
  console.log(`\n${r.count} empresa(s) ajustada(s).`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
