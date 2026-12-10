/** Mês anterior no horário de Brasília (AAAA-MM): é o que o contador pede. */
export function mesAnterior(hoje = new Date()) {
  const br = new Date(hoje.getTime() - 3 * 3600 * 1000);
  const d = new Date(Date.UTC(br.getUTCFullYear(), br.getUTCMonth() - 1, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export const MES_VALIDO = /^\d{4}-(0[1-9]|1[0-2])$/;
