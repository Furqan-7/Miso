import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { logger } from "./logger";

export class HttpError extends Error {
  /** Seconds until it makes sense to try again. */
  retryAfter?: number;
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

export const notFound = (what = "Not found") => new HttpError(404, what);
export const badRequest = (msg: string, details?: unknown) => new HttpError(400, msg, details);
export const forbidden = (msg = "Forbidden") => new HttpError(403, msg);
export const paymentRequired = (msg: string) => new HttpError(402, msg);
/** The thing changed in the meantime, or the user has to confirm something first. */
export const conflict = (msg: string, details?: unknown) => new HttpError(409, msg, details);

/** Wrap async handlers so thrown errors reach the error middleware (Express 5 does this too). */
export const ah =
  <T extends (req: Request, res: Response, next: NextFunction) => Promise<unknown>>(fn: T) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res, next).catch(next);

/** Postgres' own code for an error, also when Drizzle wrapped it. */
export function pgCode(err: unknown): string | undefined {
  for (let e = err as { code?: unknown; cause?: unknown } | undefined, i = 0; e && i < 4; e = e.cause as typeof e, i++) if (typeof e.code === "string" && /^[0-9A-Z]{5}$/.test(e.code)) return e.code;
  return undefined;
}

/** A limit somebody ran into, with the box it's about: "The role title is too long, 200 characters at most". */
function limitInWords(i: ZodError["issues"][number]): string | undefined {
  const box = i.path.filter((p) => typeof p === "string").at(-1)?.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);
  if (!box || (i.code !== "too_big" && i.code !== "too_small")) return undefined;
  if (i.origin === "string") return i.code === "too_big" ? `The ${box} is too long, ${i.maximum.toLocaleString("en-US")} characters at most` : i.minimum === 1 ? `The ${box} is missing` : undefined;
  if (i.origin === "number") return i.code === "too_big" ? `The ${box} can't be more than ${i.maximum}` : `The ${box} can't be less than ${i.minimum}`;
  return undefined;
}

export function errorHandler(err: unknown, _req: Request, res: Response, next: NextFunction) {
  if (res.headersSent) return next(err);
  if (err instanceof ZodError) {
    // Messages we wrote say what to do; the library's own ("Invalid input: expected string…") don't help anybody
    const said = err.issues.find((i) => !/^(?:invalid|too (?:small|big)|unrecognized)/i.test(i.message));
    return res.status(400).json({ error: said?.message ?? err.issues.map(limitInWords).find(Boolean) ?? "Invalid input", details: err.issues });
  }
  if (err instanceof HttpError) {
    if (err.retryAfter) res.setHeader("retry-after", err.retryAfter);
    return res.status(err.status).json({ error: err.message, details: err.details });
  }
  // A malformed id in the address is just something that doesn't exist
  const pg = pgCode(err);
  if (pg === "22P02") return res.status(404).json({ error: "Not found" });
  if (pg === "22021" || pg === "22P05" || pg === "22003") return res.status(400).json({ error: "Invalid input" });
  // Body parsers and the file upload report the client's mistakes this way
  const e = err as { status?: unknown; expose?: unknown; code?: unknown; name?: unknown };
  if (e?.name === "MulterError") return e.code === "LIMIT_FILE_SIZE" ? res.status(413).json({ error: "That file is too large" }) : res.status(400).json({ error: "That upload didn't work. Send one file." });
  if (typeof e?.status === "number" && e.status >= 400 && e.status < 500 && e.expose) {
    return res.status(e.status).json({ error: e.status === 413 ? "That's too much data" : "Invalid request" });
  }
  logger.error("unhandled error", { error: err instanceof Error ? err.stack : String(err) });
  return res.status(500).json({ error: "Internal server error" });
}
