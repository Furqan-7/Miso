/** TEMPORARY: stands in for the API while the test login is on (see app/demo/answer.ts). Otherwise next.config.ts sends /backend/* to the API and this never runs. */
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { demoAnswer } from "@/app/demo/answer";

const EMAIL = "demo@jobpilot.dev";
const PASSWORD = "demo12345";
const COOKIE = "miso_demo";
const PUBLIC = /^\/(public|auth\/providers)(\/|$)/;

const no = (status: number, error: string) => Response.json({ error }, { status });
const unavailable = () => no(404, "Not found");

type Context = { params: Promise<{ path: string[] }> };
const pathOf = async (ctx: Context) => `/${(await ctx.params).path.join("/")}`;

export async function GET(req: NextRequest, ctx: Context) {
  if (!process.env.DEMO_LOGIN) return unavailable();
  const path = await pathOf(ctx);
  if (!PUBLIC.test(path) && !(await cookies()).has(COOKIE)) return no(401, "Sign in first");
  const answer = demoAnswer(path, req.nextUrl.searchParams);
  return answer === undefined ? no(404, "The test login has no sample for this.") : Response.json(answer);
}

export async function POST(req: NextRequest, ctx: Context) {
  if (!process.env.DEMO_LOGIN) return unavailable();
  const path = await pathOf(ctx);
  const jar = await cookies();
  if (path === "/auth/login") {
    const { email, password } = (await req.json().catch(() => ({}))) as { email?: string; password?: string };
    if (email?.trim().toLowerCase() !== EMAIL || password !== PASSWORD) return no(401, "Wrong email or password. Only the test login works here.");
    jar.set(COOKIE, "1", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 7 * 86_400 });
    return Response.json({ user: (demoAnswer("/auth/me") as { user: unknown }).user });
  }
  if (path === "/auth/logout") {
    jar.delete(COOKIE);
    return Response.json({ ok: true });
  }
  if (path === "/notifications/read-all") return Response.json({ ok: true });
  if (path === "/campaigns/preview") return Response.json(demoAnswer(path));
  return refuse();
}

/** Nothing is kept, so saying "saved" would be a lie. */
const refuse = () => (process.env.DEMO_LOGIN ? no(409, "This is the test login with sample data, so nothing is saved or sent.") : unavailable());
export { refuse as DELETE, refuse as PATCH, refuse as PUT };
