import type { Express } from "express";
import type { Server } from "node:http";
import { createApp } from "./app";
import { config, isLocal, productionWarnings } from "./config";
import { startClock } from "./laptop";
import { runMigrations } from "db/migrate";
import { logger } from "./lib/logger";
import { aiConnection } from "./services/aiSettings";
import { closeMailboxes } from "./services/mail/imap";
import { openingLink } from "./services/owner";
import { checkKey } from "./services/texts";
import { LIGHT_TASKS, runTask, SCHEDULE, type TaskName } from "./tasks";

const listen = (app: Express, host?: string) =>
  new Promise<Server>((resolve, reject) => {
    // Express also calls back when it could not listen, because another program has the port
    const done = (error?: Error) => (error ? reject(error) : resolve(server));
    const server = host ? app.listen(config.PORT, host, done) : app.listen(config.PORT, done);
  });

/** A laptop answers itself and nobody else. "localhost" has two addresses, and both of them have to be ours. */
async function open(app: Express): Promise<Server[]> {
  if (!isLocal() || config.LISTEN_HOST) return [await listen(app, config.LISTEN_HOST)];
  const servers = [await listen(app, "127.0.0.1")];
  const second = await listen(app, "::1").catch((e: NodeJS.ErrnoException) => {
    if (e.code === "EADDRINUSE") throw e;
    return null; // a computer without IPv6
  });
  return second ? [...servers, second] : servers;
}

/** The launcher on a laptop starts this program and talks to it: it asks for a link when somebody wants to open Miso. */
function answerLauncher(stop: () => void) {
  process.on("message", (m: { type?: string }) => {
    if (m.type === "stop") stop();
    if (m.type === "open")
      openingLink()
        .then((url) => process.send?.({ type: "open", url }))
        .catch((e) => process.send?.({ type: "trouble", message: String(e) }));
  });
  process.on("disconnect", stop); // the launcher is gone, so nobody would stop this one any more
  process.send?.({ type: "ready" });
}

async function main() {
  await runMigrations();
  await checkKey();
  if (config.NODE_ENV === "production") for (const w of productionWarnings(config)) logger.warn(w);
  const servers = await open(createApp());
  const ai = await aiConnection();
  logger.info(`API listening on :${config.PORT}`, { edition: config.MISO_EDITION, ai: ai ? `${ai.provider} (${ai.model})` : "none" });

  const clock = isLocal() ? startClock() : null;
  // Without a separate worker/Redis (e.g. quick local runs), run the light tasks in-process.
  if (!clock && config.RUN_SCHEDULER_INLINE) {
    for (const [name, ms] of Object.entries(LIGHT_TASKS) as [TaskName, number][]) {
      setInterval(() => runTask(name).catch((e) => logger.warn(`inline ${name} failed`, { error: String(e) })), ms).unref();
    }
    logger.info("inline scheduler on", { tasks: Object.keys(LIGHT_TASKS), all: Object.keys(SCHEDULE) });
  }

  // Finish the requests that are under way before a restart
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    setTimeout(() => process.exit(0), 10_000).unref();
    const closed = servers.map((s) => new Promise((done) => s.close(done)));
    for (const s of servers) s.closeIdleConnections();
    void Promise.all([...closed, clock?.stop()]).then(() => {
      closeMailboxes();
      process.exit(0);
    });
  };
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, stop);
  if (config.MISO_LAUNCHER) answerLauncher(stop);
  else if (isLocal()) logger.info(`Open Miso in your browser: ${await openingLink(60)}`);
}

main().catch((e) => {
  logger.error("server failed to start", { error: e instanceof Error ? e.stack : String(e) });
  process.exit(1);
});
