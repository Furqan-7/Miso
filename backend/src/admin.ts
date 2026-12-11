import { createBullBoard } from "@bull-board/api";
import { BullMQAdapter } from "@bull-board/api/bullMQAdapter";
import { ExpressAdapter } from "@bull-board/express";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { Router, type NextFunction, type Request, type Response } from "express";
import { config } from "./config";
import { QUEUE_NAME } from "./tasks";

/** The browser reaches the API through the web app's /backend proxy, so that's the UI's base path. */
export const QUEUE_DASHBOARD_PATH = "/backend/admin/queues";

/**
 * BullMQ dashboard (bull-board) for operators in ADMIN_EMAILS: see scheduled tasks, failures and
 * retries. Created on first use so the API doesn't need Redis to start.
 */
export function queueDashboard(): Router {
  let router: Router | null = null;
  return Router().use((req: Request, res: Response, next: NextFunction) => {
    if (!router) {
      const connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
      const adapter = new ExpressAdapter().setBasePath(QUEUE_DASHBOARD_PATH);
      createBullBoard({ queues: [new BullMQAdapter(new Queue(QUEUE_NAME, { connection }))], serverAdapter: adapter, options: { uiConfig: { boardTitle: "JobPilot tasks" } } });
      router = adapter.getRouter() as Router;
    }
    router(req, res, next);
  });
}
