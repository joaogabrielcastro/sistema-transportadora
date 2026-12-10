import { z } from "zod";
import { dataStringSchema } from "./shared.js";

export const costPerKmQuerySchema = z.object({
  startDate: dataStringSchema.optional(),
  endDate: dataStringSchema.optional(),
  caminhaoId: z.coerce.number().int().positive().optional(),
  entriesLimit: z.coerce.number().int().min(1).max(1000).optional().default(500),
});

/** Pacote do contador: mês no formato AAAA-MM. */
export const pacoteContadorQuerySchema = z.object({
  mes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Informe o mês no formato AAAA-MM."),
});
