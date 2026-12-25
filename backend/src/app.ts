import "./lib/polyfills"; // must load before pdf.js (see file)
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Request, type Response } from "express";
import { requireAuth, requireExtension } from "./lib/auth";
import { config, isLocal, takesPayments } from "./config";
import { pool } from "db";
import { isOurs, onlineOnly, thisComputerOnly, website } from "./lib/edition";
import { errorHandler } from "./lib/errors";
import { accountRouter } from "./routes/account";
import { adminRouter } from "./routes/admin";
import { aiRouter } from "./routes/ai";
import { authRouter } from "./routes/auth";
import { billingRouter, type RawRequest, stripeWebhook } from "./routes/billing";
import { companiesRouter, contactsRouter } from "./routes/companies";
import { crmRouter } from "./routes/crm";
import { dashboardRouter } from "./routes/dashboard";
import { extensionRouter } from "./routes/extension";
import { gmailWebhook, inboxRouter, openPixel, outlookWebhook, unsubscribe, unsubscribePage } from "./routes/inbox";
import { jobsRouter } from "./routes/jobs";
import { kitRouter, networkRouter, proofRouter } from "./routes/kit";
import { mailboxesRouter, oauthCallback } from "./routes/mailboxes";
import { analyticsRouter, notificationsRouter } from "./routes/misc";
import { orgRouter } from "./routes/org";
import { campaignsRouter, outreachRouter, sendingRouter } from "./routes/outreach";
import { profileRouter } from "./routes/profile";
import { publicRouter } from "./routes/public";
import { aiConnection } from "./services/aiSettings";
import { workerState } from "./services/platform";

/** This API answers with data and two tiny pages of its own, so nothing in an answer may run or be framed. */
const HEADERS = {
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  ...(config.NODE_ENV === "production" && !isLocal() ? { "strict-transport-security": "max-age=31536000" } : {}),
};

export function createApp() {
  const app = express();
  app.set("trust proxy", config.TRUST_PROXY);
  app.disable("x-powered-by");
  app.use(thisComputerOnly);
  // One address for the website and the API: only what's under these two names is ours to answer
  const names = config.WEB_URL ? ["/api", "/backend"] : ["/api"];
  if (config.WEB_URL) app.use((req, res, next) => (/^\/(?:api|backend)(?:\/|$)/.test(req.path) ? next() : website(req, res, next)));
  app.use((_req, res, next) => {
    res.set(HEADERS);
    next();
  });
  app.use(cors({ origin: (origin, cb) => cb(null, !origin || isOurs(origin)), credentials: true }));
  // Stripe signs the exact bytes it sends
  app.use(express.json({ limit: "2mb", verify: (req, _res, raw) => void (/\/webhooks\/stripe$/.test(req.url ?? "") && ((req as RawRequest).raw = raw)) }));
  app.use(cookieParser());

  const api = express.Router();
  api.get("/health", async (_req: Request, res: Response) => {
    await pool.query("select 1");
    res.json({ ok: true, edition: config.MISO_EDITION, ai: Boolean(await aiConnection()), payments: takesPayments(), worker: await workerState() });
  });
  /** For an uptime monitor: fails when emails have stopped going out because the worker is down. */
  api.get("/health/worker", async (_req: Request, res: Response) => {
    const worker = await workerState();
    res.status(worker.ok ? 200 : 503).json(worker);
  });

  // For people without a session: visitors, mail servers, Google and Microsoft
  api.use(["/webhooks", "/t", "/public"], onlineOnly);
  api.use("/auth", authRouter);
  api.get("/oauth/:provider/callback", oauthCallback);
  api.post("/webhooks/gmail", gmailWebhook);
  api.post("/webhooks/outlook", outlookWebhook);
  api.post("/webhooks/stripe", stripeWebhook);
  api.get("/t/o/:id", openPixel);
  api.get("/t/u/:id{/:to}", unsubscribePage);
  api.post("/t/u/:id{/:to}", unsubscribe); // RFC 8058 one-click
  api.use("/public", publicRouter);

  // Everything from here on is somebody's own data
  api.use((_req, res, next) => {
    res.set("cache-control", "no-store");
    next();
  });
  api.use("/extension", requireExtension, extensionRouter);
  api.use(requireAuth);
  api.use(["/billing", "/org", "/admin"], onlineOnly);
  api.use(dashboardRouter);
  api.use("/account", accountRouter);
  api.use("/ai", aiRouter);
  api.use("/profile", profileRouter);
  api.use("/jobs", kitRouter);
  api.use("/jobs", jobsRouter);
  api.use("/companies", companiesRouter);
  api.use("/contacts", contactsRouter);
  api.use("/network", networkRouter);
  api.use("/proof", proofRouter);
  api.use("/outreach", outreachRouter);
  api.use("/campaigns", campaignsRouter);
  api.use("/sending", sendingRouter);
  api.use("/mailboxes", mailboxesRouter);
  api.use("/inbox", inboxRouter);
  api.use("/crm", crmRouter);
  api.use("/analytics", analyticsRouter);
  api.use("/notifications", notificationsRouter);
  api.use("/billing", billingRouter);
  api.use("/org", orgRouter);
  api.use("/admin", adminRouter);

  app.use(names, api);
  app.use((_req, res) => res.status(404).json({ error: "Not found" }));
  app.use(errorHandler);
  return app;
}
