import { z } from "zod";
import { MOTIVOS_PARADA } from "../services/paradas/ParadaService.js";

const motivo = z.enum(Object.keys(MOTIVOS_PARADA), { message: "Escolha o motivo da parada." });
const texto = (max) => z.string().trim().max(max).nullable().optional();
const data = z.coerce.date().nullable().optional();

export const paradaSchema = z.strictObject({
  caminhao_id: z.coerce.number().int().positive(),
  motivo,
  descricao: texto(500),
  local: texto(160),
  inicio: data,
  previsao_saida: data,
});

export const paradaUpdateSchema = z.strictObject({
  motivo: motivo.optional(),
  descricao: texto(500),
  local: texto(160),
  inicio: data,
  previsao_saida: data,
  fim: data,
});

export const liberarParadaSchema = z.strictObject({ fim: data });

export const listParadasQuerySchema = z.object({
  caminhao_id: z.coerce.number().int().positive().optional(),
  abertas: z.enum(["1", "true", "0", "false"]).optional().transform((v) => v === "1" || v === "true"),
});
