import { appendFileSync } from "node:fs";
import { and, between, eq, inArray, lt } from "drizzle-orm";
import { isInSendWindow } from "shared";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { db, pool, schema } from "db";
import { decodeWords, mail, type Box, type Mail } from "./mailServer";
import { account, campaign, connect, DAY, earnAutopilot, HOUR, MINUTE, newUser, NO_GAP, person, quiet, workday, type TestUser } from "./helpers";

vi.mock("../src/lib/http", async (orig) => ({ ...(await orig<object>()), httpFetch: (await import("./mailServer")).fakeFetch }));
// The writer's backup text, but counted as written by AI: otherwise autopilot would never send any of it
vi.mock("../src/lib/llm", async (orig) => ({ ...(await orig<object>()), aiStructured: async (r: { fallback: () => unknown }) => ({ data: await r.fallback(), source: "ai" }) }));

const { createApp } = await import("../src/app");
const { dispatchDue } = await import("../src/services/dispatch");
const { syncAll } = await import("../src/services/sync");
const { writeDueFollowups } = await import("../src/services/followups");
const { autopilotApprove, draftEmail, ensureFollowups } = await import("../src/services/sequencer");
const app = createApp();

/**
 * Weeks of use in a few seconds: random clicks, answers, bounces, outages and crashes, with two workers
 * running all the time. Whatever happens, some things must never happen. They are checked against what
 * really arrived in the pretend mailboxes, not against what our database says.
 *
 * NEVER_SEEDS=50 pnpm --filter backend exec vitest run test/never.test.ts   → a longer run
 */
const SEEDS = Number(process.env.NEVER_SEEDS ?? 6);
const FIRST_SEED = Number(process.env.NEVER_FROM ?? 1);
const STEPS = 90;
/** Follow-ups come quickly here, so that a few days hold as much as a month. */
const QUICK = [{ dayOffset: 0, kind: "initial" as const }, { dayOffset: 1, kind: "followup" as const }, { dayOffset: 2, kind: "followup" as const }, { dayOffset: 4, kind: "followup" as const }];

/** Same seed, same choices. */
function dice(seed: number) {
  let s = seed * 7919;
  const roll = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { roll, pick: <T>(xs: readonly T[]): T => xs[Math.floor(roll() * xs.length)], chance: (p: number) => roll() < p };
}

interface Sender {
  user: TestUser;
  row: typeof schema.users.$inferSelect;
  box: Box;
  accountId: string;
  campaignId: string;
  autopilot: boolean;
  limit: number;
  paused: boolean;
}
/** What the user last said about an email, as the app confirmed it to them. */
interface Said {
  state: "approved" | "cancelled" | "taken back";
  at: number;
  rush: boolean;
  body: string;
}

const addressOf = (m: Mail) => (m.headers.To.match(/<([^<>]+)>\s*$/)?.[1] ?? m.headers.To).trim().toLowerCase();
const trackingOf = (m: Mail) => m.headers["X-Miso-Id"] ?? m.html.match(/\/api\/t\/o\/([\w-]+)\.gif/)?.[1] ?? "?";

afterEach(() => {
  vi.useRealTimers();
});
afterAll(() => pool.end());

describe("whatever happens", () => {
  it.each(Array.from({ length: SEEDS }, (_, i) => FIRST_SEED + i))("week of chaos #%i", async (seed) => {
    await quiet();
    const { roll, pick, chance } = dice(seed);
    const realStart = Date.now();
    vi.useFakeTimers({ toFake: ["Date"], now: workday(2, 9) });
    const log: string[] = [];
    const say = (what: string) => void log.push(`${new Date().toISOString().slice(5, 16)} ${what}`);
    const gap = seed % 2 ? NO_GAP : { minGapSeconds: 90, maxGapSeconds: 420 };

    // Three users: Gmail, Outlook, and one on autopilot. They write to the same people
    const senders: Sender[] = [];
    for (const [i, provider] of (["gmail", "outlook", "gmail"] as const).entries()) {
      const user = await newUser(app, { plan: "pro" });
      const limit = pick([2, 3, 6]);
      const { account: a, box } = await connect(user, provider, { dailyLimit: limit });
      if (i === 2) await earnAutopilot(user.id);
      const c = await campaign(user.id, { mode: i === 2 ? "autopilot" : "approval", emailAccountId: a.id, sequence: QUICK });
      const [row] = await db.select().from(schema.users).where(eq(schema.users.id, user.id));
      senders.push({ user, row, box, accountId: a.id, campaignId: c.id, autopilot: i === 2, limit, paused: false });
    }
    const people = await Promise.all(Array.from({ length: 12 }, () => person()));

    const said = new Map<string, Said>();
    const known: { id: string; s: Sender }[] = [];
    const answers: { pair: string; step: number; at: number; readAt?: number }[] = []; // "user|person", when it came, when we read it
    const seen = new Set<Mail>();
    const delivered = new Map<string, Mail[]>(); // tracking id → what arrived
    let step = 0;
    let busy = new Set<string>();
    const fail = (rule: string, about: string): never => {
      throw new Error(`Seed ${seed}, step ${step}: ${rule}\n  ${about}\n  Last steps:\n    ${log.slice(-40).join("\n    ")}`);
    };

    // ---- what users and other people do
    const approve = async (s: Sender, id: string, body: string) => {
      const rush = chance(0.4);
      const ask = (confirm: string[]) => s.user.agent.post(`/api/outreach/messages/${id}/approve`).send({ sendNow: rush, confirm });
      let r = await ask([]);
      if (r.status === 409 && r.body.details?.needsConfirmation) {
        const codes = r.body.details.needsConfirmation.map((c: { code: string }) => c.code) as string[];
        if (codes.includes("unconfirmed_send")) return; // it may have left: this user leaves it alone
        r = await ask(codes);
      }
      say(`approve ${id.slice(0, 4)} rush=${rush} → ${r.status}${r.status === 200 ? "" : ` ${r.body.error}`}`);
      if (r.status === 200) said.set(id, { state: "approved", at: Date.now(), rush, body: r.body.message.body ?? body });
    };
    const one = (): { id: string; s: Sender } | undefined => {
      const free = known.filter((k) => !busy.has(k.id));
      const k = free.length ? pick(free) : undefined;
      if (k) busy.add(k.id);
      return k;
    };
    const clicks: Record<string, () => Promise<unknown>> = {
      write: async () => {
        const s = pick(senders);
        const p = pick(people);
        const jobless = { contactId: p.id };
        if (s.autopilot) {
          const m = await draftEmail(s.row, { contactId: p.id, campaignId: s.campaignId }).catch(() => null);
          if (!m || busy.has(m.id) || said.has(m.id)) return;
          busy.add(m.id);
          if (!known.some((k) => k.id === m.id)) known.push({ id: m.id, s });
          const u = await autopilotApprove(m);
          say(`autopilot ${m.id.slice(0, 4)} to ${p.email} → ${u.status} ${u.holdReasons.map((h) => h.code).join()}${u.sample ? " sample" : ""}`);
          return;
        }
        const r = await s.user.agent.post("/api/outreach/drafts").send(jobless);
        if (r.status !== 201) return;
        const id = r.body.message.id as string;
        if (busy.has(id)) return;
        busy.add(id);
        if (!known.some((k) => k.id === id)) known.push({ id, s });
        await db.update(schema.messages).set({ campaignId: s.campaignId }).where(eq(schema.messages.id, id));
        say(`${s.box.provider} writes ${id.slice(0, 4)} to ${p.email}`);
        if (chance(0.85)) await approve(s, id, r.body.message.body);
      },
      // Mostly what's waiting for them, now and then something odd
      approve: async () => {
        const waiting = await db.select({ id: schema.messages.id }).from(schema.messages).where(and(inArray(schema.messages.status, ["draft", "pending_approval", "held"]), inArray(schema.messages.campaignId, senders.map((s) => s.campaignId)))).orderBy(schema.messages.trackingId);
        const open = known.filter((k) => !busy.has(k.id) && waiting.some((w) => w.id === k.id));
        const k = open.length && chance(0.85) ? pick(open) : one();
        if (!k) return;
        busy.add(k.id);
        await approve(k.s, k.id, "");
      },
      undo: async () => {
        const k = one();
        if (!k) return;
        const r = await k.s.user.agent.post(`/api/outreach/messages/${k.id}/undo`);
        say(`undo ${k.id.slice(0, 4)} → ${r.status}`);
        if (r.status === 200) said.set(k.id, { state: "taken back", at: Date.now(), rush: false, body: "" });
      },
      cancel: async () => {
        const k = one();
        if (!k) return;
        const r = await k.s.user.agent.post(`/api/outreach/messages/${k.id}/cancel`);
        say(`cancel ${k.id.slice(0, 4)} → ${r.status}`);
        if (r.status === 200) said.set(k.id, { state: "cancelled", at: Date.now(), rush: false, body: "" });
      },
      edit: async () => {
        const k = one();
        if (!k) return;
        const now = await k.s.user.agent.get(`/api/outreach/messages/${k.id}`);
        if (now.status !== 200 || !now.body.message.body) return;
        const body = `${now.body.message.body}\n\nI like how your team writes about ${pick(["design", "testing", "shipping", "docs"])}.`;
        const r = await k.s.user.agent.patch(`/api/outreach/messages/${k.id}`).send({ body });
        say(`edit ${k.id.slice(0, 4)} → ${r.status} ${r.body.message?.status ?? r.body.error}`);
        if (r.status !== 200) return;
        if (r.body.message.status === "scheduled") said.set(k.id, { state: "approved", at: Date.now(), rush: said.get(k.id)?.rush ?? false, body });
        else said.set(k.id, { state: "taken back", at: Date.now(), rush: false, body });
      },
      pause: async () => {
        const s = pick(senders);
        if (busy.has(s.user.id)) return;
        busy.add(s.user.id);
        const paused = !s.paused;
        await s.user.agent.post(`/api/sending/${paused ? "pause" : "resume"}`).expect(200);
        say(`${s.box.provider} ${paused ? "pauses" : "resumes"}`);
        s.paused = paused;
      },
      answer: async () => {
        const s = pick(senders);
        const got = s.box.sent.filter((m) => seen.has(m));
        if (!got.length) return;
        const m = pick(got);
        const text = pick(["Sounds great, let's talk next week!", "No thanks, we're not hiring.", "Please stop emailing me.", "Hmm, what do you mean?"]);
        // Now and then they don't press "reply" but write a new email
        mail.reply(s.box.email, m, text, chance(0.3) ? { newThread: true, subject: "Your email" } : {});
        say(`${addressOf(m)} answers ${s.box.provider}: ${text}`);
        answers.push({ pair: `${s.user.id}|${addressOf(m)}`, step, at: Date.now() });
      },
      away: async () => {
        const s = pick(senders);
        const got = s.box.sent.filter((m) => seen.has(m));
        if (got.length) mail.reply(s.box.email, pick(got), "I'm out of the office until next Monday.", { headers: { "Auto-Submitted": "auto-replied" } });
      },
      bounce: async () => {
        const s = pick(senders);
        const got = s.box.sent.filter((m) => seen.has(m));
        if (got.length) mail.bounce(s.box.email, pick(got), pick(["5.1.1", "4.4.1", "5.7.1"]));
      },
      unsubscribe: async () => {
        const s = pick(senders);
        const got = s.box.sent.filter((m) => seen.has(m));
        if (!got.length) return;
        const { default: request } = await import("supertest");
        const m = pick(got);
        await request(app).post(`/api/t/u/${trackingOf(m)}`).expect(200);
        say(`${addressOf(m)} unsubscribes`);
      },
    };
    const deck = Object.entries({ write: 8, approve: 16, undo: 2, cancel: 1, edit: 3, pause: 1, answer: 4, away: 1, bounce: 1, unsubscribe: 1 }).flatMap(([what, n]) => Array.from({ length: n }, () => what));

    // ---- what goes wrong
    const trouble = () => {
      const sending = /POST .*send$/;
      const [when, what] = pick([
        [sending, { lost: true }],
        [sending, { lost: true }],
        [sending, { lost: true }],
        [sending, { lost: true }],
        [sending, { dropped: true }],
        [sending, { dropped: true }],
        [sending, { refused: true }],
        [sending, { status: 503 }],
        [sending, { status: 429, headers: { "retry-after": "900" } }],
        [sending, { status: 400 }],
        [/GET .*(messages|threads)/, { status: 503 }],
        [/GET .*(messages|threads)/, { lost: true }],
        [/token$/, { status: 500 }],
        [/history$/, { status: 503 }],
      ] as const);
      mail.trouble(when, what, pick([1, 1, 2, 4]));
      say(`trouble ${when} ${JSON.stringify(what)}`);
    };

    // ---- what must never happen
    const firstSent = new Map<string, number>(); // follow-up → when the first email of its conversation left
    const firstAfter = (row: { parentId: string | null }, at: number) => (firstSent.get(row.parentId ?? "") ?? 0) > at;
    const check = async (before: { blocked: Set<string>; paused: Set<string> }) => {
      const fresh = senders.flatMap((s) => s.box.sent.filter((m) => !seen.has(m)).map((m) => ({ s, m })));
      if (!fresh.length) return;
      const rows = await db.select().from(schema.messages).where(inArray(schema.messages.trackingId, fresh.map((f) => trackingOf(f.m))));
      for (const { s, m } of fresh) {
        seen.add(m);
        const to = addressOf(m);
        const at = m.at.getTime();
        const row = rows.find((r) => r.trackingId === trackingOf(m)) ?? fail("an email left that we don't know", to);
        const id = row.id.slice(0, 4);
        say(`→ ${id} (${row.kind}) left from ${s.box.provider} to ${to}`);
        const copies = delivered.get(row.trackingId) ?? [];
        if (copies.length) fail("never twice", `${id} to ${to}`);
        delivered.set(row.trackingId, [m]);
        firstSent.set(row.id, row.kind === "cold" ? at : (firstSent.get(row.parentId!) ?? at));

        const word = said.get(row.id);
        if (word?.state === "cancelled") fail("never after cancel", `${id} to ${to}`);
        if (word?.state === "taken back") fail("never after undo", `${id} to ${to}`);
        if (!word && !s.autopilot) fail("never without a yes", `${id} to ${to}`);
        if (before.paused.has(s.user.id) && s.paused) fail("never while paused", `${id} to ${to}`);
        if (before.blocked.has(`*|${to}`) || before.blocked.has(`${s.user.id}|${to}`)) fail("never to somebody who asked to stop, or a dead address", `${id} to ${to}`);
        const approvedAt = word?.at ?? row.approvedAt!.getTime();
        // A follow-up never crosses an answer. A new first email may come after one, but only if the user knew about it
        const crossed = answers.find((a) => a.pair === `${s.user.id}|${to}` && a.step < step && (row.kind === "followup" ? !firstAfter(row, a.at) : !(a.readAt && a.readAt < approvedAt)));
        if (crossed) fail("never after a reply", `${id} (${row.kind}) to ${to}, answered in step ${crossed.step}`);

        if (at < approvedAt + 5 * MINUTE) fail("never before the five minutes are over", `${id}, ${(at - approvedAt) / MINUTE} minutes`);
        const rushed = word?.rush && at - approvedAt < 2 * HOUR;
        if (!rushed && !isInSendWindow("Asia/Kolkata", m.at)) fail("never outside hours", `${id} at ${m.at.toISOString()}`);
        if (word?.body && !decodeWords(m.html).includes(word.body.split("\n").at(-1)!.replace(/&/g, "&amp;").replace(/'/g, "&#39;"))) fail("never an older version of the text", `${id} should end with "${word.body.split("\n").at(-1)}"`);

        const mine = s.box.sent.filter((x) => seen.has(x) && x !== m).map((x) => x.at.getTime());
        if (mine.filter((t) => t > at - DAY).length + 1 > s.limit) fail("never over the daily limit", `${s.box.email}, limit ${s.limit}`);
        if (gap.minGapSeconds && mine.some((t) => Math.abs(t - at) < gap.minGapSeconds * 1000)) fail("never two at once from one mailbox", s.box.email);
        if (row.kind === "cold") {
          const others = senders.filter((o) => o !== s).flatMap((o) => o.box.sent.filter((x) => seen.has(x) && addressOf(x) === to && !/^re:/i.test(decodeWords(x.headers.Subject))));
          if (others.some((x) => x.at.getTime() > at - DAY)) fail("never two strangers a day", to);
          if (others.filter((x) => x.at.getTime() > at - 7 * DAY).length >= 3) fail("never more than three strangers a week", to);
        }
      }
    };
    const standing = async () => {
      const off = await db.select().from(schema.suppressions).where(inArray(schema.suppressions.email, people.map((p) => p.email!)));
      return { blocked: new Set(off.map((x) => `${x.scope === "platform" ? "*" : x.userId}|${x.email}`)), paused: new Set(senders.filter((s) => s.paused).map((s) => s.user.id)) };
    };
    /** The database's clock isn't faked, so put in the time it is in this story. */
    const setClocks = async () => {
      const now = new Date();
      const real = new Date(realStart - HOUR);
      const late = new Date(realStart + HOUR);
      await db.update(schema.messages).set({ createdAt: now }).where(and(between(schema.messages.createdAt, real, late), inArray(schema.messages.userId, senders.map((s) => s.user.id))));
      const read = await db.update(schema.replies).set({ createdAt: now }).where(and(between(schema.replies.createdAt, real, late), inArray(schema.replies.userId, senders.map((s) => s.user.id)))).returning();
      for (const r of read) for (const a of answers) if (a.pair === `${r.userId}|${r.fromEmail}` && Math.abs(a.at - r.receivedAt.getTime()) < 1000) a.readAt ??= now.getTime();
    };
    const wait = (minutes: number) => vi.setSystemTime(Date.now() + minutes * MINUTE);
    /** Follow-ups come into being by themselves. The user sees them in the app and may click on them too. */
    const lookAround = async () => {
      const rows = await db.select({ id: schema.messages.id, userId: schema.messages.userId }).from(schema.messages).where(inArray(schema.messages.campaignId, senders.map((s) => s.campaignId)));
      for (const r of rows) if (!known.some((k) => k.id === r.id)) known.push({ id: r.id, s: senders.find((s) => s.user.id === r.userId)! });
    };

    for (step = 1; step <= STEPS; step++) {
      // Most happens during the day; nights and weekends pass quickly
      wait(pick(isInSendWindow("Asia/Kolkata", new Date()) ? [2, 3, 6, 6, 11, 20, 45, 90] : [20, 120, 600, 900]) + roll());
      busy = new Set();
      await lookAround();
      if (chance(0.4)) trouble();
      const before = await standing();
      const now = new Date();
      await Promise.all([
        dispatchDue(now, gap),
        dispatchDue(now, gap),
        ...(chance(0.12) ? [syncAll(now, 5)] : []), // rarely, so answers often sit there unread
        ...(chance(0.5) ? [writeDueFollowups(now)] : []),
        ...(chance(0.1) ? [ensureFollowups(now)] : []),
        ...Array.from({ length: Math.floor(roll() * 7) }, () => clicks[pick(deck)]()),
      ]);
      await check(before);
      await setClocks();
      if (chance(0.7)) mail.calm();
    }

    // ---- and in the end everything is accounted for
    mail.calm();
    for (const s of senders) {
      if (s.paused) await s.user.agent.post("/api/sending/resume").expect(200);
      s.paused = false;
    }
    // One look a day falls in working hours, so a mailbox with a long queue and a weekend in between gets more days
    const waiting = async () => (await db.select({ id: schema.messages.id }).from(schema.messages).where(and(inArray(schema.messages.userId, senders.map((s) => s.user.id)), eq(schema.messages.status, "scheduled"), lt(schema.messages.scheduledAt, new Date(Date.now() - DAY))))).length;
    for (let i = 0; i < 30 || (i < 90 && (await waiting())); i++, step++) {
      wait(i < 3 ? 15 : 360);
      await db.update(schema.emailAccounts).set({ status: "active", cooldownUntil: null, resumedAt: new Date() }).where(inArray(schema.emailAccounts.id, senders.map((s) => s.accountId)));
      const before = await standing();
      await dispatchDue(new Date(), gap);
      await syncAll(new Date(), 5);
      await check(before);
      await setClocks();
    }
    const all = await db.select().from(schema.messages).where(inArray(schema.messages.userId, senders.map((s) => s.user.id)));
    for (const m of all.filter((x) => !x.trackingId.startsWith("past"))) {
      const id = `${m.id.slice(0, 4)} (${m.kind}, ${m.status})`;
      const copies = delivered.get(m.trackingId)?.length ?? 0;
      if (m.status === "sending") fail("nothing hangs halfway", id);
      if (["sent", "bounced"].includes(m.status) !== (copies === 1) && !m.holdReasons.some((h) => h.code === "unconfirmed_send")) fail("our records match the Sent folder", `${id}, ${copies} copies in the mailbox`);
      if (m.status === "held" && !m.holdReasons.length) fail("a held email says why", id);
      if (m.status === "scheduled" && m.scheduledAt!.getTime() < Date.now() - DAY) fail("nothing is forgotten in the queue", `${id}, due ${m.scheduledAt!.toISOString()}`);
      if (m.status === "cancelled" && said.get(m.id)?.state !== "cancelled" && !m.error) fail("an email that was stopped says why", id);
    }
    if (process.env.NEVER_LOG) appendFileSync(process.env.NEVER_LOG, `${seed}: ${seen.size} emails left, ${all.filter((m) => m.kind === "followup" && m.status === "sent").length} follow-ups\n`);
    expect(seen.size, "enough happened to mean something").toBeGreaterThan(10);
    for (const s of senders) expect((await account(s.accountId)).status).toBe("active");
  }, 60_000);
});
