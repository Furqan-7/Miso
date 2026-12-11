/**
 * Instant job alerts: as soon as a new match scores at or above the user's threshold (default 85),
 * tell them by push, email, Telegram and/or WhatsApp, whichever they turned on. One message per
 * batch, so a discovery run that finds five great jobs sends one alert, not five.
 */
import { and, desc, eq, gt, gte, inArray, isNull, lt } from "drizzle-orm";
import { db, schema } from "db";
import { config } from "../config";
import { randomToken } from "../lib/crypto";
import { httpFetch } from "../lib/http";
import { logger } from "../lib/logger";
import { notify, sendTelegram, telegramEnabled } from "./notify";

const MAX_AGE_MS = 3 * 86400000;

export async function sendJobAlerts(): Promise<{ users: number; jobs: number }> {
  const rows = await db
    .select({ userId: schema.jobMatches.userId, jobId: schema.jobMatches.jobId, score: schema.jobMatches.score, reasons: schema.jobMatches.reasons, title: schema.jobs.title, company: schema.jobs.companyName, location: schema.jobs.location })
    .from(schema.jobMatches)
    .innerJoin(schema.users, eq(schema.users.id, schema.jobMatches.userId))
    .innerJoin(schema.jobs, eq(schema.jobs.id, schema.jobMatches.jobId))
    .where(
      and(
        isNull(schema.jobMatches.alertedAt),
        eq(schema.jobMatches.status, "new"),
        gt(schema.users.alertThreshold, 0),
        gte(schema.jobMatches.score, schema.users.alertThreshold),
        lt(schema.jobs.scamScore, 50),
        gte(schema.jobs.createdAt, new Date(Date.now() - MAX_AGE_MS)),
      ),
    )
    .orderBy(desc(schema.jobMatches.score))
    .limit(2000);
  const byUser = new Map<string, typeof rows>();
  for (const r of rows) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r]);
  for (const [userId, jobs] of byUser) {
    // Mark first so a slow or failing channel can never cause a repeat alert.
    await db
      .update(schema.jobMatches)
      .set({ alertedAt: new Date() })
      .where(and(eq(schema.jobMatches.userId, userId), inArray(schema.jobMatches.jobId, jobs.map((j) => j.jobId))));
    const top = jobs[0];
    if (jobs.length === 1) {
      await notify(userId, {
        type: "job_alert",
        title: `${top.score}/100 match: ${top.title} at ${top.company}`,
        body: [top.location, ...top.reasons.slice(0, 2)].filter(Boolean).join(" · "),
        link: `/jobs/${top.jobId}`,
      });
    } else {
      const lines = jobs.slice(0, 5).map((j) => `• ${j.score} — ${j.title} at ${j.company}`);
      await notify(userId, {
        type: "job_alert",
        title: `${jobs.length} new jobs match you ${jobs[jobs.length - 1].score}+ out of 100`,
        body: `${lines.join("\n")}${jobs.length > 5 ? `\n…and ${jobs.length - 5} more` : ""}`,
        link: "/jobs",
      });
    }
  }
  return { users: byUser.size, jobs: rows.length };
}

// ---------------------------------------------------------------- Telegram linking

/** A t.me deep link; opening it and pressing Start connects this account to the chat. */
export async function telegramLinkFor(userId: string): Promise<string> {
  if (!config.TELEGRAM_BOT_TOKEN || !config.TELEGRAM_BOT_USERNAME) throw new Error("Telegram alerts aren't configured (set TELEGRAM_BOT_TOKEN and TELEGRAM_BOT_USERNAME)");
  const code = randomToken(16);
  await db.update(schema.users).set({ telegramLinkCode: code }).where(eq(schema.users.id, userId));
  return `https://t.me/${config.TELEGRAM_BOT_USERNAME}?start=${code}`;
}

export async function unlinkTelegram(userId: string) {
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
  if (!u) return;
  await db.update(schema.users).set({ telegramChatId: null, telegramLinkCode: null, notificationPrefs: { ...u.notificationPrefs, telegram: false } }).where(eq(schema.users.id, userId));
}

interface TelegramUpdate {
  message?: { text?: string; chat?: { id: number | string; type?: string } };
}

/** Handles the bot's messages: "/start <code>" links, "/stop" unlinks. */
export async function handleTelegramUpdate(update: TelegramUpdate): Promise<void> {
  const text = update.message?.text?.trim() ?? "";
  const chatId = update.message?.chat?.id;
  if (chatId == null) return;
  const chat = String(chatId);
  if (update.message?.chat?.type && update.message.chat.type !== "private") return; // alerts are personal
  const start = text.match(/^\/start(?:@\w+)?\s+([\w-]{8,64})$/);
  if (start) {
    const [u] = await db.select().from(schema.users).where(eq(schema.users.telegramLinkCode, start[1]));
    if (!u) {
      await sendTelegram(chat, "That link has expired. Open Settings → Notifications in JobPilot and connect Telegram again.");
      return;
    }
    // One chat per account, one account per chat.
    await db.update(schema.users).set({ telegramChatId: null }).where(eq(schema.users.telegramChatId, chat));
    await db.update(schema.users).set({ telegramChatId: chat, telegramLinkCode: null, notificationPrefs: { ...u.notificationPrefs, telegram: true } }).where(eq(schema.users.id, u.id));
    await sendTelegram(chat, `Connected, ${u.name.split(" ")[0]}. You'll get job alerts here when a new job matches you ${u.alertThreshold}+ out of 100, plus replies from recruiters. Send /stop to turn this off.`);
    return;
  }
  if (/^\/stop\b/.test(text)) {
    const [u] = await db.select().from(schema.users).where(eq(schema.users.telegramChatId, chat));
    if (u) await unlinkTelegram(u.id);
    await sendTelegram(chat, "Telegram alerts are off. You can turn them back on in JobPilot settings.");
    return;
  }
  await sendTelegram(chat, "This bot sends your JobPilot job alerts. Connect it from Settings → Notifications in the app.");
}

/** Point the bot's webhook at this API (idempotent; run on API start). */
export async function registerTelegramWebhook() {
  if (!telegramEnabled() || !config.TELEGRAM_WEBHOOK_SECRET || !config.API_URL.startsWith("https://")) return;
  try {
    const res = await httpFetch(`https://api.telegram.org/bot${config.TELEGRAM_BOT_TOKEN}/setWebhook`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: `${config.API_URL}/api/webhooks/telegram`, secret_token: config.TELEGRAM_WEBHOOK_SECRET, allowed_updates: ["message"] }),
    });
    if (!res.ok) logger.warn("telegram setWebhook failed", { status: res.status });
  } catch (e) {
    logger.warn("telegram setWebhook failed", { error: String(e) });
  }
}
