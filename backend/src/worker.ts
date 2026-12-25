import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { config, isLocal } from "./config";
import { runMigrations } from "db/migrate";
import { logger } from "./lib/logger";
import { checkKey } from "./services/texts";
import { runTask, SCHEDULE, searchIsDue, tasks, type TaskName } from "./tasks";

/**
 * Background worker: BullMQ (Redis) starts each task on its schedule, with retries. Sending has a lane of
 * its own, so a slow job search never holds up emails.
 */
async function main() {
  if (isLocal()) return logger.info("On a laptop the API does the background work itself, so there's nothing to do here");
  await runMigrations();
  await checkKey();
  const connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
  const queues = { fast: new Queue("jobpilot", { connection }), slow: new Queue("jobpilot-slow", { connection }) };
  const fast: TaskName[] = ["dispatch", "launches", "reminders"];
  for (const [name, pattern] of Object.entries(SCHEDULE) as [TaskName, string][]) {
    const [on, off] = fast.includes(name) ? [queues.fast, queues.slow] : [queues.slow, queues.fast];
    await off.removeJobScheduler(name); // it may have been scheduled there by an older version
    await on.upsertJobScheduler(name, { pattern }, { name, opts: { removeOnComplete: 100, removeOnFail: 200, attempts: 2, backoff: { type: "exponential", delay: 30_000 } } });
  }
  if (await searchIsDue()) await queues.slow.add("discovery" satisfies TaskName, {}, { jobId: "first-search", removeOnComplete: true, removeOnFail: true });
  const run = async (job: { name: string }) => {
    if (!(job.name in tasks)) throw new Error(`unknown task ${job.name}`);
    return runTask(job.name as TaskName);
  };
  const workers = [new Worker("jobpilot", run, { connection, concurrency: 3 }), new Worker("jobpilot-slow", run, { connection, concurrency: 3 })];
  for (const w of workers) {
    w.on("failed", (job, err) => logger.error("task failed", { task: job?.name, error: err.message }));
    w.on("error", (err) => logger.error("worker error", { error: err.message }));
  }
  logger.info("worker started", { tasks: Object.keys(SCHEDULE) });
  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    await Promise.all(workers.map((w) => w.close())); // waits for the tasks that are running
    await Promise.all([queues.fast.close(), queues.slow.close()]);
    connection.disconnect();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((e) => {
  logger.error("worker crashed", { error: e instanceof Error ? e.stack : String(e) });
  process.exit(1);
});
