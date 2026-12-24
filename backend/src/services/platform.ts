import { eq, sql } from "drizzle-orm";
import { db, schema } from "db";
import type { Conn } from "./applications";

async function read<T extends object>(key: string, q: Conn = db): Promise<Partial<T>> {
  const [row] = await q.select().from(schema.platformSettings).where(eq(schema.platformSettings.key, key));
  return (row?.value ?? {}) as Partial<T>;
}
async function write(key: string, value: Record<string, unknown>) {
  await db.insert(schema.platformSettings).values({ key, value }).onConflictDoUpdate({ target: schema.platformSettings.key, set: { value, updatedAt: new Date() } });
}

export interface SendingSwitch {
  off: boolean;
  reason: string;
  by: string;
  at: string;
}
/** The one switch that stops every email on the platform. */
export const sendingSwitch = (q: Conn = db) => read<SendingSwitch>("sending", q);
export const setSendingSwitch = (s: { off: boolean; reason?: string; by: string }) => write("sending", { off: s.off, reason: s.reason ?? "", by: s.by, at: new Date().toISOString() });

/** Each task says when it last finished, so a stopped worker gets noticed. */
export async function heartbeat(task: string, ok: boolean, note?: string) {
  const beat = JSON.stringify({ [task]: { at: new Date().toISOString(), ok, ...(note ? { note: note.slice(0, 300) } : {}) } });
  await db
    .insert(schema.platformSettings)
    .values({ key: "heartbeat", value: JSON.parse(beat) })
    .onConflictDoUpdate({ target: schema.platformSettings.key, set: { value: sql`${schema.platformSettings.value} || ${beat}::jsonb`, updatedAt: new Date() } });
}
export type Heartbeats = Record<string, { at: string; ok: boolean; note?: string }>;
export const heartbeats = () => read<Heartbeats>("heartbeat") as Promise<Heartbeats>;

/** Emails go out every minute. Five minutes without a sign of life means the worker isn't running. */
export async function workerState(now = new Date()): Promise<{ ok: boolean; lastRun: string | null }> {
  const last = (await heartbeats()).dispatch?.at ?? null;
  return { ok: last !== null && now.getTime() - Date.parse(last) < 5 * 60_000, lastRun: last };
}
