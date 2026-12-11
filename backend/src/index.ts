import "./instrument";
import { createApp } from "./app";
import { config } from "./config";
import { runMigrations } from "db/migrate";
import { logger } from "./lib/logger";
import { SCHEDULE, tasks, type TaskName } from "./tasks";
import { registerTelegramWebhook } from "./services/alerts";

async function main() {
  await runMigrations();
  const app = createApp();
  const server = app.listen(config.PORT, () => logger.info(`API listening on :${config.PORT}`, { ai: Boolean(config.ANTHROPIC_API_KEY) }));

  // On deploy (SIGTERM) stop taking new connections, let in-flight requests finish, then exit.
  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info("shutting down", { signal });
    server.close(() => process.exit(0));
    server.closeIdleConnections();
    setTimeout(() => process.exit(0), 10_000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
  void registerTelegramWebhook();

  // Without a separate worker/Redis (e.g. quick local runs), run the light tasks in-process.
  if (config.RUN_SCHEDULER_INLINE) {
    const every: Partial<Record<TaskName, number>> = { dispatch: 60_000, reminders: 15 * 60_000, jobAlerts: 10 * 60_000 };
    for (const [name, ms] of Object.entries(every) as [TaskName, number][]) {
      setInterval(() => tasks[name]().catch((e) => logger.warn(`inline ${name} failed`, { error: String(e) })), ms);
    }
    logger.info("inline scheduler on", { tasks: Object.keys(every), all: Object.keys(SCHEDULE) });
  }
}

main().catch((e) => {
  logger.error("server failed to start", { error: e instanceof Error ? e.stack : String(e) });
  process.exit(1);
});
