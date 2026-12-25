import { randomBytes } from "node:crypto";
import type { FetchInit } from "../src/lib/http";

/**
 * Pretend Gmail and Outlook. They keep mailboxes in memory and behave like the real ones where it matters:
 * what is sent shows up in the Sent folder, threads and ids work the same way, history runs out, pages
 * have to be followed. A test can also make them slow, drop an answer, or run into a limit.
 *
 * Use it in a test file with:
 *   vi.mock("../src/lib/http", async (orig) => ({ ...(await orig<object>()), httpFetch: (await import("./mailServer")).fakeFetch }));
 */

type Provider = "gmail" | "outlook";

export interface Mail {
  id: string;
  threadId: string;
  headers: Record<string, string>;
  text: string;
  html: string;
  labels: string[];
  at: Date;
  historyId: number;
  attachments: { name: string; size: number }[];
  /** Removed by the user, but still named in the history. */
  gone?: boolean;
}

export class Box {
  mails: Mail[] = [];
  /** Gmail only keeps about a week of history. Older than this = 404. */
  oldestHistory = 0;
  history = 1000;
  signedOut = false;
  constructor(
    readonly provider: Provider,
    readonly email: string,
  ) {}
  get sent() {
    return this.mails.filter((m) => m.labels.includes("SENT"));
  }
  get drafts() {
    return this.mails.filter((m) => m.labels.includes("DRAFT") && !m.gone);
  }
  find(id: string) {
    return this.mails.find((m) => m.id === id && !m.gone);
  }
  add(m: Partial<Mail> & { headers: Record<string, string> }): Mail {
    const id = m.id ?? newId(this.provider);
    const mail: Mail = { threadId: `t-${id}`, text: "", html: "", labels: ["INBOX"], at: new Date(), attachments: [], ...m, id, historyId: ++this.history };
    this.mails.push(mail);
    return mail;
  }
}

export interface Call {
  method: string;
  path: string;
  url: string;
  email: string | null;
  headers: Record<string, string>;
  body: unknown;
}

type Trouble =
  /** Answer this instead of doing it. */
  | { status: number; json?: unknown; headers?: Record<string, string> }
  /** Do it, but the answer never arrives. */
  | { lost: true }
  /** The line drops on the way there: nothing happens on their side. */
  | { dropped: true }
  /** We never reached them. */
  | { refused: true }
  /** Do something first (wait, click a button), then handle it normally. */
  | { first: () => Promise<unknown> | unknown };

const newId = (p: Provider) => (p === "gmail" ? randomBytes(8).toString("hex") : `AAMk${randomBytes(18).toString("base64url")}`);
const json = (status: number, data?: unknown, headers: Record<string, string> = {}) => new Response(data === undefined ? null : JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });
const broken = (code: string) => Object.assign(new Error(`${code}: the connection broke`), { code });
const addressOf = (raw = "") => (raw.match(/<([^<>]+)>\s*$/)?.[1] ?? raw).trim().toLowerCase();

/** Read a raw email the way a mail server does. */
export function parseMime(raw: string): { headers: Record<string, string>; text: string; html: string; attachments: { name: string; size: number }[] } {
  const cut = raw.indexOf("\r\n\r\n");
  const head = raw.slice(0, cut).replace(/\r\n[ \t]+/g, " ");
  const headers: Record<string, string> = {};
  for (const line of head.split("\r\n")) headers[line.slice(0, line.indexOf(":"))] = line.slice(line.indexOf(":") + 1).trim();
  const out = { headers, text: "", html: "", attachments: [] as { name: string; size: number }[] };
  const type = headers["Content-Type"] ?? "text/plain";
  const body = raw.slice(cut + 4);
  const boundary = type.match(/boundary="?([^";]+)"?/)?.[1];
  if (boundary) {
    for (const part of body.split(`--${boundary}`).slice(1, -1)) {
      const p = parseMime(part.replace(/^\r\n/, ""));
      out.text ||= p.text;
      out.html ||= p.html;
      out.attachments.push(...p.attachments);
    }
    return out;
  }
  const bytes = /base64/i.test(headers["Content-Transfer-Encoding"] ?? "") ? Buffer.from(body, "base64") : Buffer.from(body, "utf8");
  const name = (headers["Content-Disposition"] ?? "").match(/filename="([^"]+)"/)?.[1];
  if (name) out.attachments.push({ name, size: bytes.length });
  else if (type.startsWith("text/html")) out.html = bytes.toString("utf8");
  else out.text = bytes.toString("utf8");
  return out;
}

/** What Outlook makes of an email with HTML only when it's asked for text. */
const asText = (html: string) =>
  html
    .replace(/<br>/g, "\r\n")
    .replace(/<\/p>/g, "\r\n\r\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(lt|gt|quot|#39|amp);/g, (_, c: string) => ({ lt: "<", gt: ">", quot: '"', "#39": "'", amp: "&" })[c]!);

/** `=?UTF-8?B?…?=` back to text. */
export const decodeWords = (s: string) =>
  s
    .replace(/\?=\s+=\?/g, "?==?")
    .replace(/(?:=\?UTF-8\?B\?[^?]*\?=)+/g, (all) => Buffer.concat([...all.matchAll(/=\?UTF-8\?B\?([^?]*)\?=/g)].map((m) => Buffer.from(m[1], "base64"))).toString("utf8"));

class MailServer {
  private boxes = new Map<string, Box>();
  private troubles: { when: RegExp; what: Trouble; left: number }[] = [];
  calls: Call[] = [];
  /** Gmail usually replaces our Message-ID with its own. */
  gmailKeepsIds = false;
  pageSize = 100;

  /** A new mailbox. The tokens belong in `emailAccounts`, see `connect` in helpers.ts. */
  open(provider: Provider, email: string): Box {
    const box = new Box(provider, email.toLowerCase());
    this.boxes.set(box.email, box);
    return box;
  }
  box(email: string): Box {
    const b = this.boxes.get(email.toLowerCase());
    if (!b) throw new Error(`no such mailbox: ${email}`);
    return b;
  }
  /** Everything all pretend mailboxes sent to one address. This is what the person really gets. */
  sentTo(address: string): Mail[] {
    return [...this.boxes.values()].flatMap((b) => b.sent).filter((m) => addressOf(m.headers.To) === address.toLowerCase());
  }
  /** Make requests whose "METHOD path" matches go wrong. */
  trouble(when: RegExp, what: Trouble, times = 1) {
    this.troubles.push({ when, what, left: times });
  }
  calm() {
    this.troubles = [];
  }
  reset() {
    this.calm();
    this.calls = [];
    this.gmailKeepsIds = false;
    this.pageSize = 100;
  }
  requests(when: RegExp): Call[] {
    return this.calls.filter((c) => when.test(`${c.method} ${c.path}`));
  }

  /** Somebody answers an email we sent. Lands in the same conversation, like it does for real. */
  reply(email: string, to: Mail, text: string, extra: { from?: string; subject?: string; at?: Date; headers?: Record<string, string>; labels?: string[]; newThread?: boolean; html?: boolean } = {}): Mail {
    const subject = decodeWords(to.headers.Subject ?? "");
    return this.box(email).add({
      ...(extra.newThread ? {} : { threadId: to.threadId }),
      ...(extra.html ? { html: text } : { text }),
      labels: extra.labels ?? ["INBOX"],
      at: extra.at ?? new Date(),
      headers: {
        From: extra.from ?? to.headers.To,
        To: email,
        Subject: extra.subject ?? (/^re:/i.test(subject) ? subject : `Re: ${subject}`),
        "Message-ID": `<${randomBytes(6).toString("hex")}@their.server>`,
        ...(extra.newThread ? {} : { "In-Reply-To": to.headers["Message-ID"], References: to.headers["Message-ID"] }),
        ...extra.headers,
      },
    });
  }

  /** The mail server of the other side sends it back. */
  bounce(email: string, to: Mail, status = "5.1.1", why = "The email account that you tried to reach does not exist."): Mail {
    const failed = addressOf(to.headers.To);
    return this.box(email).add({
      threadId: to.threadId,
      headers: { From: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>", To: email, Subject: `Delivery Status Notification (${status.startsWith("4") ? "Delay" : "Failure"})`, "Message-ID": `<${randomBytes(6).toString("hex")}@mx.google.com>`, "X-Failed-Recipients": failed, "Content-Type": 'multipart/report; report-type="delivery-status"' },
      text: `${why}\r\n\r\nFinal-Recipient: rfc822; ${failed}\r\nAction: ${status.startsWith("4") ? "delayed" : "failed"}\r\nStatus: ${status}`,
    });
  }

  fetch = async (url: string, init: FetchInit = {}): Promise<Response> => {
    const u = new URL(url);
    const method = (init.method ?? "GET").toUpperCase();
    const headers = Object.fromEntries([...new Headers(init.headers as HeadersInit)]);
    const token = headers.authorization?.replace(/^Bearer /, "");
    const box = token?.startsWith("tok:") ? this.boxes.get(token.slice(4)) : undefined;
    let body: unknown = init.body;
    if (typeof body === "string" && headers["content-type"]?.startsWith("application/json")) body = JSON.parse(body);
    if (body instanceof URLSearchParams) body = Object.fromEntries(body);
    const call: Call = { method, path: u.pathname, url, email: box?.email ?? null, headers, body };
    this.calls.push(call);

    const t = this.troubles.find((x) => x.left > 0 && x.when.test(`${method} ${u.pathname}`));
    if (t) t.left--;
    const what = t?.what;
    if (what && "refused" in what) throw broken("ECONNREFUSED");
    if (what && "dropped" in what) throw broken("ECONNRESET");
    if (what && "status" in what) return json(what.status, what.json ?? { error: { code: what.status, message: `Error ${what.status}` } }, what.headers);
    if (what && "first" in what) await what.first();
    const res = this.handle(u, call, box);
    if (what && "lost" in what) throw broken("UND_ERR_HEADERS_TIMEOUT");
    return res;
  };

  private handle(u: URL, call: Call, box?: Box): Response {
    if (u.hostname === "oauth2.googleapis.com" || u.hostname === "login.microsoftonline.com") return this.token(u, call);
    if (u.hostname === "upload.outlook.test") return this.uploadPart(u, call);
    if (!box || box.signedOut) return json(401, { error: { code: 401, message: "Invalid credentials" } });
    if (/(^|\.)googleapis\.com$/.test(u.hostname) && box.provider === "gmail") return this.gmail(u, call, box);
    if (u.hostname === "graph.microsoft.com" && box.provider === "outlook") return this.graph(u, call, box);
    return json(404, { error: { code: 404, message: `nothing at ${u.href}` } });
  }

  private token(u: URL, call: Call): Response {
    const form = call.body as Record<string, string>;
    if (u.pathname.endsWith("/revoke")) return json(200, {});
    const email = (form.refresh_token ?? form.code ?? "").replace(/^(ref|code):/, "");
    const box = this.boxes.get(email);
    if (!box || box.signedOut) return json(400, { error: "invalid_grant", error_description: "Token has been expired or revoked." });
    return json(200, { access_token: `tok:${email}`, refresh_token: `ref:${email}`, expires_in: 3600 });
  }

  // ---------------------------------------------------------------- Gmail
  private gmail(u: URL, call: Call, box: Box): Response {
    const path = u.pathname.replace(/^\/(upload\/)?gmail\/v1\/users\/me/, "");
    const missing = () => json(404, { error: { code: 404, message: "Requested entity was not found.", errors: [{ reason: "notFound" }] } });
    const short = (m: Mail) => ({ id: m.id, threadId: m.threadId });
    if (path === "/profile") return json(200, { emailAddress: box.email, historyId: String(box.history) });
    if (path === "/watch") return json(200, { historyId: String(box.history), expiration: String(Date.now() + 7 * 86_400_000) });

    if (path === "/messages/send") {
      let raw: string;
      let threadId: string | undefined;
      if (u.searchParams.get("uploadType") === "multipart") {
        const boundary = call.headers["content-type"].match(/boundary=(\S+)/)![1];
        const [, meta, mail] = String(call.body).split(`--${boundary}`);
        threadId = JSON.parse(meta.slice(meta.indexOf("\r\n\r\n") + 4)).threadId;
        raw = mail.slice(mail.indexOf("\r\n\r\n") + 4).replace(/\r\n$/, "");
      } else {
        const b = call.body as { raw: string; threadId?: string };
        raw = Buffer.from(b.raw, "base64url").toString("utf8");
        threadId = b.threadId;
      }
      if (threadId && !box.mails.some((m) => m.threadId === threadId && !m.gone)) return missing();
      const p = parseMime(raw);
      if (!/^[^\s@<>]+@[^\s@<>]+$/.test(addressOf(p.headers.To))) return json(400, { error: { code: 400, message: "Invalid To header", errors: [{ reason: "invalidArgument" }] } });
      if (!this.gmailKeepsIds) p.headers["Message-ID"] = `<CA${randomBytes(12).toString("base64url")}@mail.gmail.com>`;
      const m = box.add({ ...p, labels: ["SENT"], ...(threadId ? { threadId } : {}) });
      return json(200, { ...short(m), labelIds: m.labels });
    }

    if (path === "/history") {
      const from = Number(u.searchParams.get("startHistoryId"));
      if (from < box.oldestHistory) return missing();
      const all = box.mails.filter((m) => m.historyId > from);
      const at = Number(u.searchParams.get("pageToken") ?? 0);
      const page = all.slice(at, at + this.pageSize);
      return json(200, {
        ...(page.length ? { history: page.map((m) => ({ id: String(m.historyId), messagesAdded: [{ message: { ...short(m), labelIds: m.labels } }] })) } : {}),
        historyId: String(box.history),
        ...(at + this.pageSize < all.length ? { nextPageToken: String(at + this.pageSize) } : {}),
      });
    }

    const view = (m: Mail, full: boolean) => {
      const headers = Object.entries(m.headers).map(([name, value]) => ({ name, value }));
      const wanted = u.searchParams.getAll("metadataHeaders").map((h) => h.toLowerCase());
      const data = (s: string) => ({ data: Buffer.from(s, "utf8").toString("base64url") });
      const parts = [...(m.text ? [{ mimeType: "text/plain", body: data(m.text) }] : []), ...(m.html ? [{ mimeType: "text/html", body: data(m.html) }] : [])];
      return { ...short(m), labelIds: m.labels, internalDate: String(m.at.getTime()), payload: { mimeType: "multipart/alternative", headers: full ? headers : headers.filter((h) => wanted.includes(h.name.toLowerCase())), ...(full ? { parts } : {}) } };
    };
    const thread = path.match(/^\/threads\/([^/]+)$/)?.[1];
    if (thread) {
      const list = box.mails.filter((m) => m.threadId === thread && !m.gone);
      return list.length ? json(200, { id: thread, messages: list.map((m) => view(m, false)) }) : missing();
    }
    const id = path.match(/^\/messages\/([^/]+)$/)?.[1];
    if (id) {
      const m = box.find(id);
      return m ? json(200, view(m, u.searchParams.get("format") !== "metadata")) : missing();
    }
    if (path === "/messages") {
      const q = u.searchParams.get("q") ?? "";
      const word = (key: string) => q.match(new RegExp(`(?:^|\\s)${key}:(\\S+)`))?.[1];
      const list = box.mails.filter((m) => {
        if (m.gone || m.labels.includes("DRAFT")) return false;
        if (word("rfc822msgid") && (m.headers["Message-ID"] ?? "").replace(/[<>]/g, "") !== word("rfc822msgid")) return false;
        if (word("to") && addressOf(m.headers.To) !== word("to")) return false;
        if (word("subject") && !(m.headers.Subject ?? "").includes(word("subject")!)) return false;
        if (word("after") && m.at.getTime() < Number(word("after")) * 1000) return false;
        if (/(^|\s)in:sent/.test(q) && !m.labels.includes("SENT")) return false;
        if (/-in:sent/.test(q) && m.labels.includes("SENT")) return false;
        return u.searchParams.get("includeSpamTrash") === "true" || /in:anywhere/.test(q) || !m.labels.some((l) => l === "SPAM" || l === "TRASH");
      });
      const at = Number(u.searchParams.get("pageToken") ?? 0);
      const size = Math.min(this.pageSize, Number(u.searchParams.get("maxResults") ?? 100));
      const page = list.toReversed().slice(at, at + size);
      return json(200, { ...(page.length ? { messages: page.map(short) } : {}), resultSizeEstimate: list.length, ...(at + size < list.length ? { nextPageToken: String(at + size) } : {}) });
    }
    return missing();
  }

  // ---------------------------------------------------------------- Outlook (Microsoft Graph)
  private uploads = new Map<string, { mail: Mail; name: string; size: number; got: number }>();
  private uploadPart(u: URL, call: Call): Response {
    const up = this.uploads.get(u.pathname);
    // The upload address carries its own key; sending our token there is a mistake
    if (!up || call.headers.authorization) return json(401, {});
    const [, from, to] = call.headers["content-range"].match(/bytes (\d+)-(\d+)\//)!;
    if (Number(from) !== up.got) return json(416, {});
    up.got = Number(to) + 1;
    if (up.got < up.size) return json(202, { nextExpectedRanges: [`${up.got}-`] });
    up.mail.attachments.push({ name: up.name, size: up.size });
    return json(201);
  }

  private graph(u: URL, call: Call, box: Box): Response {
    const path = u.pathname.replace(/^\/v1\.0/, "");
    const gone = () => json(404, { error: { code: "ErrorItemNotFound", message: "The specified object was not found in the store." } });
    const permanent = /IdType="ImmutableId"/.test(call.headers.prefer ?? "");
    const view = (m: Mail) => ({
      id: m.id,
      conversationId: m.threadId,
      parentFolderId: m.labels.includes("SENT") ? "folder-sent" : m.labels.includes("DRAFT") ? "folder-drafts" : "folder-inbox",
      internetMessageId: m.headers["Message-ID"],
      isDraft: m.labels.includes("DRAFT"),
      from: { emailAddress: { address: addressOf(m.headers.From), name: m.headers.From?.replace(/\s*<[^>]*>$/, "") } },
      subject: m.headers.Subject,
      body: /body-content-type="text"/.test(call.headers.prefer ?? "") ? { contentType: "text", content: m.text || asText(m.html) } : { contentType: "html", content: m.html || m.text },
      receivedDateTime: m.at.toISOString(),
      sentDateTime: m.at.toISOString(),
      internetMessageHeaders: Object.entries(m.headers).map(([name, value]) => ({ name, value })),
    });
    type Fields = { subject?: string; body?: { content: string }; toRecipients?: { emailAddress: { address: string; name?: string } }[]; internetMessageHeaders?: { name: string; value: string }[]; singleValueExtendedProperties?: { id: string; value: string }[] };
    const apply = (m: Mail, f: Fields) => {
      if (f.subject !== undefined) m.headers.Subject = f.subject;
      if (f.body) m.html = f.body.content;
      if (f.toRecipients) m.headers.To = f.toRecipients.map((r) => (r.emailAddress.name ? `${r.emailAddress.name} <${r.emailAddress.address}>` : r.emailAddress.address)).join(", ");
      for (const h of f.internetMessageHeaders ?? []) m.headers[h.name] = h.value;
      for (const p of f.singleValueExtendedProperties ?? []) if (p.id === "String 0x1045") m.headers["List-Unsubscribe"] = p.value;
    };
    const draft = (threadId?: string) => box.add({ labels: ["DRAFT"], headers: { From: box.email, "Message-ID": `<${randomBytes(10).toString("hex")}@outlook.com>` }, threadId: threadId ?? `c-${randomBytes(6).toString("hex")}` });

    if (path === "/me") return json(200, { mail: box.email, userPrincipalName: box.email });
    if (path === "/me/mailFolders/sentitems") return json(200, { id: "folder-sent" });
    if (path.startsWith("/subscriptions")) return call.method === "DELETE" ? json(204) : json(201, { id: "sub-1", expirationDateTime: (call.body as { expirationDateTime: string }).expirationDateTime });

    if (path === "/me/messages" && call.method === "POST") {
      const f = call.body as Fields;
      if (f.internetMessageHeaders?.some((h) => !/^x-/i.test(h.name)) || (f.internetMessageHeaders?.length ?? 0) > 5) return json(400, { error: { code: "InvalidInternetMessageHeader", message: "The internet message header name should start with 'x-' or 'X-'." } });
      const m = draft();
      apply(m, f);
      return json(201, view(m));
    }
    if (path === "/me/messages") {
      const filter = u.searchParams.get("$filter") ?? "";
      const [, field, op, value] = filter.match(/^(\w+) (eq|ge) '?([^']+)'?$/) ?? [];
      const all = box.mails.filter((m) => {
        if (m.gone) return false;
        if (field === "receivedDateTime" && op === "ge") return m.at >= new Date(value);
        if (field === "conversationId") return m.threadId === value;
        if (field === "internetMessageId") return m.headers["Message-ID"] === value;
        return false;
      });
      const at = Number(u.searchParams.get("$skip") ?? 0);
      const size = Math.min(this.pageSize, Number(u.searchParams.get("$top") ?? 10));
      const next = new URL(u);
      next.searchParams.set("$skip", String(at + size));
      return json(200, { value: all.slice(at, at + size).map(view), ...(at + size < all.length ? { "@odata.nextLink": next.href } : {}) });
    }

    const [, id, action] = path.match(/^\/me\/messages\/([^/]+)(\/.+)?$/) ?? [];
    const m = id ? box.find(id) : undefined;
    if (!m) return gone();
    if (!action && call.method === "GET") return json(200, view(m));
    if (!action && call.method === "PATCH") {
      apply(m, call.body as Fields);
      return json(200, view(m));
    }
    if (!action && call.method === "DELETE") {
      m.gone = true;
      return json(204);
    }
    if (action === "/createReply") {
      const r = draft(m.threadId);
      // Exactly the trap in the real one: answering an email from your own Sent folder goes back to yourself
      Object.assign(r.headers, { To: addressOf(m.headers.From), Subject: /^re:/i.test(m.headers.Subject) ? m.headers.Subject : `Re: ${m.headers.Subject}`, "In-Reply-To": m.headers["Message-ID"], References: m.headers["Message-ID"] });
      return json(201, view(r));
    }
    if (action === "/attachments") {
      const a = call.body as { name: string; contentBytes: string };
      m.attachments.push({ name: a.name, size: Buffer.from(a.contentBytes, "base64").length });
      return json(201, { id: "att-1" });
    }
    if (action === "/attachments/createUploadSession") {
      const { AttachmentItem: a } = call.body as { AttachmentItem: { name: string; size: number } };
      const key = `/${randomBytes(6).toString("hex")}`;
      this.uploads.set(key, { mail: m, name: a.name, size: a.size, got: 0 });
      return json(201, { uploadUrl: `https://upload.outlook.test${key}` });
    }
    if (action === "/send") {
      if (!m.labels.includes("DRAFT")) return json(400, { error: { code: "ErrorInvalidOperation", message: "The message was already sent." } });
      m.labels = ["SENT"];
      m.at = new Date();
      if (!permanent) m.id = newId("outlook"); // the id changes when a message moves, unless asked otherwise
      return json(202);
    }
    return gone();
  }
}

export const mail = new MailServer();
export const fakeFetch = (url: string, init?: FetchInit) => mail.fetch(url, init);
