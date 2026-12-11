import nodemailer, { type Transporter } from "nodemailer";
import { config } from "../config";
import { logger } from "./logger";

/**
 * System email: password resets, email verification, job alerts, digests. This is JobPilot writing
 * to its own user, so it goes through the app's SMTP provider (Resend, Postmark, SES, Mailgun…),
 * never through the user's connected Gmail/Outlook.
 *
 * Without SMTP_URL (local dev, tests) emails are kept in `systemOutbox` and logged, so links can be
 * opened from the API log.
 */
export interface SystemEmail {
  to: string;
  subject: string;
  text: string;
}

export const systemOutbox: (SystemEmail & { sentAt: Date })[] = [];

let transport: Transporter | null = null;
function getTransport(): Transporter | null {
  if (!config.SMTP_URL) return null;
  transport ??= nodemailer.createTransport(config.SMTP_URL);
  return transport;
}

export const systemMailConfigured = () => Boolean(config.SMTP_URL) && !config.OFFLINE;

export async function sendSystemEmail(email: SystemEmail): Promise<boolean> {
  const t = config.OFFLINE ? null : getTransport();
  if (!t) {
    systemOutbox.push({ ...email, sentAt: new Date() });
    if (systemOutbox.length > 200) systemOutbox.shift();
    if (config.NODE_ENV === "production") logger.error("SMTP_URL is not set: system email not delivered", { to: email.to, subject: email.subject });
    else logger.info("system email (not delivered: SMTP_URL is not set)", { to: email.to, subject: email.subject, text: email.text });
    return false;
  }
  try {
    await t.sendMail({ from: config.SYSTEM_EMAIL_FROM, to: email.to, subject: email.subject, text: email.text });
    return true;
  } catch (e) {
    logger.warn("system email failed", { to: email.to, subject: email.subject, error: String(e) });
    return false;
  }
}

/** Shared plain-text footer. */
export const signature = () => `\n\n— JobPilot\n${config.APP_URL}`;
