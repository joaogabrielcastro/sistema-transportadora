#!/usr/bin/env node
/**
 * Resumo do mês anterior por e-mail (lucro por caminhão, pior viagem, documentos).
 * Agende no dia 1 de cada mês, por exemplo 08:00 America/Sao_Paulo.
 * Não reenvia o mesmo mês para a mesma empresa.
 *
 *   node scripts/run-monthly-summary.mjs
 */
process.env.PRISMA_CLIENT_ENGINE_TYPE = "library";
import "dotenv/config";
import { MonthlySummaryService } from "../src/services/MonthlySummaryService.js";
import prisma from "../src/lib/prisma.js";

const results = await MonthlySummaryService.runMonthlyJob();
console.log(JSON.stringify(results, null, 2));
await prisma.$disconnect();
