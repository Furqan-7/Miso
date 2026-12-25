import type { Server } from "node:http";
import { createApp } from "./app";
import { config, productionWarnings } from "./config";
import { runMigrations } from "db/migrate";
import { logger } from "./lib/logger";
import { LIGHT_TASKS, runTask, SCHEDULE, type TaskName } from "./tasks";

async function main() {
  await runMigrations();
  if (config.NODE_ENV === "production") for (const w of productionWarnings(config)) logger.warn(w);
  const app = createApp();
  const server = await new Promise<Server>((resolve, reject) => {
    // Express also calls back when it could not listen, because another program has the port
    const s = app.listen(config.PORT, (error) => (error ? reject(error) : resolve(s)));
  });
  logger.info(`API listening on :${config.PORT}`, { ai: Boolean(config.ANTHROPIC_API_KEY) });

  // Without a separate worker/Redis (e.g. quick local runs), run the light tasks in-process.
  if (config.RUN_SCHEDULER_INLINE) {
    for (const [name, ms] of Object.entries(LIGHT_TASKS) as [TaskName, number][]) {
      setInterval(() => runTask(name).catch((e) => logger.warn(`inline ${name} failed`, { error: String(e) })), ms).unref();
    }
    logger.info("inline scheduler on", { tasks: Object.keys(LIGHT_TASKS), all: Object.keys(SCHEDULE) });
  }

  // Finish the requests that are under way before a restart
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 10_000).unref();
    });
  }
}

main().catch((e) => {
  logger.error("server failed to start", { error: e instanceof Error ? e.stack : String(e) });
  process.exit(1);
});
