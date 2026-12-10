import { z } from "zod";
import { dataStringSchema } from "./shared.js";
import { moneySchema } from "./fieldSchemas.js";

const textoOpcional = (max) =>
  z.preprocess(
    (v) => (v == null || String(v).trim() === "" ? null : String(v).trim()),
    z.string().max(max).nullable().optional(),
  );

export const contaPagarSchema = z.object({
  descricao: z.string().trim().min(2, "Descreva a conta.").max(200),
  fornecedor: textoOpcional(160),
  tipo_gasto_id: z.coerce.number().int().positive("Escolha a categoria."),
  caminhao_id: z.preprocess(
    (v) => (v === "" || v == null ? null : Number(v)),
    z.number().int().positive().nullable().optional(),
  ),
  valor: moneySchema.refine((v) => v > 0, "Informe o valor."),
  vencimento: dataStringSchema,
  parcelas: z.coerce.number().int().min(1).max(60, "No máximo 60 parcelas.").default(1),
  observacoes: textoOpcional(500),
});

export const pagarContaSchema = z.object({
  pago_em: dataStringSchema,
});

export const listContasPagarQuerySchema = z.object({
  situacao: z.enum(["vencido", "proximos", "a_vencer", "sem_vencimento", "pago"]).optional(),
  fornecedor: z.string().max(160).optional(),
  q: z.string().max(100).optional(),
});
