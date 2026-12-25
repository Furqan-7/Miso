import { planAllows } from "shared";
import { and, eq, gte } from "drizzle-orm";
import * as webpush from "web-push";
import { config } from "../config";
import { db, schema } from "db";
import { httpFetch } from "../lib/http";
import { logger } from "../lib/logger";
import { sendSystemMail } from "./systemMail";

let vapidReady = false;
function ensureVapid() {
  if (vapidReady || !config.VAPID_PUBLIC_KEY || !config.VAPID_PRIVATE_KEY) return vapidReady;
  webpush.setVapidDetails(config.VAPID_SUBJECT, config.VAPID_PUBLIC_KEY, config.VAPID_PRIVATE_KEY);
  vapidReady = true;
  return true;
}

/** The browsers' own push services. We call this address later, so it can't be just any URL. */
const PUSH_HOSTS = /^(?:fcm\.googleapis\.com|(?:[\w-]+\.)*push\.services\.mozilla\.com|(?:[\w-]+\.)*notify\.windows\.com|(?:[\w-]+\.)*push\.apple\.com)$/;
export const isPushService = (endpoint: string) => URL.canParse(endpoint) && endpoint.startsWith("https://") && PUSH_HOSTS.test(new URL(endpoint).hostname);

/** What's worth leaving the app for. */
const BY_WHATSAPP = ["reply", "interview"];
const BY_EMAIL = [...BY_WHATSAPP, "attention", "mailbox", "weekly_report", "org"];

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

/** In-app notification, plus web push, email and WhatsApp when the user enabled them. */
export async function notify(userId: string, n: { type: string; title: string; body?: string; link?: string }) {
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
  if (!user) return;
  const channels: string[] = ["in_app"];
  if (user.notificationPrefs.push && user.pushSubscriptions.length && ensureVapid()) {
    const payload = JSON.stringify({ title: n.title, body: n.body ?? "", url: n.link ?? "/" });
    const alive: unknown[] = [];
    for (const sub of user.pushSubscriptions) {
      if (!isPushService(String((sub as { endpoint?: unknown }).endpoint))) continue;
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
  // Only to an address they confirmed: these lines quote other people's answers
  if (BY_EMAIL.includes(n.type) && user.notificationPrefs.email && user.emailVerifiedAt) {
    if (await sendSystemMail({ to: user.email, subject: n.title, text: n.body || n.title, button: { label: "Open Miso", url: `${config.APP_URL}${n.link ?? "/dashboard"}` } })) channels.push("email");
  }
  if (BY_WHATSAPP.includes(n.type) && user.notificationPrefs.whatsapp && user.phone && planAllows(user.plan, "whatsappNotifications")) {
    try {
      if (await sendWhatsApp(user.phone, `${n.title}\n${n.body ?? ""}\n${config.APP_URL}${n.link ?? ""}`)) channels.push("whatsapp");
    } catch (e) {
      logger.warn("whatsapp send failed", { error: String(e) });
    }
  }
  await db.insert(schema.notifications).values({ userId, type: n.type, title: n.title, body: n.body ?? "", link: n.link, channels });
}

/**
 * For things that can come up every minute: one notification until it's read, or until `hours` have passed.
 * With `again` off, reading it doesn't make room for the next one within those hours.
 */
export async function notifyOnce(userId: string, n: { type: string; title: string; body?: string; link?: string }, hours = 12, again = true) {
  const since = new Date(Date.now() - hours * 3_600_000);
  const [open] = await db
    .select({ id: schema.notifications.id, read: schema.notifications.read })
    .from(schema.notifications)
    .where(and(eq(schema.notifications.userId, userId), eq(schema.notifications.type, n.type), again ? eq(schema.notifications.read, false) : undefined, gte(schema.notifications.createdAt, since)))
    .limit(1);
  if (open?.read) return;
  if (open) {
    await db.update(schema.notifications).set({ title: n.title, body: n.body ?? "", link: n.link }).where(eq(schema.notifications.id, open.id));
    return;
  }
  await notify(userId, n);
}
