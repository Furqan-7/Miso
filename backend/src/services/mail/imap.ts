import { isIP } from "node:net";
import { Readable } from "node:stream";
import type { ConnectionOptions } from "node:tls";
import { eq } from "drizzle-orm";
import { ImapFlow, type FetchMessageObject, type FetchQueryObject, type ImapFlowError, type MessageStructureObject, type SearchObject } from "imapflow";
import SMTPConnection from "nodemailer/lib/smtp-connection";
import { db, schema } from "db";
import type { MailServer } from "db/schema";
import { config } from "../../config";
import { chunks } from "../../lib/async";
import { decrypt } from "../../lib/crypto";
import { sleep, stripHtml } from "../../lib/http";
import { logger } from "../../lib/logger";
import { header, mailKind, MAX_BODY, ProviderError, type EmailAccount, type Header, type InboundMessage, type InboundMeta, type MailChanges, type SendOptions, type SendResult, type SentQuery } from "./common";
import { buildMime, newMessageId, type OutgoingEmail } from "./mime";

/**
 * A mailbox that Miso enters with a password made for it: reading over IMAP, sending over SMTP. Only on somebody's
 * own computer. An email is known by its Message-ID here, because that stays the same in whichever folder it ends up.
 */

const SECOND = 1000;
const DAY = 86_400_000;

/** On these ports a connection is encrypted from its first byte. On others it has to be before the password goes out. */
export const directPorts = new Set([993, 465]);
const direct = (port: number) => directPorts.has(port);
/** Tests put the certificate of their own mail server here. */
export const trusted: Pick<ConnectionOptions, "ca"> = {};
const LOOPBACK = /^(?:localhost|127\.0\.0\.1|::1)$/;

interface Login {
  email: string;
  server: MailServer;
  password: string;
  /** Somebody is typing it in right now. */
  isNew?: boolean;
}
function loginOf(a: EmailAccount): Login {
  if (!a.server || !a.accessToken) throw new ProviderError("This mailbox needs to be connected again.", "auth");
  return { email: a.email, server: a.server, password: decrypt(a.accessToken) };
}

// ---------------------------------------------------------------- What went wrong
const oneLine = (s: unknown) => String(s ?? "").replace(/[\s\p{C}]+/gu, " ").trim().slice(0, 300);
const quoted = (said: string) => (said ? ` They said: “${said}”` : "");
/** The mailbox has done enough for now. Not to be mixed up with a recipient whose mailbox is full. */
const TOO_MUCH = /\b[45]\.4\.5\b|daily (?:user )?(?:sending|message|email)|sending (?:limit|quota)|too many (?:messages|emails|log|connections|simultaneous|attempts)|rate.?limit|bandwidth|throttl/i;
const FOR_TODAY = /\b[45]\.4\.5\b|daily/i;
const UNSAFE = /CERT|SELF_SIGNED|ERR_TLS|ERR_SSL|UNABLE_TO_(?:GET|VERIFY)|altname|certificate/i;

/** The connection itself didn't come about, whichever of the two servers it was for. Null = something else. */
function noConnection(host: string, code: string, message: string): ProviderError | null {
  if (UNSAFE.test(`${code} ${message}`)) return new ProviderError(`The connection to ${host} isn't safe, so Miso didn't log in. An antivirus program that looks into emails can cause this. (${oneLine(message)})`, "temporary");
  if (/ENOTFOUND|EDNS/.test(code) || /ENOTFOUND/.test(message)) return new ProviderError(`There's no mail server called ${host}, or there's no internet right now.`, "temporary");
  if (/TIME_?D?OUT|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|EAI_AGAIN/.test(`${code} ${message}`)) return new ProviderError(`${host} didn't answer. Some offices and schools block connections to mail servers.`, "temporary");
  return null;
}

const noEntry = (host: string, said: string, isNew: boolean) =>
  isNew
    ? `${host} doesn't accept this password. It has to be an app password made for Miso, not the one you sign in with yourself.${quoted(said)}`
    : `${host} doesn't accept the password anymore. An app password stops working when it's deleted, and at Google also when you change your own password. Make a new one and connect the mailbox again.${quoted(said)}`;

/** Nothing leaves while reading, so whatever goes wrong there can simply be tried again. */
function imapError(e: unknown, host: string, isNew = false): ProviderError {
  if (e instanceof ProviderError) return e;
  const err = e as ImapFlowError;
  const said = oneLine(err.responseText ?? (typeof err.response === "string" ? err.response : ""));
  if (err.code === "ETHROTTLE" || TOO_MUCH.test(said) || err.serverResponseCode === "LIMIT") return new ProviderError(`${host} asked Miso to slow down.${quoted(said)}`, "rate_limited", err.throttleReset ? Math.ceil(err.throttleReset / SECOND) : undefined);
  if (err.authenticationFailed) {
    const passing = ["UNAVAILABLE", "INUSE", "SERVERBUG"].includes(err.serverResponseCode ?? "");
    return passing ? new ProviderError(`${host} can't log anybody in right now.${quoted(said)}`, "temporary") : new ProviderError(noEntry(host, said, isNew), "auth");
  }
  return noConnection(host, String(err.code ?? ""), err.message) ?? new ProviderError(`Couldn't read this mailbox: ${said || oneLine(err.message)}`, "temporary");
}

interface SmtpFailure extends Error {
  code?: string;
  command?: string;
  responseCode?: number;
  response?: string;
}

/** `given`: the server had started to receive the email when it went wrong. */
function smtpError(e: unknown, host: string, { given = false, isNew = false } = {}): ProviderError {
  if (e instanceof ProviderError) return e;
  const err = e as SmtpFailure;
  const status = err.responseCode ?? 0;
  const said = oneLine(err.response ?? err.message);
  if (status >= 400) {
    // An answer, and it's a no: this email didn't leave
    if (TOO_MUCH.test(said)) return new ProviderError(`${host} won't take more emails for now.${quoted(said)}`, "rate_limited", FOR_TODAY.test(said) ? DAY / SECOND : undefined, status);
    if (err.code === "EAUTH" || [530, 534, 535].includes(status)) {
      return status < 500
        ? new ProviderError(`${host} can't log anybody in right now.${quoted(said)}`, "rate_limited", undefined, status)
        : new ProviderError(noEntry(host, said, isNew), "auth", undefined, status);
    }
    if (status === 421) return new ProviderError(`${host} asked Miso to come back later.${quoted(said)}`, "rate_limited", undefined, status);
    return new ProviderError(said, status < 500 ? "temporary" : "rejected", undefined, status);
  }
  if (given) return new ProviderError(`The connection to ${host} broke while this was being sent.`, "unknown");
  if (err.code === "EAUTH") return new ProviderError(`${host} doesn't let Miso log in: ${said}`, "auth");
  return noConnection(host, String(err.code ?? ""), err.message) ?? new ProviderError(`Couldn't send through ${host}: ${oneLine(err.message)}`, "temporary");
}

function assertOnline(host: string) {
  if (config.OFFLINE && !LOOPBACK.test(host)) throw new ProviderError("Miso is set to stay offline.", "temporary");
}

// ---------------------------------------------------------------- IMAP: one connection per mailbox
async function openImap({ server, password, isNew }: Login): Promise<ImapFlow> {
  const { host, port, user = server.user } = server.imap;
  assertOnline(host);
  const client = new ImapFlow({
    host,
    port,
    secure: direct(port),
    ...(direct(port) ? {} : { doSTARTTLS: true }),
    ...(isIP(host) ? {} : { servername: host }),
    auth: { user, pass: password },
    tls: { ...trusted },
    logger: false,
    disableAutoIdle: true,
    clientInfo: { name: "Miso", version: false, vendor: false, "support-url": false },
    connectionTimeout: 20 * SECOND,
    greetingTimeout: 15 * SECOND,
    socketTimeout: 60 * SECOND,
    // Only headers and pieces of text are asked for. Whatever is bigger than this isn't an answer to that
    maxLiteralSize: 8 * 1024 * 1024,
    maxLineLength: 8 * 1024 * 1024,
    maxResponseSize: 16 * 1024 * 1024,
  });
  // It can break while nobody waits for it. The next one to need it opens another
  client.on("error", (e: Error) => logger.debug("a mailbox connection broke", { host, error: e.message }));
  try {
    await client.connect();
    return client;
  } catch (e) {
    client.close();
    throw imapError(e, host, isNew);
  }
}

interface Line {
  client: ImapFlow;
  /** What it was opened with. Another password needs another connection. */
  key: string;
  closes?: NodeJS.Timeout;
}
const lines = new Map<string, Line>();
const turns = new Map<string, Promise<unknown>>();
/** Long enough for what belongs together, short enough not to be in anybody's way. */
const STAYS_OPEN = 20 * SECOND;

function hangUp(id: string) {
  const line = lines.get(id);
  if (!line) return;
  lines.delete(id);
  clearTimeout(line.closes);
  // A friendly goodbye if it still listens. Nobody waits for that
  if (line.client.usable) line.client.logout().catch(() => line.client.close());
  else line.client.close();
}
/** The mailbox was disconnected, or got another password. */
export function closeMailbox(accountId: string) {
  hangUp(accountId);
  places.delete(accountId);
}
export const closeMailboxes = () => [...lines.keys()].forEach(hangUp);

/**
 * One thing at a time in each mailbox, over a connection that stays open for a moment. A computer that slept finds
 * its connection dead, so reading gets a second go with a new one.
 */
function inMailbox<T>(account: EmailAccount, work: (client: ImapFlow) => Promise<T>, again = true): Promise<T> {
  const run = async (): Promise<T> => {
    const login = loginOf(account);
    const key = JSON.stringify([account.accessToken, login.server.user, login.server.imap]);
    const { host } = login.server.imap;
    for (let first = true; ; first = false) {
      let line = lines.get(account.id);
      if (line && (line.key !== key || !line.client.usable)) {
        hangUp(account.id);
        line = undefined;
      }
      const used = Boolean(line);
      if (!line) lines.set(account.id, (line = { client: await openImap(login), key }));
      clearTimeout(line.closes);
      try {
        return await work(line.client);
      } catch (e) {
        if (!line.client.usable && used && first && again) continue;
        throw imapError(e, host);
      } finally {
        if (lines.get(account.id) === line) line.closes = setTimeout(() => hangUp(account.id), STAYS_OPEN).unref();
      }
    }
  };
  const mine = (turns.get(account.id) ?? Promise.resolve()).then(run, run);
  const done = mine.then(
    () => undefined,
    () => undefined,
  );
  turns.set(account.id, done);
  void done.then(() => turns.get(account.id) === done && turns.delete(account.id));
  return mine;
}

// ---------------------------------------------------------------- Folders and messages
interface Folder {
  path: string;
  role?: string;
  /** Numbers in a folder only mean something as long as this stays the same. */
  validity?: string;
  /** The number the next message will get. */
  next?: number;
}

const known = new WeakMap<ImapFlow, Folder[]>();
/** `fresh`: with the state each folder is in now, instead of only which ones there are. */
async function foldersOf(client: ImapFlow, fresh = false): Promise<Folder[]> {
  const before = known.get(client);
  if (before && !fresh) return before;
  const list = await client.list({ statusQuery: { uidNext: true, uidValidity: true } });
  const folders = list
    .filter((f) => ![...f.flags].some((x) => /^\\(?:noselect|nonexistent)$/i.test(x)))
    .map((f) => ({ path: f.path, role: f.specialUse, validity: f.status?.uidValidity?.toString(), next: f.status?.uidNext }));
  known.set(client, folders);
  return folders;
}

/** Where an answer can be, spam and the bin included. Gmail has one folder with everything, and those two next to it. */
function toRead(folders: Folder[]): Folder[] {
  const all = folders.find((f) => f.role === "\\All");
  return folders.filter((f) => (all ? f === all || f.role === "\\Junk" || f.role === "\\Trash" : f.role !== "\\Sent" && f.role !== "\\Drafts"));
}

/** Look into a folder without changing anything in it. One that's gone, or closed to us, has nothing to say. The inbox always does. */
async function inFolder<T>(client: ImapFlow, path: string, work: () => Promise<T>, gone: T): Promise<T> {
  let lock: Awaited<ReturnType<ImapFlow["getMailboxLock"]>>;
  try {
    lock = await client.getMailboxLock(path, { readOnly: true });
  } catch (e) {
    if (!client.usable || path === "INBOX") throw e;
    logger.debug("a mail folder can't be opened", { error: String(e) });
    return gone;
  }
  try {
    return await work();
  } finally {
    lock.release();
  }
}

const isGmail = (client: ImapFlow) => client.capabilities.has("X-GM-EXT-1");
const bare = (id: string) => id.replace(/[<>\s"\\]/g, "");
const byId = (client: ImapFlow, id: string): SearchObject => (isGmail(client) ? { gmraw: `rfc822msgid:${bare(id)}` } : { header: { "message-id": `<${bare(id)}>` } });

async function search(client: ImapFlow, query: SearchObject): Promise<number[]> {
  const found = await client.search(query, { uid: true });
  if (found === false) throw new ProviderError("The mail server didn't understand the search", "temporary");
  return found ?? [];
}

const HEADERS = ["message-id", "in-reply-to", "references", "content-type", "x-failed-recipients", "x-miso-id", "auto-submitted", "x-autoreply", "precedence"];
const WANTED: FetchQueryObject = { uid: true, flags: true, envelope: true, internalDate: true, labels: true, headers: HEADERS };

/** Header lines as they came. A line that starts with a space belongs to the one before. */
export function readHeaders(raw?: Buffer): Header[] {
  return (raw?.toString("utf8") ?? "")
    .replace(/\r?\n[ \t]+/g, " ")
    .split(/\r?\n/)
    .flatMap((line) => {
      const colon = line.indexOf(":");
      return colon > 0 ? [{ name: line.slice(0, colon).trim(), value: line.slice(colon + 1).trim() }] : [];
    });
}
const idsIn = (value: string) => value.match(/<[^<>\s]+>/g) ?? [];

type Meta = InboundMeta & { trackingId?: string; failed: string[]; own: boolean };

function metaOf(m: FetchMessageObject, folder: Folder, validity: string, email: string): Meta {
  const h = readHeaders(m.headers);
  const from = m.envelope?.from?.[0];
  const address = from?.address?.trim().toLowerCase() ?? "";
  const subject = m.envelope?.subject ?? "";
  const id = idsIn(header(h, "Message-ID"))[0] ?? m.envelope?.messageId?.trim();
  const references = idsIn(header(h, "References"));
  const inReplyTo = idsIn(header(h, "In-Reply-To"))[0];
  const labels = [...(m.labels ?? [])];
  return {
    providerMessageId: id || `uid:${validity}:${m.uid}:${folder.path}`,
    // A conversation is known by the email it began with
    threadId: references[0] ?? inReplyTo ?? id,
    from: address,
    subject,
    inReplyTo,
    references,
    rfcMessageId: id,
    receivedAt: new Date(m.internalDate ?? m.envelope?.date ?? Date.now()),
    labels: folder.role === "\\Junk" ? ["SPAM"] : [],
    ...mailKind({ from: `${from?.name ?? ""} <${address}>`, subject, headers: h }),
    trackingId: header(h, "X-Miso-Id") || undefined,
    failed: header(h, "X-Failed-Recipients").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean),
    own: address === email.toLowerCase() || m.flags?.has("\\Draft") === true || labels.some((l) => /^\\(?:sent|drafts?)$/i.test(l)),
  };
}
const forOthers = ({ trackingId: _t, failed: _f, own: _o, ...meta }: Meta): InboundMeta => meta;

/** Where each message was when we last saw it, so that opening one needs no search. */
interface Place {
  path: string;
  validity: string;
  uid: number;
}
const places = new Map<string, Map<string, Place>>();
function rememberPlace(accountId: string, id: string, place: Place) {
  const mine = places.get(accountId) ?? new Map<string, Place>();
  places.set(accountId, mine);
  mine.set(id, place);
  if (mine.size > 5000) mine.delete(mine.keys().next().value!);
}

/** The headers of these messages in the open folder. */
async function readMetas(client: ImapFlow, account: EmailAccount, folder: Folder, range: string | number[]): Promise<{ metas: Meta[]; highest: number }> {
  const validity = client.mailbox ? client.mailbox.uidValidity.toString() : "";
  const metas: Meta[] = [];
  let highest = 0;
  for (const part of typeof range === "string" ? [range] : chunks(range, 500).map((c) => c.join(","))) {
    if (!part) continue;
    for await (const m of client.fetch(part, WANTED, { uid: true })) {
      highest = Math.max(highest, m.uid);
      const meta = metaOf(m, folder, validity, account.email);
      metas.push(meta);
      rememberPlace(account.id, meta.providerMessageId, { path: folder.path, validity, uid: m.uid });
    }
  }
  return { metas, highest };
}

/** The same email in two folders is one email. The copy outside the spam folder counts. */
function once(list: Meta[]): Meta[] {
  const byId = new Map<string, Meta>();
  for (const m of list) if (!byId.has(m.providerMessageId) || byId.get(m.providerMessageId)!.labels?.includes("SPAM")) byId.set(m.providerMessageId, m);
  return [...byId.values()];
}

// ---------------------------------------------------------------- Reading
/** For each folder: which numbering, and the next number we haven't seen. */
type Cursor = Record<string, [validity: string, next: number]>;
function readCursor(text: string | null): Cursor {
  try {
    const c: unknown = text ? JSON.parse(text) : {};
    return c && typeof c === "object" ? (c as Cursor) : {};
  } catch {
    return {};
  }
}

/** Everything that arrived since the last look, headers only, in every folder where an answer can be. */
export const imapChanges = (account: EmailAccount, since: Date): Promise<MailChanges> =>
  inMailbox(account, async (client) => {
    const before = readCursor(account.syncCursor);
    const cursor: Cursor = {};
    const found: Meta[] = [];
    for (const folder of toRead(await foldersOf(client, true))) {
      const [validity, next] = before[folder.path] ?? [];
      if (validity && next) cursor[folder.path] = [validity, next];
      if (validity && next && folder.validity === validity && folder.next !== undefined && folder.next <= next) continue; // nothing new
      await inFolder(
        client,
        folder.path,
        async () => {
          if (!client.mailbox) return;
          const now = client.mailbox.uidValidity.toString();
          const goOn = now === validity && next ? next : null;
          const upTo = client.mailbox.uidNext || 1;
          // The server only knows days, and its own time zone: a day too many, and the rest is ours to sort out
          const range = goOn ? (client.mailbox.exists ? `${goOn}:*` : "") : await search(client, { since: new Date(since.getTime() - DAY) });
          const { metas, highest } = await readMetas(client, account, folder, range);
          found.push(...(goOn ? metas : metas.filter((m) => m.receivedAt >= since)));
          cursor[folder.path] = [now, Math.max(upTo, highest + 1, goOn ?? 0)];
        },
        undefined,
      );
    }
    return { items: once(found.filter((m) => !m.own)).map(forOthers), cursor: JSON.stringify(cursor) };
  });

interface Part {
  part: string;
  type: string;
  /** Shown as part of the email, not hung onto it. */
  shown: boolean;
}
/** The pieces of an email, without looking into another email that hangs on it. */
function partsOf(node: MessageStructureObject): Part[] {
  const type = node.type.toLowerCase();
  const inside = type === "message/rfc822" ? [] : (node.childNodes ?? []).flatMap(partsOf);
  return [{ part: node.part ?? "1", type, shown: node.disposition?.toLowerCase() !== "attachment" }, ...inside];
}

async function readPart(client: ImapFlow, uid: number, part: Part): Promise<string> {
  const { content } = await client.download(String(uid), part.part, { uid: true, maxBytes: 4 * MAX_BODY });
  if (!content) return "";
  const pieces: Buffer[] = [];
  for await (const piece of content) pieces.push(Buffer.from(piece as Uint8Array));
  return Buffer.concat(pieces).toString("utf8");
}

async function bodyOf(client: ImapFlow, m: FetchMessageObject, isBounce: boolean): Promise<string> {
  const parts = m.bodyStructure ? partsOf(m.bodyStructure) : [];
  const plain = parts.filter((p) => p.type === "text/plain" && p.shown);
  if (isBounce) {
    // The reason and the failed address sit in a separate machine-readable part
    const texts: string[] = [];
    for (const p of parts.filter((x) => (x.type === "text/plain" && x.shown) || /^message\/(?:global-)?delivery-status$/.test(x.type)).slice(0, 5)) texts.push(await readPart(client, m.uid, p));
    if (texts.some((t) => t.trim())) return texts.join("\n\n");
  } else if (plain[0]) {
    const text = await readPart(client, m.uid, plain[0]);
    if (text.trim()) return text;
  }
  const html = parts.find((p) => p.type === "text/html" && p.shown);
  return html ? stripHtml(await readPart(client, m.uid, html)) : "";
}

/** One full message, or null when it has been deleted since. It may have been moved: then it's looked for. */
export const imapMessage = (account: EmailAccount, id: string): Promise<InboundMessage | null> =>
  inMailbox(account, async (client) => {
    const read = (folder: Folder, uid: number | null, validity?: string) =>
      inFolder(
        client,
        folder.path,
        async () => {
          const now = client.mailbox ? client.mailbox.uidValidity.toString() : "";
          if (validity && validity !== now) return null;
          const at = uid ?? (await search(client, byId(client, id))).at(-1);
          const m = at ? await client.fetchOne(String(at), { ...WANTED, bodyStructure: true }, { uid: true }) : false;
          if (!m) return null;
          const meta = metaOf(m, folder, now, account.email);
          if (meta.providerMessageId !== id) return null;
          return { ...forOthers(meta), body: (await bodyOf(client, m, meta.isBounce)).slice(0, MAX_BODY), failedRecipients: meta.failed };
        },
        null,
      );
    const folders = toRead(await foldersOf(client));
    const seen = places.get(account.id)?.get(id);
    const there = seen && folders.find((f) => f.path === seen.path);
    const found = there && (await read(there, seen.uid, seen.validity));
    if (found) return found;
    if (id.startsWith("uid:")) return null; // without a name of its own there's nothing to look for
    for (const folder of folders) {
      const m = await read(folder, null);
      if (m) return m;
    }
    return null;
  });

/** What others wrote in one conversation: whatever names the email it began with. */
export const imapThread = (account: EmailAccount, threadId: string): Promise<InboundMeta[]> =>
  inMailbox(account, async (client) => {
    const folders = toRead(await foldersOf(client));
    // Gmail numbers its conversations itself, and only searches the headers it wants to
    let conversation: string | undefined;
    if (isGmail(client)) {
      for (const folder of folders) {
        conversation ??= await inFolder(
          client,
          folder.path,
          async () => {
            const [uid] = await search(client, byId(client, threadId));
            const m = uid ? await client.fetchOne(String(uid), { uid: true, threadId: true }, { uid: true }) : false;
            return m ? m.threadId : undefined;
          },
          undefined,
        );
      }
      if (!conversation) return [];
    }
    const query: SearchObject = conversation ? { threadId: conversation } : { or: [{ header: { references: threadId } }, { header: { "in-reply-to": threadId } }] };
    const found: Meta[] = [];
    for (const folder of folders) found.push(...(await inFolder(client, folder.path, async () => (await readMetas(client, account, folder, await search(client, query))).metas, [])));
    return once(found.filter((m) => !m.own)).map(forOthers);
  });

/** Where did the test email with this word in its subject land? */
export const imapPlacement = (account: EmailAccount, token: string): Promise<"inbox" | "spam" | "missing"> =>
  inMailbox(account, async (client) => {
    const folders = toRead(await foldersOf(client)).filter((f) => f.role !== "\\Trash");
    for (const folder of folders.toSorted((a, b) => Number(b.role === "\\Junk") - Number(a.role === "\\Junk"))) {
      const hit = await inFolder(client, folder.path, async () => (await search(client, { subject: token, since: new Date(Date.now() - 3 * DAY) })).length > 0, false);
      if (hit) return folder.role === "\\Junk" ? "spam" : "inbox";
    }
    return "missing";
  });

// ---------------------------------------------------------------- Sending
type Step = <T>(run: (done: (error?: Error | null, result?: T) => void) => void) => Promise<T>;

/** Log in to the sending server, do one thing there, and leave. */
async function atSmtp<T>({ server, password }: Login, work: (smtp: SMTPConnection, step: Step) => Promise<T>): Promise<T> {
  const { host, port } = server.smtp;
  assertOnline(host);
  const smtp = new SMTPConnection({
    host,
    port,
    secure: direct(port),
    requireTLS: !direct(port),
    // The server passes this on to whoever gets the email, so it isn't the name of this computer
    name: "[127.0.0.1]",
    tls: { ...trusted },
    connectionTimeout: 20 * SECOND,
    greetingTimeout: 15 * SECOND,
    dnsTimeout: 15 * SECOND,
    socketTimeout: 90 * SECOND,
  });
  const broken = new Promise<never>((_, reject) => {
    smtp.on("error", reject);
    smtp.once("end", () => reject(new Error("The connection was closed")));
  });
  broken.catch(() => undefined);
  const step: Step = <R>(run: Parameters<Step>[0]) => Promise.race([broken, new Promise<R>((resolve, reject) => run((error, result) => (error ? reject(error) : resolve(result as R))))]);
  try {
    await step((done) => smtp.connect(done));
    await step((done) => smtp.login({ user: server.user, pass: password }, done));
    const result = await work(smtp, step);
    smtp.quit();
    return result;
  } catch (e) {
    smtp.close();
    throw e;
  }
}

export async function imapSend(account: EmailAccount, email: OutgoingEmail, opts: SendOptions): Promise<SendResult> {
  const login = loginOf(account);
  const { host } = login.server.smtp;
  const messageId = email.messageId ?? newMessageId(account.email.split("@")[1]);
  const mime = Buffer.from(buildMime({ ...email, messageId }), "utf8");
  // Nobody touches this before the server has said that it's ready for the email. From then on it may be out
  let given = false;
  const letter = Readable.from(
    (function* () {
      given = true;
      yield mime;
    })(),
  );
  try {
    await atSmtp(login, (smtp, step) => step((done) => smtp.send({ from: account.email, to: [email.to], size: mime.length }, letter, done)));
  } catch (e) {
    throw smtpError(e, host, { given });
  }
  // It left. Nothing from here on may say otherwise
  const copy = await copyOf(account, { trackingId: email.headers?.["X-Miso-Id"] ?? "", to: email.to, rfcMessageId: messageId, providerDraftId: null }, mime).catch((e) => {
    logger.warn("an email was sent, but its copy in the Sent folder couldn't be checked", { account: account.id, error: String(e) });
    return null;
  });
  const id = copy?.rfcMessageId ?? messageId;
  return { providerMessageId: id, threadId: opts.threadId ?? id, rfcMessageId: id, sentAt: copy?.sentAt };
}

const sentFolder = async (client: ImapFlow) => (await foldersOf(client)).find((f) => f.role === "\\Sent") ?? null;

/** By its Message-ID, or by our own mark in case the server gave it another one. */
const findCopy = (client: ImapFlow, account: EmailAccount, sent: Folder, q: SentQuery): Promise<SendResult | null> =>
  inFolder(
    client,
    sent.path,
    async () => {
      const result = (m: Meta): SendResult => ({ providerMessageId: m.providerMessageId, threadId: m.threadId, rfcMessageId: m.rfcMessageId, sentAt: m.receivedAt });
      const named = q.rfcMessageId ? await search(client, byId(client, q.rfcMessageId)) : [];
      if (named.length) return result((await readMetas(client, account, sent, named.slice(-1))).metas[0]);
      if (!q.trackingId) return null;
      const lately = await search(client, { to: q.to, since: new Date(Date.now() - 7 * DAY) });
      const ours = (await readMetas(client, account, sent, lately.slice(-50))).metas.find((m) => m.trackingId === q.trackingId);
      return ours ? result(ours) : null;
    },
    null,
  );

/** Google always keeps a copy. With everybody else it's what happened to the last email. */
const keepsCopy = (client: ImapFlow, account: EmailAccount) => isGmail(client) || account.server?.keepsCopy;
async function noteCopy(account: EmailAccount, keeps: boolean) {
  if (!account.server || account.server.keepsCopy === keeps) return;
  account.server = { ...account.server, keepsCopy: keeps };
  await db.update(schema.emailAccounts).set({ server: account.server }).where(eq(schema.emailAccounts.id, account.id));
}

/** The copy in the Sent folder. Most providers put it there; where nobody does, Miso adds it, as every mail app does. */
const copyOf = (account: EmailAccount, q: SentQuery, mime: Buffer): Promise<SendResult | null> =>
  inMailbox(
    account,
    async (client) => {
      const sent = await sentFolder(client);
      if (!sent) return null;
      for (const wait of keepsCopy(client, account) === false ? [0] : [300, 1200, 2500]) {
        await sleep(wait);
        const copy = await findCopy(client, account, sent, q);
        if (!copy) continue;
        await noteCopy(account, true);
        return copy;
      }
      if (isGmail(client)) return null;
      await client.append(sent.path, mime, ["\\Seen"], new Date());
      await noteCopy(account, false);
      return null;
    },
    false,
  );

/**
 * Looks in the Sent folder for an email we lost track of. Null = it isn't there, so it didn't leave. A server that
 * keeps no copies can't tell us that, and nothing is sent a second time on a guess.
 */
export const imapFindSent = (account: EmailAccount, q: SentQuery): Promise<SendResult | null> =>
  inMailbox(account, async (client) => {
    const sent = await sentFolder(client);
    const copy = sent && (await findCopy(client, account, sent, q));
    if (copy) return copy;
    if (!sent || !keepsCopy(client, account)) throw new ProviderError("Your mail provider keeps no copy of what Miso sends, so nobody can say if this left.", "unknown");
    return null;
  });

// ---------------------------------------------------------------- Connecting
/** Log in to both servers. Gives back what worked, or throws what's wrong in words for the person who typed it. */
export async function tryMailbox(email: string, password: string, server: MailServer): Promise<MailServer> {
  const enter = async (s: MailServer) => (await openImap({ email, password, server: s, isNew: true })).logout().catch(() => undefined);
  let works = server;
  try {
    await enter(server);
  } catch (e) {
    // Apple wants the part before the @ for reading, and the whole address for sending
    const short = server.user.split("@")[0];
    if (!(e instanceof ProviderError && e.kind === "auth") || !server.imap.host.endsWith(".mail.me.com") || short === server.user) throw e;
    works = { ...server, imap: { ...server.imap, user: short } };
    await enter(works);
  }
  try {
    await atSmtp({ email, password, server: works }, async () => undefined);
  } catch (e) {
    throw smtpError(e, works.smtp.host, { isNew: true });
  }
  return works;
}
