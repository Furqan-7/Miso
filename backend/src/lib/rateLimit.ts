import { lt, sql } from "drizzle-orm";
import type { NextFunction, Request, Response } from "express";
import { db, schema } from "db";
import { fingerprint } from "./crypto";
import { HttpError } from "./errors";

/** Count one attempt. Kept in Postgres, so every API process sees the same number. */
export async function hit(name: string, key: string, windowMs: number): Promise<{ count: number; resetAt: Date }> {
  const { rateLimits: r } = schema;
  const over = lt(r.resetAt, sql`now()`);
  const [row] = await db
    .insert(r)
    .values({ key: fingerprint(`${name}:${key}`), count: 1, resetAt: new Date(Date.now() + windowMs) })
    .onConflictDoUpdate({ target: r.key, set: { count: sql`case when ${over} then 1 else ${r.count} + 1 end`, resetAt: sql`case when ${over} then excluded.reset_at else ${r.resetAt} end` } })
    .returning({ count: r.count, resetAt: r.resetAt });
  return row;
}

/** Throws once `max` attempts in the window are used up. */
export async function limit(name: string, key: string, max: number, windowMs: number, message = "Too many attempts. Try again in a few minutes.") {
  const r = await hit(name, key, windowMs);
  if (r.count <= max) return;
  const err = new HttpError(429, message);
  err.retryAfter = Math.max(1, Math.ceil((r.resetAt.getTime() - Date.now()) / 1000));
  throw err;
}

/** The same as middleware. */
export function rateLimit(opts: { windowMs: number; max: number; key: (req: Request) => string; name?: string }) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      await limit(opts.name ?? "", opts.key(req), opts.max, opts.windowMs);
      next();
    } catch (e) {
      next(e);
    }
  };
}
