/**
 * Uso do sistema por empresa, para saber quem está parando antes de cancelar.
 * Só lê. Uso no terminal da API (Coolify):
 *
 *   node scripts/tenant-usage.mjs            todas as empresas ativas
 *   node scripts/tenant-usage.mjs --dias=60  janela diferente (padrão 30)
 *
 * "Ações" são lançamentos e alterações gravados (auditoria): viagens, gastos,
 * documentos etc. Abrir uma tela sem salvar nada não conta.
 */
import "dotenv/config";
import prisma from "../src/lib/prisma.js";

const arg = process.argv.find((a) => a.startsWith("--dias="));
const dias = Math.max(1, Number(arg?.split("=")[1]) || 30);
const desde = new Date(Date.now() - dias * 86_400_000);

const MODULOS = {
  viagens: "viagens", gastos: "gastos", checklist: "manutenção", caminhoes: "veículos",
  motoristas: "motoristas", pneus: "pneus", documentos: "documentos", paradas: "paradas",
  fiscal: "fiscal", clientes: "clientes", telemetry: "telemetria", telemetria: "telemetria",
  notas: "notas", "ordem-coleta": "ordem de coleta", users: "usuários",
};

const modulo = (path) => {
  const seg = String(path || "").split("?")[0].split("/").filter(Boolean);
  const k = seg[0] === "api" ? seg[1] : seg[0];
  return MODULOS[k] ?? null;
};

try {
  const tenants = await prisma.tenants.findMany({
    where: { ativo: true },
    select: {
      id: true, nome: true, slug: true, plan: true, subscription_status: true,
      trial_ends_at: true, billing_exempt: true,
    },
    orderBy: { id: "asc" },
  });

  const linhas = [];
  for (const t of tenants) {
    const [ultima] = await prisma.$queryRaw`
      SELECT max(criado_em) AS em FROM audit_logs WHERE tenant_id = ${t.id}`;
    const logs = await prisma.audit_logs.findMany({
      where: { tenant_id: t.id, criado_em: { gte: desde } },
      select: { path: true, user_id: true },
    });
    const usuarios = await prisma.users.count({ where: { tenant_id: t.id, ativo: true } });
    const porModulo = new Map();
    for (const l of logs) {
      const m = modulo(l.path);
      if (m) porModulo.set(m, (porModulo.get(m) ?? 0) + 1);
    }
    const quem = new Set(logs.map((l) => l.user_id).filter(Boolean)).size;
    const ultimaEm = ultima?.em ? new Date(ultima.em) : null;
    const semUso = ultimaEm ? Math.floor((Date.now() - ultimaEm.getTime()) / 86_400_000) : null;
    const status = t.billing_exempt ? "isenta" : [t.plan ?? "sem plano", t.subscription_status ?? ""].filter(Boolean).join(" · ");
    const alerta =
      semUso == null ? "NUNCA USOU" : semUso >= 14 ? "PARADA" : semUso >= 7 ? "esfriando" : "ok";
    linhas.push({
      alerta, semUso, t, status, usuarios, quem, acoes: logs.length,
      modulos: [...porModulo.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([m, n]) => `${m} ${n}`).join(", "),
      ultimaEm,
    });
  }

  const ordem = { "NUNCA USOU": 0, PARADA: 1, esfriando: 2, ok: 3 };
  linhas.sort((a, b) => ordem[a.alerta] - ordem[b.alerta] || (b.semUso ?? 1e9) - (a.semUso ?? 1e9));

  console.log(`Uso nos últimos ${dias} dias (${linhas.length} empresas ativas)\n`);
  for (const l of linhas) {
    console.log(`[${l.alerta}] ${l.t.nome} (${l.t.slug}) — ${l.status}`);
    console.log(
      `    última ação: ${l.ultimaEm ? l.ultimaEm.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) + (l.semUso === 0 ? " (hoje)" : ` (há ${l.semUso} dia(s))`) : "nenhuma"}` +
        ` · ações: ${l.acoes} · usuários: ${l.quem} de ${l.usuarios} ativos`,
    );
    if (l.t.subscription_status === "trialing" && l.t.trial_ends_at) {
      console.log(`    teste termina em ${new Date(l.t.trial_ends_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}`);
    }
    if (l.modulos) console.log(`    mais usado: ${l.modulos}`);
  }
} finally {
  await prisma.$disconnect();
}
