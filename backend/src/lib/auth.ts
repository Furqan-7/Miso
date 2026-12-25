import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import type { NextFunction, Request, Response } from "express";
import { jwtVerify, SignJWT } from "jose";
import { adminEmails, config, isLocal } from "../config";
import { db, schema } from "db";
import { actingFor } from "./actor";
import { HttpError } from "./errors";

const secret = new TextEncoder().encode(config.JWT_SECRET);
export const SESSION_COOKIE = "jp_session";

export type SessionUser = typeof schema.users.$inferSelect;
/** web = the whole account. extension = only what the Chrome extension needs. */
export type Scope = "web" | "extension";
/** How long somebody stays signed in. On their own laptop there's nobody else to keep out. */
const days = (scope: Scope) => (isLocal() ? 365 : scope === "web" ? 30 : 7);

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser;
    }
  }
}

export const hashPassword = (pw: string) => bcrypt.hash(pw, 10);
/** Compared when there's no such account, so the answer takes as long and gives nothing away. */
const NOBODY = bcrypt.hashSync("nobody has this password", 10);
export const verifyPassword = async (pw: string, hash: string | null | undefined) => (await bcrypt.compare(pw, hash || NOBODY)) && Boolean(hash);

/** `version` is the user's sessionVersion: raising it signs out every session made before. */
export async function signSession(userId: string, version = 1, scope: Scope = "web"): Promise<string> {
  return new SignJWT({ v: version, scope }).setProtectedHeader({ alg: "HS256" }).setSubject(userId).setIssuedAt().setExpirationTime(`${days(scope)}d`).sign(secret);
}

async function openSession(token: string): Promise<{ userId: string; version: number; scope: Scope } | null> {
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ["HS256"] });
    if (typeof payload.sub !== "string") return null;
    return { userId: payload.sub, version: typeof payload.v === "number" ? payload.v : 1, scope: payload.scope === "extension" ? "extension" : "web" };
  } catch {
    return null;
  }
}
export const readSession = async (token: string): Promise<string | null> => (await openSession(token))?.userId ?? null;

/** A laptop has no https to itself, and doesn't need it. */
const cookie = () => ({ httpOnly: true, sameSite: "lax", secure: config.NODE_ENV === "production" && !isLocal(), path: "/" }) as const;

export function setSessionCookie(res: Response, token: string) {
  res.cookie(SESSION_COOKIE, token, { ...cookie(), maxAge: days("web") * 86_400_000 });
}
export const clearSessionCookie = (res: Response) => res.clearCookie(SESSION_COOKIE, cookie());
/** A cookie only this browser has, for the minutes a sign-in at Google takes. */
export const setShortCookie = (res: Response, name: string, value: string, minutes: number) => res.cookie(name, value, { ...cookie(), maxAge: minutes * 60_000 });
export const clearShortCookie = (res: Response, name: string) => res.clearCookie(name, cookie());

function tokenFrom(req: Request): string | null {
  const h = req.headers.authorization;
  if (h?.startsWith("Bearer ")) return h.slice(7);
  return (req.cookies?.[SESSION_COOKIE] as string | undefined) ?? null;
}

const allow = (scopes: Scope[]) => async (req: Request, _res: Response, next: NextFunction) => {
  const token = tokenFrom(req);
  const session = token ? await openSession(token) : null;
  if (!session) return next(new HttpError(401, "Not signed in"));
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, session.userId));
  if (!user || user.sessionVersion !== session.version) return next(new HttpError(401, "Not signed in"));
  if (!scopes.includes(session.scope)) return next(new HttpError(403, "The extension can't do this. Open Miso instead."));
  req.user = user;
  actingFor(user.id, next);
};

export const requireAuth = allow(["web"]);
/** For the extension's own routes; the website may use them too. */
export const requireExtension = allow(["web", "extension"]);

export function requireOrgAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.user?.orgId || req.user.orgRole !== "admin") return next(new HttpError(403, "Organization admins only"));
  next();
}

/** Runs this Miso. Anybody can sign up with any address, so it only counts once it's confirmed. */
export const isAdmin = (u: Pick<SessionUser, "email" | "emailVerifiedAt">) => Boolean(u.emailVerifiedAt) && adminEmails.includes(u.email.toLowerCase());

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  next(req.user && isAdmin(req.user) ? undefined : new HttpError(404, "Not found"));
}

/** Narrow `req.user` for handlers mounted after requireAuth. */
export function me(req: Request): SessionUser {
  if (!req.user) throw new HttpError(401, "Not signed in");
  return req.user;
}
