// backend/src/server.js
/* eslint-disable no-undef */

process.env.PRISMA_CLIENT_ENGINE_TYPE = "library";

const { validateProductionConfig } = await import(
  "./src/config/validateProduction.js"
);
validateProductionConfig();

const { assertRedisReachableInProduction } = await import("./src/lib/redis.js");
await assertRedisReachableInProduction();

const { initSentry } = await import("./src/lib/sentry.js");
await initSentry();

const { config } = await import("./src/config/index.js");
const { logger } = await import("./src/utils/logger.js");
const { default: app } = await import("./src/app.js");

const PORT = Number(process.env.PORT) || Number(config.app.port) || 3020;
const SHUTDOWN_TIMEOUT_MS = Number(process.env.SHUTDOWN_TIMEOUT_MS || 15_000);

const server = app.listen(PORT, async () => {
  logger.info(`Servidor rodando na porta ${PORT}`);

  try {
    const { config: appConfig } = await import("./src/config/index.js");
    if (appConfig.workers.runInApiProcess) {
      const { startOrdemColetaWorker } = await import(
        "./src/queues/ordemColetaJobQueue.js"
      );
      await startOrdemColetaWorker();
      const { startAverbacaoWorker } = await import(
        "./src/queues/averbacaoJobQueue.js"
      );
      await startAverbacaoWorker();
      const { startTelemetryWorker } = await import(
        "./src/queues/telemetryJobQueue.js"
      );
      await startTelemetryWorker();
      const { startTelemetryRetentionJob } = await import(
        "./src/services/telemetry/telemetryRetention.js"
      );
      startTelemetryRetentionJob();
      const { startWorkerHeartbeat } = await import("./src/lib/workerHeartbeat.js");
      startWorkerHeartbeat({
        queues: ["ordem-coleta-envio", "averbacao-seguro", "telemetry-ingest"],
      });
    } else {
      logger.info(
        "Workers desligados na API. Use npm run worker (scripts/worker.mjs).",
      );
    }
  } catch (err) {
    logger.error("Falha ao iniciar worker ordem coleta", { err: err?.message });
  }

  try {
    const { ensureDefaultTiposGastos } = await import("./src/utils/tiposGastos.js");
    const novos = await ensureDefaultTiposGastos();
    if (novos > 0) {
      logger.info(`Tipos de gasto padrão: ${novos} adicionado(s).`);
    }
  } catch (err) {
    logger.error("Falha ao garantir tipos de gasto padrão", { err: err?.message });
  }

  try {
    const { OrdemColetaService } = await import(
      "./src/services/OrdemColetaService.js"
    );
    const retomados = await OrdemColetaService.retomarEnviosPendentes();
    if (retomados > 0) {
      logger.info(`Ordens de coleta retomadas: ${retomados}`);
    }
  } catch (err) {
    logger.error("Falha ao retomar envios pendentes", { err: err?.message });
  }

  try {
    const { verifyMailOnBoot } = await import("./src/utils/mailer.js");
    await verifyMailOnBoot();
  } catch (err) {
    logger.error("Falha ao verificar SMTP", { err: err?.message });
  }

  try {
    const { startBackupScheduler } = await import("./src/utils/backupDb.js");
    startBackupScheduler();
  } catch (err) {
    logger.error("Falha ao agendar backup", { err: err?.message });
  }
});

const shutdown = async (signal) => {
  logger.info(`${signal} recebido — encerrando servidor…`);

  const forceExit = setTimeout(() => {
    logger.error("Timeout no shutdown — encerrando processo.");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);

  try {
    const { closeOrdemColetaQueue } = await import(
      "./src/queues/ordemColetaJobQueue.js"
    );
    await closeOrdemColetaQueue();
  } catch (err) {
    logger.error("Erro ao fechar fila ordem coleta", { err: err?.message });
  }

  try {
    const { closeAverbacaoQueue } = await import(
      "./src/queues/averbacaoJobQueue.js"
    );
    await closeAverbacaoQueue();
  } catch (err) {
    logger.error("Erro ao fechar fila averbação", { err: err?.message });
  }

  try {
    const { closeTelemetryQueue } = await import(
      "./src/queues/telemetryJobQueue.js"
    );
    await closeTelemetryQueue();
  } catch (err) {
    logger.error("Erro ao fechar fila telemetria", { err: err?.message });
  }

  try {
    const { closeWorkerHeartbeat } = await import("./src/lib/workerHeartbeat.js");
    await closeWorkerHeartbeat();
  } catch (err) {
    logger.error("Erro ao fechar heartbeat do worker", { err: err?.message });
  }

  try {
    const { stopBackupScheduler } = await import("./src/utils/backupDb.js");
    stopBackupScheduler();
  } catch (err) {
    logger.error("Erro ao parar backup", { err: err?.message });
  }

  try {
    const { closeSentry } = await import("./src/lib/sentry.js");
    await closeSentry();
  } catch (err) {
    logger.error("Erro ao fechar Sentry", { err: err?.message });
  }

  server.close(() => {
    clearTimeout(forceExit);
    logger.info("Servidor encerrado com sucesso.");
    process.exit(0);
  });
};

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

export { server };
