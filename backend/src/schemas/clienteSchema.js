import { z } from "zod";
import { cpfCnpjValido, ufValida } from "../utils/fiscalDocs.js";

const vazioViraNulo = (v) => (typeof v === "string" && v.trim() === "" ? null : v);
const textoOpcional = (max) =>
  z.preprocess(vazioViraNulo, z.string().trim().max(max).nullable().optional());

const cpfCnpjOpcional = z.preprocess(
  vazioViraNulo,
  z
    .string()
    .trim()
    .transform((v) => v.replace(/\D/g, ""))
    .pipe(
      z
        .string()
        .regex(/^\d{11}$|^\d{14}$/, "CNPJ/CPF deve ter 11 (CPF) ou 14 (CNPJ) dígitos")
        .refine(cpfCnpjValido, "CNPJ/CPF inválido (dígito verificador)"),
    )
    .nullable()
    .optional(),
);

const campos = {
  razao_social: z.string().trim().min(2, "Informe o nome ou razão social").max(160),
  nome_fantasia: textoOpcional(160),
  cnpj_cpf: cpfCnpjOpcional,
  telefone: textoOpcional(30),
  email: z.preprocess(
    vazioViraNulo,
    z.string().trim().max(160).email("E-mail inválido").nullable().optional(),
  ),
  cidade: textoOpcional(120),
  uf: z.preprocess(
    (v) => (typeof v === "string" ? (v.trim() === "" ? null : v.trim().toUpperCase()) : v),
    z.string().refine(ufValida, "UF inválida").nullable().optional(),
  ),
  endereco: textoOpcional(255),
  prazo_pagamento_dias: z.preprocess(
    (v) => (v === "" || v === null ? null : v),
    z.coerce
      .number({ message: "Prazo inválido" })
      .int("O prazo deve ser em dias inteiros")
      .min(0, "O prazo não pode ser negativo")
      .max(365, "Prazo máximo de 365 dias")
      .nullable()
      .optional(),
  ),
  observacoes: textoOpcional(2000),
};

export const clienteSchema = z.object({ ...campos, ativo: z.boolean().optional() });
export const clienteUpdateSchema = z
  .object({ ...campos, ativo: z.boolean().optional() })
  .partial()
  .refine((o) => Object.keys(o).length > 0, "Nada para alterar");

export const listClientesQuerySchema = z.object({
  q: z.string().trim().max(160).optional(),
  status: z.enum(["ativos", "inativos", "todos"]).default("ativos"),
});
