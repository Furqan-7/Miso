import type { NextFunction, Request, Response } from "express";
import { Redis } from "ioredis";
import { config } from "../config";
import { HttpError } from "./errors";
import { logger } from "./logger";

/**
 * Fixed-window rate limiter. Counters live in Redis (shared by every API replica) when
 * RATE_LIMIT_REDIS is on, which is the default in production. If Redis can't be reached, the
 * request is counted in this process's memory instead, so a Redis outage never locks people out
 * and limits still apply per instance.
 */
export interface RateLimitOptions {
  /** Separates counters of different limiters that might build the same key. */
  name: string;
  windowMs: number;
  max: number;
  key: (req: Request) => string;
}

const useRedis = () => config.RATE_LIMIT_REDIS ?? config.NODE_ENV === "production";

let redis: Redis | null = null;
function client(): Redis {
  redis ??= new Redis(config.REDIS_URL, { lazyConnect: false, maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 2000 });
  redis.on("error", () => undefined); // reported per request below
  return redis;
}

/** INCR + set the expiry on the first hit, atomically. Returns [count, ms until reset]. */
const SCRIPT = `local c = redis.call('INCR', KEYS[1])
if c == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return {c, redis.call('PTTL', KEYS[1])}`;

let warned = 0;

export function rateLimit(opts: RateLimitOptions) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  const memoryHit = (k: string): [number, number] => {
    const now = Date.now();
    if (hits.size > 10_000) for (const [key, v] of hits) if (v.resetAt < now) hits.delete(key);
    const e = hits.get(k);
    if (!e || e.resetAt < now) {
      hits.set(k, { count: 1, resetAt: now + opts.windowMs });
      return [1, opts.windowMs];
    }
    e.count++;
    return [e.count, e.resetAt - now];
  };

  return async (req: Request, res: Response, next: NextFunction) => {
    const k = `rl:${opts.name}:${opts.key(req)}`;
    let count: number;
    let ttl: number;
    if (useRedis()) {
      try {
        const r = (await client().eval(SCRIPT, 1, k, String(opts.windowMs))) as [number, number];
        [count, ttl] = [Number(r[0]), Math.max(0, Number(r[1]))];
      } catch (e) {
        if (Date.now() - warned > 60_000) {
          warned = Date.now();
          logger.warn("rate limiter: Redis unavailable, counting in memory", { error: String(e) });
        }
        [count, ttl] = memoryHit(k);
      }
    } else {
      [count, ttl] = memoryHit(k);
    }
    if (count > opts.max) {
      res.setHeader("retry-after", Math.max(1, Math.ceil(ttl / 1000)));
      return next(new HttpError(429, "Too many attempts. Try again in a few minutes."));
    }
    next();
  };
}
