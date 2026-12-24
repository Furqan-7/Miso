import { config } from "../config";
import { httpFetch } from "../lib/http";
import { logger } from "../lib/logger";
import { escapeHtml } from "./mail/mime";

export interface SystemMail {
  to: string;
  subject: string;
  text: string;
  /** The one thing to click. */
  button?: { label: string; url: string };
}

/** What would have been sent, for development and tests. */
export const systemOutbox: SystemMail[] = [];

const html = (m: SystemMail) =>
  `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:34rem">${m.text
    .split("\n\n")
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("")}${m.button ? `<p><a href="${escapeHtml(m.button.url)}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#111;color:#fff;text-decoration:none">${escapeHtml(m.button.label)}</a></p><p style="color:#666;font-size:13px">Or open this address: ${escapeHtml(m.button.url)}</p>` : ""}</div>`;

/** Mail from Miso itself (never from a user's mailbox): sign-in links, confirmations, notices. */
export async function sendSystemMail(m: SystemMail): Promise<boolean> {
  if (!config.RESEND_API_KEY) {
    if (config.NODE_ENV === "production") {
      logger.error("RESEND_API_KEY is not set, so account emails are not going out", { subject: m.subject });
      return false;
    }
    systemOutbox.push(m);
    if (systemOutbox.length > 100) systemOutbox.shift();
    if (config.NODE_ENV === "development") logger.info(`email to ${m.to}: ${m.subject}`, m.button ? { open: m.button.url } : {});
    return true;
  }
  try {
    const res = await httpFetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${config.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: config.MAIL_FROM, to: [m.to], subject: m.subject, text: `${m.text}${m.button ? `\n\n${m.button.label}: ${m.button.url}` : ""}`, html: html(m) }),
    });
    if (!res.ok) logger.error("account email was refused", { status: res.status, subject: m.subject });
    return res.ok;
  } catch (e) {
    logger.error("account email failed", { subject: m.subject, error: String(e) });
    return false;
  }
}
