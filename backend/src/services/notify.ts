import { planAllows } from "shared";
import { eq } from "drizzle-orm";
import * as webpush from "web-push";
import { config } from "../config";
import { db, schema } from "db";
import { httpFetch } from "../lib/http";
import { logger } from "../lib/logger";
import { sendSystemEmail, signature } from "../lib/mailer";

let vapidReady = false;
function ensureVapid() {
  if (vapidReady || !config.VAPID_PUBLIC_KEY || !config.VAPID_PRIVATE_KEY) return vapidReady;
  webpush.setVapidDetails(config.VAPID_SUBJECT, config.VAPID_PUBLIC_KEY, config.VAPID_PRIVATE_KEY);
  vapidReady = true;
  return true;
}

export async function sendWhatsApp(to: string, body: string): Promise<boolean> {
  if (!config.TWILIO_ACCOUNT_SID || !config.TWILIO_AUTH_TOKEN || !config.TWILIO_WHATSAPP_FROM) return false;
  const auth = Buffer.from(`${config.TWILIO_ACCOUNT_SID}:${config.TWILIO_AUTH_TOKEN}`).toString("base64");
  const res = await httpFetch(`https://api.twilio.com/2010-04-01/Accounts/${config.TWILIO_ACCOUNT_SID}/Messages.json`, {
    method: "POST",
    headers: { authorization: `Basic ${auth}`, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ From: config.TWILIO_WHATSAPP_FROM, To: to.startsWith("whatsapp:") ? to : `whatsapp:${to}`, Body: body }),
  });
  return res.ok;
}

export const telegramEnabled = () => Boolean(config.TELEGRAM_BOT_TOKEN) && !config.OFFLINE;

export async function sendTelegram(chatId: string, text: string): Promise<boolean> {
  if (!telegramEnabled()) return false;
  const res = await httpFetch(`https://api.telegram.org/bot${config.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
  });
  return res.ok;
}

/** Notifications worth leaving the app for. Everything else is in-app (and push) only. */
const OFF_APP_TYPES = new Set(["reply", "interview", "job_alert", "billing"]);

/** In-app notification, plus push, email, Telegram and WhatsApp when the user turned them on. */
export async function notify(userId: string, n: { type: string; title: string; body?: string; link?: string }) {
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
  if (!user) return;
  const prefs = user.notificationPrefs;
  const url = `${config.APP_URL}${n.link ?? ""}`;
  const channels: string[] = ["in_app"];
  if (prefs.push && user.pushSubscriptions.length && ensureVapid()) {
    const payload = JSON.stringify({ title: n.title, body: n.body ?? "", url: n.link ?? "/" });
    const alive: unknown[] = [];
    for (const sub of user.pushSubscriptions) {
      try {
        await webpush.sendNotification(sub as webpush.PushSubscription, payload);
        alive.push(sub);
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status !== 404 && status !== 410) alive.push(sub); // drop expired subscriptions
      }
    }
    if (alive.length !== user.pushSubscriptions.length) await db.update(schema.users).set({ pushSubscriptions: alive }).where(eq(schema.users.id, userId));
    channels.push("push");
  }
  if (OFF_APP_TYPES.has(n.type)) {
    // Email only to confirmed addresses, so a typo'd signup can't spam a stranger.
    if (prefs.email && user.emailVerifiedAt) {
      if (await sendSystemEmail({ to: user.email, subject: n.title, text: `${n.body ?? ""}\n\nOpen: ${url}\n\nChange which emails you get in Settings → Notifications.${signature()}` })) channels.push("email");
    }
    if (prefs.telegram && user.telegramChatId) {
      try {
        if (await sendTelegram(user.telegramChatId, `${n.title}\n${n.body ?? ""}\n${url}`)) channels.push("telegram");
      } catch (e) {
        logger.warn("telegram send failed", { error: String(e) });
      }
    }
    if (prefs.whatsapp && user.phone && planAllows(user.plan, "whatsappNotifications")) {
      try {
        if (await sendWhatsApp(user.phone, `${n.title}\n${n.body ?? ""}\n${url}`)) channels.push("whatsapp");
      } catch (e) {
        logger.warn("whatsapp send failed", { error: String(e) });
      }
    }
  }
  await db.insert(schema.notifications).values({ userId, type: n.type, title: n.title, body: n.body ?? "", link: n.link, channels });
}
