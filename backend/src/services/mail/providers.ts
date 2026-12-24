import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { config } from "../../config";
import { db, schema } from "db";
import { mapLimit } from "../../lib/async";
import { decrypt, derive, encrypt } from "../../lib/crypto";
import { BlockedUrlError, httpFetch, OfflineError, stripHtml, type FetchInit } from "../../lib/http";
import { logger } from "../../lib/logger";
import { base64url, buildMime, type OutgoingEmail } from "./mime";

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

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const GMAIL_UPLOAD = "https://gmail.googleapis.com/upload/gmail/v1/users/me";
const GRAPH = "https://graph.microsoft.com/v1.0";
const msToken = () => `https://login.microsoftonline.com/${config.MICROSOFT_TENANT}/oauth2/v2.0/token`;

// ---------------------------------------------------------------- OAuth
export const GOOGLE_SCOPES = ["https://www.googleapis.com/auth/gmail.send", "https://www.googleapis.com/auth/gmail.readonly", "openid", "email"];
/** Mail.ReadWrite is what Microsoft asks for to create the draft we then send (and to reply inside a thread). */
export const MS_SCOPES = ["offline_access", "Mail.Send", "Mail.ReadWrite", "User.Read"];

export function googleAuthUrl(state: string) {
  const p = new URLSearchParams({
    client_id: config.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: `${config.API_URL}/api/oauth/google/callback`,
    response_type: "code",
    access_type: "offline",
    prompt: "consent",
    scope: GOOGLE_SCOPES.join(" "),
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

export function microsoftAuthUrl(state: string) {
  const p = new URLSearchParams({
    client_id: config.MICROSOFT_CLIENT_ID ?? "",
    redirect_uri: `${config.API_URL}/api/oauth/microsoft/callback`,
    response_type: "code",
    response_mode: "query",
    scope: MS_SCOPES.join(" "),
    state,
  });
  return `https://login.microsoftonline.com/${config.MICROSOFT_TENANT}/oauth2/v2.0/authorize?${p}`;
}

interface TokenResp { access_token: string; refresh_token?: string; expires_in: number; id_token?: string; scope?: string }

export async function postForm(url: string, body: Record<string, string>): Promise<TokenResp> {
  let res: Response;
  try {
    res = await httpFetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body) });
  } catch (e) {
    throw new ProviderError(`Couldn't reach the sign-in server: ${e instanceof Error ? e.message : e}`, "temporary");
  }
  const json = (await res.json().catch(() => ({}))) as TokenResp & { error?: string; error_description?: string };
  if (res.ok) return json;
  // invalid_grant = access was revoked or expired; the rest is our setup (4xx) or their outage (5xx)
  const gone = json.error === "invalid_grant" || json.error === "interaction_required" || json.error === "consent_required";
  throw new ProviderError(gone ? "This mailbox needs to be reconnected." : `Sign-in error: ${json.error_description ?? json.error ?? res.status}`, gone ? "auth" : "temporary", undefined, res.status);
}

export async function exchangeGoogleCode(code: string) {
  const t = await postForm("https://oauth2.googleapis.com/token", {
    code,
    client_id: config.GOOGLE_CLIENT_ID ?? "",
    client_secret: config.GOOGLE_CLIENT_SECRET ?? "",
    redirect_uri: `${config.API_URL}/api/oauth/google/callback`,
    grant_type: "authorization_code",
  });
  // Google lets people untick permissions on its screen
  if (t.scope && (!t.scope.includes("gmail.send") || !t.scope.includes("gmail.readonly"))) throw new ProviderError("Miso needs both Gmail permissions: to send your emails and to see the replies. Connect again and leave both ticked.", "auth");
  const res = await httpFetch(`${GMAIL}/profile`, { headers: { authorization: `Bearer ${t.access_token}` } });
  const profile = (await res.json()) as { emailAddress?: string; historyId?: string };
  if (!res.ok || !profile.emailAddress) throw new ProviderError("Couldn't read your Gmail address.", "auth");
  return { tokens: t, email: profile.emailAddress.toLowerCase(), historyId: profile.historyId ?? null };
}

export async function exchangeMicrosoftCode(code: string) {
  const t = await postForm(msToken(), {
    code,
    client_id: config.MICROSOFT_CLIENT_ID ?? "",
    client_secret: config.MICROSOFT_CLIENT_SECRET ?? "",
    redirect_uri: `${config.API_URL}/api/oauth/microsoft/callback`,
    grant_type: "authorization_code",
    scope: MS_SCOPES.join(" "),
  });
  if (t.scope && !/mail\.readwrite/i.test(t.scope)) throw new ProviderError("Miso needs permission to write drafts and send them from your Outlook. Connect again and accept both.", "auth");
  const res = await httpFetch(`${GRAPH}/me`, { headers: { authorization: `Bearer ${t.access_token}` } });
  const me = (await res.json()) as { mail?: string; userPrincipalName?: string };
  const email = me.mail ?? me.userPrincipalName;
  if (!res.ok || !email) throw new ProviderError("Couldn't read your Outlook address.", "auth");
  return { tokens: t, email: email.toLowerCase(), historyId: null };
}

/** Returns a valid access token, refreshing (and saving) it when needed. */
export async function accessToken(account: EmailAccount, force = false): Promise<string> {
  if (account.provider === "dev") return "dev";
  if (!force && account.accessToken && account.tokenExpiresAt && account.tokenExpiresAt.getTime() > Date.now() + 60_000) return decrypt(account.accessToken);
  if (!account.refreshToken) throw new ProviderError("This mailbox needs to be reconnected.", "auth");
  const refresh = decrypt(account.refreshToken);
  const t =
    account.provider === "gmail"
      ? await postForm("https://oauth2.googleapis.com/token", { client_id: config.GOOGLE_CLIENT_ID ?? "", client_secret: config.GOOGLE_CLIENT_SECRET ?? "", refresh_token: refresh, grant_type: "refresh_token" })
      : await postForm(msToken(), { client_id: config.MICROSOFT_CLIENT_ID ?? "", client_secret: config.MICROSOFT_CLIENT_SECRET ?? "", refresh_token: refresh, grant_type: "refresh_token", scope: MS_SCOPES.join(" ") });
  const fresh = { accessToken: encrypt(t.access_token), refreshToken: t.refresh_token ? encrypt(t.refresh_token) : account.refreshToken, tokenExpiresAt: new Date(Date.now() + t.expires_in * 1000) };
  Object.assign(account, fresh);
  await db.update(schema.emailAccounts).set(fresh).where(eq(schema.emailAccounts.id, account.id));
  return t.access_token;
}

/** Tell the provider we're done with this mailbox. Best effort: the user is disconnecting either way. */
export async function revokeAccess(account: EmailAccount): Promise<void> {
  if (account.provider === "dev") return;
  try {
    if (account.provider === "gmail") {
      const token = account.refreshToken ?? account.accessToken;
      if (token) await httpFetch("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: decrypt(token) }) });
    } else if (account.subscriptionId) {
      await api(account, `${GRAPH}/subscriptions/${account.subscriptionId}`, { method: "DELETE" });
    }
  } catch (e) {
    logger.warn("could not revoke mailbox access", { provider: account.provider, error: String(e) });
  }
}

// ---------------------------------------------------------------- Requests
/** Errors that happen before anything reaches the provider. */
const NOT_SENT = /^(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|UND_ERR_CONNECT_TIMEOUT|CERT_|ERR_TLS)/;
function networkError(e: unknown, sends: boolean): ProviderError {
  if (e instanceof ProviderError) return e;
  const code = String((e as { code?: string }).code ?? (e as { cause?: { code?: string } }).cause?.code ?? "");
  const before = e instanceof OfflineError || e instanceof BlockedUrlError || NOT_SENT.test(code);
  return new ProviderError(`Couldn't reach the mail provider: ${e instanceof Error ? e.message : e}`, sends && !before ? "unknown" : "temporary");
}

function retryAfter(res: Response, message: string): number | undefined {
  const h = res.headers.get("retry-after");
  if (h && /^\d+$/.test(h.trim())) return Number(h);
  const at = Date.parse(h ?? message.match(/retry after (\d{4}-\d\d-\d\dT[\d:.]+Z)/i)?.[1] ?? "");
  return Number.isNaN(at) ? undefined : Math.max(1, Math.round((at - Date.now()) / 1000));
}

interface ApiError { error?: { message?: string; code?: number | string; errors?: { reason?: string }[] } }

function gmailError(res: Response, json: ApiError, sends: boolean): ProviderError {
  const message = json.error?.message ?? `Gmail error ${res.status}`;
  const reason = json.error?.errors?.[0]?.reason ?? "";
  if (res.status === 429 || (res.status === 403 && /rateLimitExceeded|userRateLimitExceeded|dailyLimitExceeded|quotaExceeded/i.test(reason))) return new ProviderError(message, "rate_limited", retryAfter(res, message), res.status);
  if (res.status === 401 || res.status === 403 || /mail service not enabled/i.test(message)) return new ProviderError(message, "auth", undefined, res.status);
  if (res.status >= 500 || res.status === 408) return new ProviderError(message, sends ? "unknown" : "temporary", retryAfter(res, message), res.status);
  return new ProviderError(message, "rejected", undefined, res.status);
}

function outlookError(res: Response, json: ApiError, sends: boolean): ProviderError {
  const code = String(json.error?.code ?? "");
  const message = json.error?.message ?? `Outlook error ${res.status}`;
  if (/ErrorExceededMessageLimit|ErrorMessageLimitExceeded/i.test(code)) return new ProviderError(message, "rate_limited", 86_400, res.status);
  if (res.status === 429 || /Throttled/i.test(code)) return new ProviderError(message, "rate_limited", retryAfter(res, message), res.status);
  if (/ErrorMessageSubmissionBlocked|ErrorSendAsDenied|ErrorQuotaExceeded|MailboxNotEnabledForRESTAPI/i.test(code)) return new ProviderError(message, "auth", undefined, res.status);
  if (res.status === 401 || res.status === 403) return new ProviderError(/ErrorAccessDenied/i.test(code) ? "Miso no longer has the permissions it needs. Reconnect this mailbox." : message, "auth", undefined, res.status);
  if (res.status >= 500 || res.status === 408) return new ProviderError(message, sends ? "unknown" : "temporary", retryAfter(res, message), res.status);
  return new ProviderError(message, "rejected", undefined, res.status);
}

type ApiInit = Omit<FetchInit, "headers"> & { headers?: Record<string, string>; json?: unknown; /** This request makes the email leave. */ sends?: boolean };

/** One request to Gmail or Graph: adds the token, refreshes it once on 401, and turns failures into ProviderErrors. */
async function api<T = unknown>(account: EmailAccount, url: string, init: ApiInit = {}): Promise<T> {
  const { json, sends = false, headers, ...rest } = init;
  const outlook = account.provider === "outlook";
  for (let attempt = 0; ; attempt++) {
    const token = await accessToken(account, attempt > 0);
    let res: Response;
    let text: string;
    try {
      res = await httpFetch(url, {
        ...rest,
        headers: {
          ...headers,
          authorization: `Bearer ${token}`,
          ...(json !== undefined ? { "content-type": "application/json" } : {}),
          // Outlook ids change when a message moves from Drafts to Sent unless we ask for permanent ones, every time
          ...(outlook ? { prefer: [headers?.prefer, 'IdType="ImmutableId"'].filter(Boolean).join(", ") } : {}),
        },
        ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
      });
      text = await res.text();
    } catch (e) {
      throw networkError(e, sends);
    }
    if (res.status === 401 && attempt === 0) continue;
    let data: unknown = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      // Accepted, but the answer didn't arrive whole: the email may be out
      if (res.ok) throw new ProviderError("The mail provider sent an unreadable answer", sends ? "unknown" : "temporary");
    }
    if (res.ok) return data as T;
    throw outlook ? outlookError(res, data as ApiError, sends) : gmailError(res, data as ApiError, sends);
  }
}

// ---------------------------------------------------------------- Dev provider (local + tests)
export const devOutbox: (OutgoingEmail & { accountId: string; providerMessageId: string; threadId: string })[] = [];

// ---------------------------------------------------------------- Send
export interface SendOptions {
  threadId?: string | null;
  /** The provider's id of the email we follow up on or answer. */
  replyToProviderMessageId?: string | null;
  /** Called once the provider holds the draft and before it leaves, so a crash in between can be sorted out. */
  onDraft?: (d: { providerDraftId: string; threadId?: string; rfcMessageId?: string }) => Promise<void>;
}

export async function sendEmail(account: EmailAccount, email: OutgoingEmail, opts: SendOptions = {}): Promise<SendResult> {
  if (account.provider === "dev") {
    const providerMessageId = `dev-${Date.now().toString(36)}-${randomBytes(4).toString("hex")}`;
    const threadId = opts.threadId ?? `thread-${providerMessageId}`;
    devOutbox.push({ ...email, accountId: account.id, providerMessageId, threadId });
    logger.info("dev mailbox: email captured (not delivered)", { to: email.to, subject: email.subject });
    return { providerMessageId, threadId, rfcMessageId: email.messageId };
  }
  return account.provider === "gmail" ? gmailSend(account, email, opts.threadId) : outlookSend(account, email, opts);
}

async function gmailSend(account: EmailAccount, email: OutgoingEmail, threadId?: string | null): Promise<SendResult> {
  const mime = buildMime(email);
  const post = (thread: string | null) => {
    const meta = thread ? { threadId: thread } : {};
    const common = { method: "POST", sends: true, timeoutMs: 60_000 } as const;
    if (mime.length < 3 * 1024 * 1024) return api<{ id?: string; threadId?: string }>(account, `${GMAIL}/messages/send`, { ...common, json: { raw: base64url(mime), ...meta } });
    // Big attachment: Gmail's upload address takes the message as it is
    const b = `up_${randomBytes(8).toString("hex")}`;
    return api<{ id?: string; threadId?: string }>(account, `${GMAIL_UPLOAD}/messages/send?uploadType=multipart`, {
      ...common,
      headers: { "content-type": `multipart/related; boundary=${b}` },
      body: `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: message/rfc822\r\n\r\n${mime}\r\n--${b}--`,
    });
  };
  let sent: { id?: string; threadId?: string };
  try {
    sent = await post(threadId ?? null);
  } catch (e) {
    // The user deleted the conversation: a fresh one is fine
    if (threadId && e instanceof ProviderError && e.status === 404) sent = await post(null);
    else throw e;
  }
  if (!sent.id) throw new ProviderError("Gmail accepted the email but didn't say which one it is", "unknown");
  // Gmail can replace the Message-ID; follow-ups must point at the real one
  const meta = await gmailMeta(account, sent.id).catch(() => null);
  return { providerMessageId: sent.id, threadId: sent.threadId, rfcMessageId: meta?.rfcMessageId ?? email.messageId };
}

interface GraphMessage {
  id: string;
  conversationId?: string;
  parentFolderId?: string;
  internetMessageId?: string;
  isDraft?: boolean;
  from?: { emailAddress?: { address?: string; name?: string } };
  subject?: string;
  body?: { contentType?: string; content?: string };
  receivedDateTime?: string;
  sentDateTime?: string;
  internetMessageHeaders?: { name: string; value: string }[];
}

const SMALL_ATTACHMENT = 2.5 * 1024 * 1024;

async function outlookAttach(account: EmailAccount, messageId: string, a: NonNullable<OutgoingEmail["attachments"]>[number]) {
  const base = `${GRAPH}/me/messages/${messageId}/attachments`;
  if (a.content.length <= SMALL_ATTACHMENT) {
    await api(account, base, { method: "POST", timeoutMs: 60_000, json: { "@odata.type": "#microsoft.graph.fileAttachment", name: a.filename, contentType: a.contentType, contentBytes: a.content.toString("base64") } });
    return;
  }
  const { uploadUrl } = await api<{ uploadUrl: string }>(account, `${base}/createUploadSession`, { method: "POST", json: { AttachmentItem: { attachmentType: "file", name: a.filename, contentType: a.contentType, size: a.content.length } } });
  const step = 10 * 320 * 1024; // pieces must be a multiple of 320 KB
  for (let at = 0; at < a.content.length; at += step) {
    const part = a.content.subarray(at, at + step);
    // The upload address carries its own key; our token must not go there
    const res = await httpFetch(uploadUrl, { method: "PUT", timeoutMs: 60_000, headers: { "content-type": "application/octet-stream", "content-range": `bytes ${at}-${at + part.length - 1}/${a.content.length}` }, body: new Uint8Array(part) }).catch((e) => {
      throw networkError(e, false);
    });
    if (!res.ok) throw new ProviderError(`Outlook didn't take the attachment (${res.status})`, "temporary");
  }
}

/** Outlook: make the draft (so we learn its id first), then send exactly that draft. */
async function outlookSend(account: EmailAccount, email: OutgoingEmail, opts: SendOptions): Promise<SendResult> {
  const content = {
    subject: email.subject,
    body: { contentType: "HTML", content: email.html ?? email.text },
    // A reply to our own email would go back to us, so the recipient is always set here
    toRecipients: [{ emailAddress: { address: email.to, ...(email.toName ? { name: email.toName } : {}) } }],
  };
  // Written down before anything else happens to it: a draft we can't finish must not stay in the user's Drafts folder
  const remember = async (d: GraphMessage) => {
    await opts.onDraft?.({ providerDraftId: d.id, threadId: d.conversationId, rfcMessageId: d.internetMessageId });
    return d;
  };
  let draft: GraphMessage | null = null;
  if (opts.replyToProviderMessageId) {
    try {
      const reply = await remember(await api<GraphMessage>(account, `${GRAPH}/me/messages/${opts.replyToProviderMessageId}/createReply`, { method: "POST", json: {} }));
      draft = { ...reply, ...(await api<GraphMessage>(account, `${GRAPH}/me/messages/${reply.id}`, { method: "PATCH", json: content })) };
    } catch (e) {
      if (!(e instanceof ProviderError && e.status === 404)) throw e;
      draft = null; // the original is gone: start a fresh message
    }
  }
  draft ??= await remember(
    await api<GraphMessage>(account, `${GRAPH}/me/messages`, {
      method: "POST",
      json: {
        ...content,
        // Graph takes only custom x- headers
        internetMessageHeaders: Object.entries(email.headers ?? {})
          .filter(([k]) => k.toLowerCase().startsWith("x-"))
          .slice(0, 5)
          .map(([name, value]) => ({ name, value })),
      },
    }),
  );
  // Not an x- header, but a mailbox has a place of its own for it. The email can go without, so a refusal is no reason to stop
  const unsubscribe = email.headers?.["List-Unsubscribe"];
  if (unsubscribe) {
    await api(account, `${GRAPH}/me/messages/${draft.id}`, { method: "PATCH", json: { singleValueExtendedProperties: [{ id: "String 0x1045", value: unsubscribe }] } }).catch((e) =>
      logger.warn("Outlook didn't take the unsubscribe link", { error: String(e) }),
    );
  }
  for (const a of email.attachments ?? []) await outlookAttach(account, draft.id, a);
  await api(account, `${GRAPH}/me/messages/${draft.id}/send`, { method: "POST", sends: true, timeoutMs: 60_000 });
  return { providerMessageId: draft.id, threadId: draft.conversationId, rfcMessageId: draft.internetMessageId };
}

// ---------------------------------------------------------------- Did it leave?
export interface SentQuery {
  trackingId: string;
  to: string;
  rfcMessageId: string | null;
  providerDraftId: string | null;
}

/** Looks in the Sent folder for an email we lost track of. Null = it isn't there. Throws when we can't look. */
export async function findSent(account: EmailAccount, q: SentQuery): Promise<SendResult | null> {
  if (account.provider === "dev") {
    const m = devOutbox.find((x) => x.headers?.["X-Miso-Id"] === q.trackingId);
    return m ? { providerMessageId: m.providerMessageId, threadId: m.threadId, rfcMessageId: m.messageId } : null;
  }
  if (account.provider === "gmail") {
    const list = async (query: string) => (await api<{ messages?: { id: string }[] }>(account, `${GMAIL}/messages?maxResults=20&includeSpamTrash=true&q=${encodeURIComponent(query)}`)).messages ?? [];
    const pick = async (ids: { id: string }[], ours: (m: NonNullable<Awaited<ReturnType<typeof gmailMeta>>>) => boolean) => {
      for (const { id } of ids) {
        const m = await gmailMeta(account, id);
        if (m && m.labels?.includes("SENT") && ours(m)) return { providerMessageId: m.providerMessageId, threadId: m.threadId, rfcMessageId: m.rfcMessageId, sentAt: m.receivedAt };
      }
      return null;
    };
    const byId = q.rfcMessageId ? await pick(await list(`rfc822msgid:${q.rfcMessageId.replace(/[<>]/g, "")}`), () => true) : null;
    return byId ?? pick(await list(`in:sent to:${q.to} newer_than:7d`), (m) => m.trackingId === q.trackingId);
  }
  // Outlook: without a draft id we never got as far as sending
  if (!q.providerDraftId) return null;
  const select = "$select=id,isDraft,conversationId,internetMessageId,sentDateTime";
  const found = (m: GraphMessage) => ({ providerMessageId: m.id, threadId: m.conversationId, rfcMessageId: m.internetMessageId, sentAt: m.sentDateTime ? new Date(m.sentDateTime) : undefined });
  try {
    const m = await api<GraphMessage>(account, `${GRAPH}/me/messages/${q.providerDraftId}?${select}`);
    return m.isDraft ? null : found(m);
  } catch (e) {
    if (!(e instanceof ProviderError && e.status === 404)) throw e;
  }
  if (!q.rfcMessageId) return null;
  const filter = encodeURIComponent(`internetMessageId eq '${q.rfcMessageId.replace(/'/g, "''")}'`);
  const list = await api<{ value?: GraphMessage[] }>(account, `${GRAPH}/me/messages?$filter=${filter}&${select}`);
  const hit = list.value?.find((m) => !m.isDraft);
  return hit ? found(hit) : null;
}

/** An Outlook draft that was never sent shouldn't stay behind in the user's Drafts folder. */
export async function discardDraft(account: EmailAccount, providerDraftId: string | null): Promise<void> {
  if (account.provider !== "outlook" || !providerDraftId) return;
  try {
    const m = await api<GraphMessage>(account, `${GRAPH}/me/messages/${providerDraftId}?$select=id,isDraft`);
    if (m.isDraft) await api(account, `${GRAPH}/me/messages/${providerDraftId}`, { method: "DELETE" });
  } catch (e) {
    logger.debug("could not discard draft", { error: String(e) });
  }
}

// ---------------------------------------------------------------- Inbound (reply detection)
type Header = { name: string; value: string };
const header = (headers: Header[], name: string) => headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";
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

interface GmailPart { mimeType?: string; headers?: Header[]; body?: { data?: string }; parts?: GmailPart[] }
interface GmailMessage { id: string; threadId: string; labelIds?: string[]; internalDate: string; payload?: GmailPart }

const allParts = (p: GmailPart): GmailPart[] => [p, ...(p.parts ?? []).flatMap(allParts)];
const partText = (p?: GmailPart) => (p?.body?.data ? Buffer.from(p.body.data, "base64url").toString("utf8") : "");

function gmailBody(payload: GmailPart, bounce: boolean): string {
  const parts = allParts(payload);
  const html = () => stripHtml(partText(parts.find((p) => p.mimeType === "text/html" && p.body?.data)));
  // The reason and the failed address sit in a separate machine-readable part
  if (bounce) return parts.filter((p) => /^(text\/plain|message\/delivery-status)/.test(p.mimeType ?? "")).map(partText).filter(Boolean).join("\n\n") || html();
  const plain = partText(parts.find((p) => p.mimeType === "text/plain" && p.body?.data));
  return plain.trim() ? plain : html();
}

type GmailMeta = InboundMeta & { trackingId?: string; failed: string[] };
function gmailToMeta(m: GmailMessage): GmailMeta {
  const h = m.payload?.headers ?? [];
  const from = header(h, "From");
  const subject = header(h, "Subject");
  return {
    providerMessageId: m.id,
    threadId: m.threadId,
    from: addressOf(from),
    subject,
    inReplyTo: header(h, "In-Reply-To").trim() || undefined,
    references: header(h, "References").split(/\s+/).filter(Boolean),
    rfcMessageId: header(h, "Message-ID").trim() || undefined,
    receivedAt: new Date(Number(m.internalDate)),
    labels: m.labelIds ?? [],
    ...mailKind({ from, subject, headers: h }),
    trackingId: header(h, "X-Miso-Id") || undefined,
    failed: header(h, "X-Failed-Recipients").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean),
  };
}

const META = ["From", "Subject", "In-Reply-To", "References", "Message-ID", "Content-Type", "X-Failed-Recipients", "X-Miso-Id", "Auto-Submitted", "X-Autoreply", "Precedence"].map((x) => `metadataHeaders=${x}`).join("&");

/** Gone, or refused for good. Waiting for it would hold up every other message. */
const unreadable = (e: unknown) => e instanceof ProviderError && e.kind === "rejected";

/** Headers only. Null when the message is gone. */
async function gmailMeta(account: EmailAccount, id: string): Promise<GmailMeta | null> {
  try {
    return gmailToMeta(await api<GmailMessage>(account, `${GMAIL}/messages/${id}?format=metadata&${META}`));
  } catch (e) {
    if (unreadable(e)) return null;
    throw e;
  }
}

const LIST_FIELDS = "$select=id,conversationId,parentFolderId,from,subject,receivedDateTime,internetMessageId,isDraft";

function graphToMeta(m: GraphMessage): InboundMeta {
  const h = m.internetMessageHeaders ?? [];
  const from = m.from?.emailAddress?.address ?? "";
  const subject = m.subject ?? "";
  return {
    providerMessageId: m.id,
    threadId: m.conversationId,
    from: from.toLowerCase(),
    subject,
    inReplyTo: header(h, "In-Reply-To").trim() || undefined,
    references: header(h, "References").split(/\s+/).filter(Boolean),
    rfcMessageId: m.internetMessageId,
    receivedAt: new Date(m.receivedDateTime ?? Date.now()),
    ...mailKind({ from: `${m.from?.emailAddress?.name ?? ""} ${from}`, subject, headers: h }),
  };
}

/** Leaves out drafts and the user's own emails, also when those went out under another of their addresses. */
async function onlyInbound(account: EmailAccount, list: GraphMessage[]): Promise<InboundMeta[]> {
  if (!list.length) return [];
  const sent = (await api<{ id: string }>(account, `${GRAPH}/me/mailFolders/sentitems?$select=id`)).id;
  return list.filter((m) => !m.isDraft && m.parentFolderId !== sent).map(graphToMeta).filter((m) => m.from !== account.email.toLowerCase());
}

/** No answer is longer than this. What comes after is quoted, or not meant to be read. */
const MAX_BODY = 100_000;

/** One full message, or null when it has been deleted since. */
export async function fetchMessage(account: EmailAccount, id: string): Promise<InboundMessage | null> {
  try {
    if (account.provider === "gmail") {
      const m = await api<GmailMessage>(account, `${GMAIL}/messages/${id}?format=full`);
      const { failed, trackingId: _t, ...meta } = gmailToMeta(m);
      return { ...meta, body: gmailBody(m.payload ?? {}, meta.isBounce).slice(0, MAX_BODY), failedRecipients: failed };
    }
    const m = await api<GraphMessage>(account, `${GRAPH}/me/messages/${id}?$select=id,conversationId,from,subject,body,receivedDateTime,internetMessageId,internetMessageHeaders`, { headers: { prefer: 'outlook.body-content-type="text"' } });
    const body = m.body?.content ?? "";
    return { ...graphToMeta(m), body: (m.body?.contentType?.toLowerCase() === "html" ? stripHtml(body) : body).slice(0, MAX_BODY) };
  } catch (e) {
    if (unreadable(e)) return null;
    throw e;
  }
}

export interface MailChanges {
  items: InboundMeta[];
  /** Gmail's place in the mailbox. Save it once every item has been handled. */
  cursor: string | null;
  /** There was more than we read in one go: carry on from here next time. */
  until?: Date;
}

/** Not in here: spam and the bin. An answer counts wherever it ended up, also when the user threw it away. */
const OWN = ["SENT", "DRAFT", "CHAT"];
const notOwn = (labels?: string[]) => !labels?.some((l) => OWN.includes(l));
const MAX_PAGES = 20;

/**
 * Everything that arrived since the last look, headers only. Reads every page, skips messages that were
 * deleted in the meantime, and falls back to listing recent mail when Gmail no longer has the history.
 */
export async function mailChanges(account: EmailAccount, since: Date): Promise<MailChanges> {
  if (account.provider === "dev") return { items: [], cursor: null };
  if (account.provider === "outlook") {
    const list: GraphMessage[] = [];
    let url: string | undefined = `${GRAPH}/me/messages?$filter=${encodeURIComponent(`receivedDateTime ge ${since.toISOString()}`)}&$orderby=receivedDateTime&$top=50&${LIST_FIELDS}`;
    for (let page = 0; url && page < MAX_PAGES; page++) {
      const r: { value?: GraphMessage[]; "@odata.nextLink"?: string } = await api(account, url);
      list.push(...(r.value ?? []));
      url = r["@odata.nextLink"];
    }
    const last = list.at(-1)?.receivedDateTime;
    return { items: await onlyInbound(account, list), cursor: null, ...(url && last ? { until: new Date(last) } : {}) };
  }

  const ids = new Set<string>();
  let cursor = account.syncCursor;
  if (cursor) {
    try {
      let pageToken: string | undefined;
      let latest = cursor;
      for (let page = 0; page < 100; page++) {
        const r: { history?: { id?: string; messagesAdded?: { message: { id: string; labelIds?: string[] } }[] }[]; historyId?: string; nextPageToken?: string } = await api(
          account,
          `${GMAIL}/history?startHistoryId=${cursor}&historyTypes=messageAdded&maxResults=500${pageToken ? `&pageToken=${pageToken}` : ""}`,
        );
        for (const a of (r.history ?? []).flatMap((x) => x.messagesAdded ?? [])) if (notOwn(a.message.labelIds)) ids.add(a.message.id);
        pageToken = r.nextPageToken;
        // The mailbox's own number once we've read it all, else the last change we saw
        latest = (pageToken ? r.history?.at(-1)?.id : r.historyId) ?? latest;
        if (!pageToken) break;
      }
      cursor = latest;
    } catch (e) {
      if (!(e instanceof ProviderError && e.status === 404)) throw e;
      cursor = null; // Gmail keeps about a week of history
    }
  }
  if (!cursor) {
    // Take the new starting point first: anything arriving while we list is then seen next time
    cursor = (await api<{ historyId: string }>(account, `${GMAIL}/profile`)).historyId;
    let pageToken: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const q = encodeURIComponent(`-in:sent -in:drafts -in:chats after:${Math.floor(since.getTime() / 1000)}`);
      const r: { messages?: { id: string }[]; nextPageToken?: string } = await api(account, `${GMAIL}/messages?maxResults=100&includeSpamTrash=true&q=${q}${pageToken ? `&pageToken=${pageToken}` : ""}`);
      for (const m of r.messages ?? []) ids.add(m.id);
      pageToken = r.nextPageToken;
      if (!pageToken) break;
    }
  }
  const metas = await mapLimit([...ids], 5, (id) => gmailMeta(account, id));
  return { items: metas.filter((m): m is GmailMeta => m !== null && notOwn(m.labels)), cursor };
}

/** What others wrote in one conversation. Empty when the user deleted it. */
export async function threadInbound(account: EmailAccount, threadId: string): Promise<InboundMeta[]> {
  if (account.provider === "dev") return [];
  if (account.provider === "outlook") {
    const filter = encodeURIComponent(`conversationId eq '${threadId.replace(/'/g, "''")}'`);
    const r = await api<{ value?: GraphMessage[] }>(account, `${GRAPH}/me/messages?$filter=${filter}&$top=50&${LIST_FIELDS}`);
    return onlyInbound(account, r.value ?? []);
  }
  try {
    const t = await api<{ messages?: GmailMessage[] }>(account, `${GMAIL}/threads/${threadId}?format=metadata&${META}`);
    return (t.messages ?? []).map(gmailToMeta).filter((m) => m.from !== account.email.toLowerCase() && notOwn(m.labels));
  } catch (e) {
    if (e instanceof ProviderError && e.status === 404) return [];
    throw e;
  }
}

// ---------------------------------------------------------------- Push notifications
/** Ask Gmail to publish INBOX changes to our Pub/Sub topic (renew at least every 7 days). */
export async function gmailWatch(account: EmailAccount) {
  if (!config.GOOGLE_PUBSUB_TOPIC) return null;
  const json = await api<{ historyId: string; expiration: string }>(account, `${GMAIL}/watch`, { method: "POST", json: { topicName: config.GOOGLE_PUBSUB_TOPIC, labelIds: ["INBOX"], labelFilterBehavior: "include" } });
  await db
    .update(schema.emailAccounts)
    // Never move an existing cursor forward here: everything between the two would be skipped
    .set({ ...(account.syncCursor ? {} : { syncCursor: json.historyId }), subscriptionExpiresAt: new Date(Number(json.expiration)) })
    .where(eq(schema.emailAccounts.id, account.id));
  return json;
}

/** Microsoft sends this back with every notification, which proves it comes from the subscription we made. */
export const outlookClientState = (accountId: string) => derive("outlook-webhook", accountId);

/** Microsoft Graph change notifications for new Inbox messages (max ~3 days, renewed by the worker). */
export async function outlookSubscribe(account: EmailAccount) {
  const expirationDateTime = new Date(Date.now() + 2.5 * 86400000).toISOString();
  let json: { id: string; expirationDateTime: string } | null = null;
  if (account.subscriptionId) {
    try {
      json = await api(account, `${GRAPH}/subscriptions/${account.subscriptionId}`, { method: "PATCH", json: { expirationDateTime } });
    } catch (e) {
      if (!(e instanceof ProviderError && e.kind === "rejected")) throw e;
    }
  }
  json ??= await api<{ id: string; expirationDateTime: string }>(account, `${GRAPH}/subscriptions`, {
    method: "POST",
    json: { changeType: "created", notificationUrl: `${config.API_URL}/api/webhooks/outlook`, resource: "me/mailFolders('Inbox')/messages", expirationDateTime, clientState: outlookClientState(account.id) },
  });
  await db.update(schema.emailAccounts).set({ subscriptionId: json.id, subscriptionExpiresAt: new Date(json.expirationDateTime) }).where(eq(schema.emailAccounts.id, account.id));
  return json;
}

/** Inbox placement: was the test email (found by token in the subject) delivered to INBOX or SPAM? */
export async function gmailFindPlacement(account: EmailAccount, token: string): Promise<"inbox" | "spam" | "missing"> {
  const q = encodeURIComponent(`subject:${token} in:anywhere newer_than:2d`);
  const json = await api<{ messages?: { id: string }[] }>(account, `${GMAIL}/messages?q=${q}&includeSpamTrash=true`);
  if (!json.messages?.length) return "missing";
  const m = await gmailMeta(account, json.messages[0].id);
  return !m ? "missing" : m.labels?.includes("SPAM") ? "spam" : "inbox";
}
