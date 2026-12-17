import prisma from "../lib/prisma.js";
import { logger } from "../utils/logger.js";
import { AlertsService } from "./AlertsService.js";
import { isMailConfigured, sendMail } from "../utils/mailer.js";
import { PERMISSIONS } from "../utils/permissions.js";

const MESES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const brl = (n) =>
  n == null
    ? "—"
    : Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Mês anterior ao `now`, no horário de Brasília. */
export function mesAnteriorBrasilia(now = new Date()) {
  const hoje = now.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  let ano = Number(hoje.slice(0, 4));
  let mes = Number(hoje.slice(5, 7)) - 1;
  if (mes === 0) {
    mes = 12;
    ano -= 1;
  }
  const mm = String(mes).padStart(2, "0");
  const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  return {
    chave: `${ano}-${mm}`,
    nome: `${MESES[mes - 1]} de ${ano}`,
    de: new Date(`${ano}-${mm}-01T00:00:00-03:00`),
    ate: new Date(`${ano}-${mm}-${String(ultimo).padStart(2, "0")}T23:59:59.999-03:00`),
  };
}

/** HTML do resumo. Puro, para teste. */
export function buildMonthlySummaryHtml({ tenantNome, mesNome, relatorio, alertas, appUrl }) {
  const viagens = relatorio?.viagens ?? [];
  const caminhoes = [...(relatorio?.por_caminhao ?? [])]
    .filter((c) => c.resultado_periodo != null || c.lucro != null)
    .sort(
      (a, b) =>
        (a.resultado_periodo ?? a.lucro ?? 0) - (b.resultado_periodo ?? b.lucro ?? 0),
    );
  const comResultado = viagens.filter((v) => v.lucro != null);
  const lucro = comResultado.reduce((s, v) => s + v.lucro, 0);
  const frete = comResultado.reduce((s, v) => s + (v.receita ?? 0), 0);
  const noPrejuizo = caminhoes.filter((c) => (c.resultado_periodo ?? c.lucro) < 0);
  const resultadoFrota = caminhoes.reduce((s, c) => s + (c.resultado_periodo ?? c.lucro ?? 0), 0);
  const pior = comResultado[0] ?? null;
  const cor = (n) => (n < 0 ? "#b91c1c" : "#047857");

  const linhasCaminhao = caminhoes
    .map((c) => {
      const r = c.resultado_periodo ?? c.lucro;
      return `<tr><td style="padding:4px 8px;font-family:monospace">${esc(c.nome ?? c.placa)}</td><td style="padding:4px 8px;text-align:right">${c.viagens ?? 0}</td><td style="padding:4px 8px;text-align:right;color:${cor(r)}"><strong>${brl(r)}</strong></td></tr>`;
    })
    .join("");

  const docs = (alertas?.alerts ?? [])
    .filter((a) => a.type === "doc_expired" || a.type === "doc_expiring" || /CNH/i.test(a.title))
    .slice(0, 8)
    .map((a) => `<li>${esc(a.title)} — ${esc(a.message)}</li>`)
    .join("");

  const link = appUrl ? `${appUrl.replace(/\/$/, "")}/viagens?aba=relatorio` : null;

  return `
    <div style="font-family:Arial,sans-serif;max-width:640px;color:#0f172a">
      <h2 style="margin-bottom:4px">Resumo de ${esc(mesNome)}</h2>
      <p style="margin-top:0;color:#64748b">${esc(tenantNome)}</p>
      ${
        comResultado.length
          ? `<p style="font-size:16px">Lucro das viagens: <strong style="color:${cor(lucro)}">${brl(lucro)}</strong><br>
             ${comResultado.length} viagem(ns) finalizada(s) · frete ${brl(frete)}<br>
             Resultado da frota depois da manutenção e outros gastos: <strong style="color:${cor(resultadoFrota)}">${brl(resultadoFrota)}</strong></p>`
          : "<p>Nenhuma viagem com frete foi finalizada neste mês.</p>"
      }
      ${
        noPrejuizo.length
          ? `<p style="color:#b91c1c"><strong>${noPrejuizo.length} caminhão(ões) no prejuízo:</strong> ${noPrejuizo
              .map((c) => esc(c.nome ?? c.placa))
              .join(", ")}</p>`
          : ""
      }
      ${
        linhasCaminhao
          ? `<h3>Resultado por caminhão</h3>
             <table style="border-collapse:collapse;font-size:14px">
               <tr style="color:#64748b"><th style="padding:4px 8px;text-align:left">Placa</th><th style="padding:4px 8px">Viagens</th><th style="padding:4px 8px;text-align:right">Resultado</th></tr>
               ${linhasCaminhao}
             </table>
             <p style="font-size:12px;color:#64748b">Resultado = lucro das viagens menos manutenção e outros gastos do caminhão no mês.</p>`
          : ""
      }
      ${
        pior && pior.lucro < 0
          ? `<h3>Pior viagem</h3><p>Nº ${esc(pior.numero)} · ${esc(pior.placa)} · ${esc(pior.origem)} → ${esc(pior.destino)}: <strong style="color:#b91c1c">${brl(pior.lucro)}</strong></p>`
          : ""
      }
      ${docs ? `<h3>Documentos para resolver</h3><ul>${docs}</ul>` : ""}
      ${link ? `<p><a href="${esc(link)}">Abrir o relatório completo</a></p>` : ""}
      <p style="color:#64748b;font-size:12px">ATrack — resumo enviado no início de cada mês.</p>
    </div>
  `;
}

const ACTOR_SISTEMA = {
  id: null,
  nome: "Resumo mensal",
  permissions: [PERMISSIONS.VIAGENS_READ, PERMISSIONS.VIAGENS_FINANCEIRO, PERMISSIONS.VIAGENS_REPORTS],
};

export class MonthlySummaryService {
  static async sendForTenant(tenant, { now = new Date() } = {}) {
    const mes = mesAnteriorBrasilia(now);
    if (tenant.last_monthly_summary_month === mes.chave) {
      return { skipped: true, reason: "already_sent", mes: mes.chave };
    }
    const to =
      tenant.alert_email ||
      (
        await prisma.users.findFirst({
          where: { tenant_id: tenant.id, role: "admin", ativo: true },
          select: { email: true },
        })
      )?.email;
    if (!isMailConfigured() || !to) {
      return { skipped: true, reason: !to ? "no_recipient" : "mail_not_configured" };
    }

    const { ViagemService } = await import("./viagens/ViagemService.js");
    const [relatorio, alertas] = await Promise.all([
      ViagemService.relatorio(tenant.id, ACTOR_SISTEMA, { de: mes.de, ate: mes.ate }),
      AlertsService.listForTenant(tenant.id, { now }),
    ]);

    await sendMail({
      to,
      subject: `[ATrack] Resumo de ${mes.nome} — ${tenant.nome}`,
      html: buildMonthlySummaryHtml({
        tenantNome: tenant.nome,
        mesNome: mes.nome,
        relatorio,
        alertas,
        appUrl: (process.env.FRONTEND_URL || "").trim() || null,
      }),
    });
    await prisma.tenants.update({
      where: { id: tenant.id },
      data: { last_monthly_summary_month: mes.chave },
    });
    return { emailSent: true, mes: mes.chave };
  }

  static async runMonthlyJob({ now = new Date() } = {}) {
    const tenants = await prisma.tenants.findMany({
      where: { ativo: true, weekly_digest_enabled: true },
      select: {
        id: true,
        nome: true,
        alert_email: true,
        last_monthly_summary_month: true,
      },
    });
    const results = [];
    for (const t of tenants) {
      try {
        results.push({ tenantId: t.id, ...(await this.sendForTenant(t, { now })) });
      } catch (err) {
        logger.warn("Resumo mensal falhou", { tenantId: t.id, err: err?.message });
        results.push({ tenantId: t.id, error: err?.message });
      }
    }
    return results;
  }
}
