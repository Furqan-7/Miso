import { schema } from "db";

export type EmailAccount = typeof schema.emailAccounts.$inferSelect;

export interface SendResult {
  providerMessageId: string;
  threadId?: string;
  /** The Message-ID the provider really used (Gmail may replace ours). */
  rfcMessageId?: string;
  sentAt?: Date;
}

export interface InboundMeta {
  providerMessageId: string;
  threadId?: string;
  from: string;
  subject: string;
  inReplyTo?: string;
  references?: string[];
  rfcMessageId?: string;
  receivedAt: Date;
  labels?: string[];
  isBounce: boolean;
  /** Written by a machine: out of office, "we got your message". */
  autoReply?: boolean;
  /** "Your message was read": says nothing about a reply. */
  isReceipt?: boolean;
}
export interface InboundMessage extends InboundMeta {
  body: string;
  /** Addresses the mail server says it couldn't reach. */
  failedRecipients?: string[];
}

/**
 * auth = the user has to do something (reconnect, unblock the account) · rate_limited = the provider wants
 * us to slow down · rejected = this email was refused, the mailbox is fine · temporary = certainly not sent,
 * try later · unknown = it may have been sent, so look before trying again
 */
export type ProviderErrorKind = "auth" | "rate_limited" | "rejected" | "temporary" | "unknown";

export class ProviderError extends Error {
  constructor(
    message: string,
    public kind: ProviderErrorKind,
    public retryAfterSeconds?: number,
    public status?: number,
  ) {
    super(message);
  }
}

export interface SendOptions {
  threadId?: string | null;
  /** The provider's id of the email we follow up on or answer. */
  replyToProviderMessageId?: string | null;
  /** Called once the provider holds the draft and before it leaves, so a crash in between can be sorted out. */
  onDraft?: (d: { providerDraftId: string; threadId?: string; rfcMessageId?: string }) => Promise<void>;
}

export interface SentQuery {
  trackingId: string;
  to: string;
  rfcMessageId: string | null;
  providerDraftId: string | null;
}

export interface MailChanges {
  items: InboundMeta[];
  /** The place in the mailbox (not for Outlook, which goes by time). Save it once every item has been handled. */
  cursor: string | null;
  /** There was more than we read in one go: carry on from here next time. */
  until?: Date;
}

/** No answer is longer than this. What comes after is quoted, or not meant to be read. */
export const MAX_BODY = 100_000;

export type Header = { name: string; value: string };
export const header = (headers: Header[], name: string) => headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";
export const addressOf = (raw: string) => (raw.match(/<([^<>]+)>\s*$/)?.[1] ?? raw).trim().toLowerCase();

const BOUNCE_FROM = /mailer-daemon|postmaster@|mail delivery (?:subsystem|system)|microsoftexchange[0-9a-f]+@/i;
const BOUNCE_SUBJECT = /^\W*(?:delivery status notification|undeliverable|undelivered mail|mail delivery failed|delivery has failed|returned mail|failure notice|delivery incomplete)/i;

/** What a message's envelope says about who, or what, wrote it. A human "Re: Undeliverable…" is a reply. */
export function mailKind(m: { from: string; subject: string; headers?: Header[] }): Pick<InboundMeta, "isBounce" | "autoReply" | "isReceipt"> {
  const h = m.headers ?? [];
  const type = header(h, "Content-Type");
  const auto = header(h, "Auto-Submitted");
  const isReceipt = /disposition-notification/i.test(type);
  const isBounce = !isReceipt && (BOUNCE_FROM.test(m.from) || /report-type="?delivery-status/i.test(type) || Boolean(header(h, "X-Failed-Recipients")) || BOUNCE_SUBJECT.test(m.subject));
  const autoReply = !isBounce && ((auto !== "" && !/^no\b/i.test(auto.trim())) || /^(yes|1|true)/i.test(header(h, "X-Autoreply").trim()) || /auto_reply/i.test(header(h, "Precedence")));
  return { isBounce, autoReply, isReceipt };
}
