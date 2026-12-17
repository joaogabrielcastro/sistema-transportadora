import { fmtKm, fmtMoney, fmtPct, fmtCustoKm, fmtDataHora } from "./viagens.js";

/** Fontes padrão do PDF não têm espaço fixo, "−" nem "→". */
const pdfTxt = (s) =>
  String(s ?? "—")
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/\u2212/g, "-")
    .replace(/\u2192/g, "->");

const m = (n) => pdfTxt(n != null ? fmtMoney(n) : "—");

/** Seções do PDF do relatório de viagens, na mesma ordem da tela. */
export function secoesRelatorioViagens(data, { fin }) {
  const secoes = [];
  if (fin && data?.por_caminhao?.length) {
    secoes.push({
      title: "Resultado por caminhão",
      columns: ["Placa", "Viagens", "Km", "Fretes", "Lucro viagens", "Custos fora", "Ajuste diesel", "Resultado"],
      rows: data.por_caminhao.map((r) => [
        r.nome,
        String(r.viagens ?? 0),
        pdfTxt(fmtKm(r.km)),
        m(r.frete),
        m(r.lucro),
        r.custos_fora_viagem ? `- ${m(r.custos_fora_viagem)}` : "—",
        r.diesel_ajuste ? `${r.diesel_ajuste > 0 ? "-" : "+"} ${m(Math.abs(r.diesel_ajuste))}` : "—",
        m(r.resultado_periodo),
      ]),
    });
  }
  if (fin && data?.viagens?.length) {
    secoes.push({
      title: "Lucro ou prejuízo por viagem",
      columns: ["Viagem", "Placa", "Trajeto", "Motorista", "Chegada", "Km", "Fretes", "Comissão", "Diesel", "Outras despesas", "Resultado"],
      rows: data.viagens.map((v) => [
        `nº ${v.numero}`,
        v.placa ?? "—",
        pdfTxt(`${v.origem ?? "—"} → ${v.destino ?? "—"}`),
        v.motorista ?? "—",
        v.chegada_em ? pdfTxt(fmtDataHora(v.chegada_em)) : "—",
        pdfTxt(fmtKm(v.km)),
        m(v.receita),
        v.comissao ? m(v.comissao) : "—",
        m(v.diesel),
        m(v.despesas_sem_diesel),
        v.lucro != null ? `${m(v.lucro)}${v.margem_pct != null ? ` (${pdfTxt(fmtPct(v.margem_pct))})` : ""}` : "sem frete",
      ]),
    });
  }
  const grupo = (title, nomeLabel, rows) => {
    if (!rows?.length) return;
    const columns = [nomeLabel, "Viagens", "Km", "Ocorrências", ...(fin ? ["Custo/km", "Frete", "Lucro"] : [])];
    secoes.push({
      title,
      columns,
      rows: rows.map((r) => [
        r.nome,
        String(r.viagens ?? 0),
        pdfTxt(fmtKm(r.km)),
        String(r.ocorrencias ?? 0),
        ...(fin ? [pdfTxt(fmtCustoKm(r.custo_por_km)), m(r.frete), m(r.lucro)] : []),
      ]),
    });
  };
  if (!fin) grupo("Por caminhão", "Placa", data?.por_caminhao);
  grupo("Por motorista", "Motorista", data?.por_motorista);
  grupo("Por cliente", "Cliente", data?.por_cliente);
  if (fin && data?.por_categoria?.length) {
    secoes.push({
      title: "Para onde foi o dinheiro",
      columns: ["Categoria", "Total"],
      rows: data.por_categoria.map((c) => [c.categoria, m(c.total)]),
    });
  }
  return secoes;
}
