import { request as ask, type IncomingHttpHeaders } from "node:http";
import type { NextFunction, Request, Response } from "express";
import { config, isExtensionId, isLocal } from "../config";
import { HttpError } from "./errors";
import { logger } from "./logger";

const only = (here: () => boolean) => (_req: Request, _res: Response, next: NextFunction) => next(here() ? undefined : new HttpError(404, "Not found"));
/** Accounts, plans, colleges and pages for strangers: only where Miso runs as a website. */
export const onlineOnly = only(() => !isLocal());
/** What only makes sense on somebody's own computer. */
export const laptopOnly = only(isLocal);

/** Our own pages, and the Chrome extension. */
export const isOurs = (origin: string) => origin === new URL(config.APP_URL).origin || (origin.startsWith("chrome-extension://") && isExtensionId(origin.slice("chrome-extension://".length)));

const THIS_COMPUTER = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;
const LOOKS_ONLY = ["GET", "HEAD", "OPTIONS"];

/**
 * On a laptop, Miso answers that laptop. A website that points its own name at 127.0.0.1 reads nothing, and a
 * page from another program on the same computer can't press buttons here.
 */
export function thisComputerOnly(req: Request, _res: Response, next: NextFunction) {
  if (!isLocal()) return next();
  const names = [req.headers.host ?? "", ...String(req.headers["x-forwarded-host"] ?? "").split(",")].map((h) => h.trim()).filter(Boolean);
  const { origin } = req.headers;
  const ours = !origin || isOurs(origin) || origin === `http://${req.headers.host}`;
  const fine = names.length > 0 && names.every((h) => THIS_COMPUTER.test(h)) && (ours || LOOKS_ONLY.includes(req.method));
  next(fine ? undefined : new HttpError(403, "Miso only answers the computer it runs on."));
}

/** These describe one connection, not the answer, so they stop here. */
const passOn = ({ connection: _c, "keep-alive": _k, "transfer-encoding": _t, ...headers }: IncomingHttpHeaders) => headers;

/**
 * On a laptop everything has one address: the API answers its own requests and passes the rest on to the
 * website, which listens on a port that nobody has to know.
 */
export function website(req: Request, res: Response, next: NextFunction) {
  if (!LOOKS_ONLY.includes(req.method)) return next(new HttpError(404, "Not found"));
  const to = new URL(config.WEB_URL!);
  const passed = ask({ hostname: to.hostname, port: to.port, method: req.method, path: req.originalUrl, headers: { ...passOn(req.headers), "x-forwarded-host": req.headers.host } }, (answer) => {
    res.writeHead(answer.statusCode ?? 502, passOn(answer.headers));
    answer.pipe(res);
    answer.on("error", () => res.destroy());
  });
  passed.on("error", (e) => {
    if (res.headersSent || res.destroyed) return res.destroy();
    logger.warn("the website didn't answer", { error: e.message });
    res.status(502).set("retry-after", "2").type("text/plain").send("Miso is still starting. Try again in a few seconds.");
  });
  res.on("close", () => passed.destroy());
  passed.end();
}
