/** Pesos da nota (espelha o backend: pontos perdidos por evento a cada 100 km). */
export const PESOS_LABEL = Object.freeze([
  { tipo: "overspeed", label: "excesso de velocidade", peso: 10 },
  { tipo: "harsh_braking", label: "frenagem brusca", peso: 6 },
  { tipo: "harsh_acceleration", label: "aceleração brusca", peso: 4 },
  { tipo: "harsh_cornering", label: "curva brusca", peso: 4 },
]);

/** Faixa de cor da nota de condução (0–100). */
export function faixaNota(nota) {
  const n = Number(nota);
  if (n >= 90) return { label: "Ótima", classe: "bg-emerald-100 text-emerald-800" };
  if (n >= 75) return { label: "Boa", classe: "bg-sky-100 text-sky-800" };
  if (n >= 60) return { label: "Atenção", classe: "bg-amber-100 text-amber-800" };
  return { label: "Crítica", classe: "bg-red-100 text-red-800" };
}
