/** Dia de hoje (AAAA-MM-DD) no horário de Brasília. */
export const hojeBrasilia = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

/** Dias entre hoje e a data (coluna DATE, chega como meia-noite UTC). Negativo = vencido. */
export function diasAte(iso, hoje = hojeBrasilia()) {
  if (!iso) return null;
  const dia = String(iso).slice(0, 10);
  const alvo = Date.parse(`${dia}T00:00:00Z`);
  if (Number.isNaN(alvo)) return null;
  return Math.round((alvo - Date.parse(`${hoje}T00:00:00Z`)) / 86400000);
}
