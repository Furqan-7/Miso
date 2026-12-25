import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import type { AddressInfo, Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type Server, type TLSSocket } from "node:tls";
import { SMTPServer } from "smtp-server";

/**
 * A mail server for tests: it really speaks IMAP and SMTP over TLS, and keeps its mailbox in memory. As
 * `gmail` it has Google's one folder for everything, with labels and numbered conversations. What the tests
 * expect of it was checked against a real server (Dovecot).
 */

/** A certificate that nobody but the tests trusts, made anew each time. */
function certificate() {
  const dir = mkdtempSync(join(tmpdir(), "miso-mail-"));
  const [key, cert] = [join(dir, "key.pem"), join(dir, "cert.pem")];
  execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", key, "-out", cert, "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1"], { stdio: "ignore" });
  return { key: readFileSync(key), cert: readFileSync(cert) };
}
export const tls = certificate();

export interface Stored {
  uid: number;
  raw: string;
  flags: string[];
  at: Date;
  labels: string[];
  thread: string;
}
export interface Folder {
  path: string;
  role?: string;
  validity: number;
  next: number;
  mails: Stored[];
}

// ---------------------------------------------------------------- MIME
interface Part {
  headers: { name: string; value: string }[];
  raw: string;
  head: string;
  body: string;
  type: string;
  params: Record<string, string>;
  parts: Part[];
}
const value = (p: Part, name: string) => p.headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";
function parse(raw: string): Part {
  const cut = raw.indexOf("\r\n\r\n");
  const head = cut < 0 ? raw : raw.slice(0, cut + 4);
  const body = cut < 0 ? "" : raw.slice(cut + 4);
  const headers = head
    .replace(/\r\n[ \t]+/g, " ")
    .split("\r\n")
    .filter((l) => l.includes(":"))
    .map((l) => ({ name: l.slice(0, l.indexOf(":")).trim(), value: l.slice(l.indexOf(":") + 1).trim() }));
  const part: Part = { headers, raw, head, body, type: "text/plain", params: {}, parts: [] };
  const [type, ...rest] = value(part, "Content-Type").split(";");
  part.type = type.trim().toLowerCase() || "text/plain";
  for (const p of rest) {
    const [k, ...v] = p.split("=");
    if (v.length) part.params[k.trim().toLowerCase()] = v.join("=").trim().replace(/^"|"$/g, "");
  }
  if (part.type.startsWith("multipart/")) {
    const pieces = `\r\n${body}`.split(`\r\n--${part.params.boundary}`).slice(1, -1);
    part.parts = pieces.map((p) => parse(p.replace(/^[ \t]*\r\n/, "")));
  } else if (part.type === "message/rfc822") part.parts = [parse(body)];
  return part;
}

const q = (s: string) => (s ? `"${s.replace(/[\\"]/g, "\\$&")}"` : "NIL");
function addresses(raw: string): string {
  if (!raw) return "NIL";
  const one = (a: string) => {
    const m = a.trim().match(/^(.*?)\s*<([^<>]*)>$/);
    const [box, host] = (m ? m[2] : a.trim()).split("@");
    return `(${q((m?.[1] ?? "").replace(/^"|"$/g, ""))} NIL ${q(box)} ${q(host ?? "")})`;
  };
  return `(${raw.split(/,(?=[^"]*(?:"[^"]*"[^"]*)*$)/).map(one).join("")})`;
}
const envelope = (p: Part) => {
  const from = addresses(value(p, "From"));
  return `(${[q(value(p, "Date")), q(value(p, "Subject")), from, from, from, addresses(value(p, "To")), "NIL", "NIL", q(value(p, "In-Reply-To")), q(value(p, "Message-ID"))].join(" ")})`;
};
function structure(p: Part): string {
  const params = Object.entries(p.params);
  const list = params.length ? `(${params.map(([k, v]) => `${q(k)} ${q(v)}`).join(" ")})` : "NIL";
  if (p.type.startsWith("multipart/")) return `(${p.parts.map(structure).join("")} ${q(p.type.split("/")[1])} ${list} NIL NIL NIL)`;
  const [main, sub] = p.type.split("/");
  const [kind, name] = value(p, "Content-Disposition").split(";");
  const disposition = kind ? `(${q(kind.trim())} ${name ? `("filename" ${q(name.split("=")[1]?.trim().replace(/"/g, "") ?? "")})` : "NIL"})` : "NIL";
  const basics = `${q(main)} ${q(sub)} ${list} ${q(value(p, "Content-ID"))} NIL ${q(value(p, "Content-Transfer-Encoding") || "7bit")} ${Buffer.byteLength(p.body)}`;
  const rows = p.body.split("\r\n").length - 1;
  if (p.type === "message/rfc822") return `(${basics} ${envelope(p.parts[0])} ${structure(p.parts[0])} ${rows} NIL ${disposition} NIL NIL)`;
  return `(${basics}${main === "text" ? ` ${rows}` : ""} NIL ${disposition} NIL NIL)`;
}
/** What "BODY[1.2.MIME]" and the like stand for. */
function section(root: Part, name: string): string {
  if (!name) return root.raw;
  const fields = name.match(/^HEADER\.FIELDS \((.*)\)$/i);
  if (fields) {
    const wanted = fields[1].toLowerCase().replace(/"/g, "").split(" ");
    const lines = root.head.split(/\r\n(?![ \t])/).filter((l) => wanted.includes(l.slice(0, l.indexOf(":")).toLowerCase()));
    return `${lines.map((l) => `${l}\r\n`).join("")}\r\n`;
  }
  if (/^HEADER$/i.test(name)) return root.head;
  if (/^TEXT$/i.test(name)) return root.body;
  let p: Part | undefined = root;
  const steps = name.split(".");
  const mime = /^MIME$/i.test(steps.at(-1)!) && steps.pop();
  for (const n of steps.map(Number)) {
    if (p?.type === "message/rfc822") p = p.parts[0];
    p = p?.parts.length ? p.parts[n - 1] : n === 1 ? p : undefined;
  }
  return p ? (mime ? p.head : p.body) : "";
}

// ---------------------------------------------------------------- Reading commands
type Token = string | Token[];
/** Words, "quoted" ones, (lists), and pieces that came as a literal. BODY[…] stays one word. */
function tokens(text: string, literals: string[]): Token[] {
  const stack: Token[][] = [[]];
  const re = /\s+|\(|\)|"((?:[^"\\]|\\.)*)"|\u0000(\d+)\u0000|((?:[^\s()"[\]\u0000]|\[[^\]]*\])+)/gy;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[0] === "(") stack.push([]);
    else if (m[0] === ")") {
      const done = stack.pop()!;
      stack.at(-1)!.push(done);
    } else if (m[1] !== undefined) stack.at(-1)!.push(m[1].replace(/\\(.)/g, "$1"));
    else if (m[2] !== undefined) stack.at(-1)!.push(literals[Number(m[2])]);
    else if (m[3] !== undefined) stack.at(-1)!.push(m[3]);
  }
  return stack[0];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
const two = (n: number) => String(n).padStart(2, "0");
const internalDate = (d: Date) => `"${two(d.getUTCDate())}-${MONTHS[d.getUTCMonth()]}-${d.getUTCFullYear()} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())} +0000"`;
const decoded = (s: string) => s.replace(/=\?utf-8\?b\?([^?]*)\?=\s*/gi, (_, b: string) => Buffer.from(b, "base64").toString("utf8"));

/** Reads one search key off the list and says which messages fit. */
function key(words: Token[], folder: Folder): (m: Stored, i: number) => boolean {
  const word = words.shift();
  if (Array.isArray(word)) {
    const inner = [...word];
    const all: ReturnType<typeof key>[] = [];
    while (inner.length) all.push(key(inner, folder));
    return (m, i) => all.every((f) => f(m, i));
  }
  const next = () => String(words.shift());
  const has = (name: string, text: string) => (m: Stored) => decoded(value(parse(m.raw), name)).toLowerCase().includes(text.toLowerCase());
  switch (word?.toUpperCase()) {
    case "ALL":
      return () => true;
    case "SINCE": {
      const [d, mon, y] = next().split("-");
      const from = Date.UTC(Number(y), MONTHS.indexOf(mon), Number(d));
      return (m) => day(m.at) >= from;
    }
    case "SUBJECT":
      return has("Subject", next());
    case "TO":
      return has("To", next());
    case "HEADER":
      return has(next(), next());
    case "OR": {
      const [a, b] = [key(words, folder), key(words, folder)];
      return (m, i) => a(m, i) || b(m, i);
    }
    case "X-GM-THRID": {
      const id = next();
      return (m) => m.thread === id;
    }
    case "X-GM-RAW": {
      const id = next().match(/^rfc822msgid:(.+)$/)?.[1];
      return (m) => Boolean(id) && value(parse(m.raw), "Message-ID") === `<${id}>`;
    }
    default:
      throw new Error(`the pretend mail server can't search for ${String(word)}`);
  }
}

function inRange(set: string, folder: Folder, byUid: boolean): Stored[] {
  const top = byUid ? (folder.mails.at(-1)?.uid ?? 0) : folder.mails.length;
  const ranges = set.split(",").map((r) => {
    const [a, b = a] = r.split(":").map((x) => (x === "*" ? top : Number(x)));
    return [Math.min(a, b), Math.max(a, b)];
  });
  return folder.mails.filter((m, i) => ranges.some(([a, b]) => (byUid ? m.uid : i + 1) >= a && (byUid ? m.uid : i + 1) <= b));
}

// ---------------------------------------------------------------- The server
export class MailServerStub {
  folders: Folder[] = [];
  password = "abcd efgh ijkl mnop".replace(/ /g, "");
  /** Does the server file what it sends in the Sent folder by itself? */
  copies = true;
  /** What to do with the next email over SMTP instead of taking it. */
  smtpTrouble: ((step: "login" | "rcpt" | "data", socket?: Socket) => { code: number; text: string } | "cut" | null) | null = null;
  /** The next answer to this IMAP command. "cut" = the line breaks. */
  imapTrouble: { command: string; answer: string | "cut" }[] = [];
  /** Every command that came in, without its number. */
  commands: string[] = [];
  logins = 0;
  accepted: { from: string; to: string[]; raw: string }[] = [];
  private sockets = new Set<TLSSocket>();
  private imap!: Server;
  private smtp!: SMTPServer;
  private threads = 1000;

  constructor(
    readonly email: string,
    readonly gmail = false,
  ) {
    const folder = (path: string, role?: string): Folder => ({ path, role, validity: 7, next: 1, mails: [] });
    this.folders = gmail
      ? [folder("INBOX"), folder("Work"), folder("[Gmail]/All Mail", "\\All"), folder("[Gmail]/Sent Mail", "\\Sent"), folder("[Gmail]/Drafts", "\\Drafts"), folder("[Gmail]/Spam", "\\Junk"), folder("[Gmail]/Trash", "\\Trash")]
      : [folder("INBOX"), folder("Archive", "\\Archive"), folder("Sent", "\\Sent"), folder("Drafts", "\\Drafts"), folder("Junk", "\\Junk"), folder("Trash", "\\Trash")];
  }

  async start() {
    this.imap = createServer({ ...tls }, (s) => this.talk(s));
    this.imap.on("tlsClientError", () => undefined);
    await new Promise<void>((r) => this.imap.listen(0, "127.0.0.1", r));
    this.smtp = new SMTPServer({
      ...tls,
      secure: true,
      disabledCommands: ["STARTTLS"],
      onAuth: (auth, _s, done) => {
        const t = this.smtpTrouble?.("login");
        if (t && t !== "cut") return done(Object.assign(new Error(t.text), { responseCode: t.code }));
        if (auth.username === this.email && auth.password === this.password) return done(null, { user: this.email });
        done(Object.assign(new Error("5.7.8 Username and Password not accepted"), { responseCode: 535 }));
      },
      onRcptTo: (_a, _s, done) => {
        const t = this.smtpTrouble?.("rcpt");
        done(t && t !== "cut" ? Object.assign(new Error(t.text), { responseCode: t.code }) : undefined);
      },
      onData: (stream, session, done) => {
        const pieces: Buffer[] = [];
        stream.on("data", (b: Buffer) => pieces.push(b));
        stream.on("end", () => {
          const raw = Buffer.concat(pieces).toString("utf8");
          const t = this.smtpTrouble?.("data");
          if (t && t !== "cut") return done(Object.assign(new Error(t.text), { responseCode: t.code }));
          this.accepted.push({ from: session.envelope.mailFrom ? session.envelope.mailFrom.address : "", to: session.envelope.rcptTo.map((r) => r.address), raw });
          if (this.copies) this.keep(raw);
          if (t === "cut") return this.cutSmtp();
          done(null, "OK: queued");
        });
      },
    });
    this.smtp.on("error", () => undefined);
    await new Promise<void>((r) => this.smtp.listen(0, "127.0.0.1", r));
  }
  private cutSmtp() {
    for (const c of (this.smtp as unknown as { connections: Set<{ _socket: Socket }> }).connections) c._socket.destroy();
  }
  async stop() {
    for (const s of this.sockets) s.destroy();
    await Promise.all([new Promise((r) => this.imap.close(r)), new Promise<void>((r) => this.smtp.close(() => r()))]);
  }
  get server() {
    const port = (s: { address(): unknown }) => (s.address() as AddressInfo).port;
    return { user: this.email, imap: { host: "localhost", port: port(this.imap) }, smtp: { host: "localhost", port: port(this.smtp.server) } };
  }
  /** Break every connection, as when a laptop sleeps. */
  hangUp() {
    for (const s of this.sockets) s.destroy();
  }

  folder(which: string): Folder {
    const f = this.folders.find((x) => x.path === which || x.role === `\\${which}`);
    if (!f) throw new Error(`no folder ${which}`);
    return f;
  }
  private put(f: Folder, raw: string, at: Date, thread: string, labels: string[], flags: string[] = []): Stored {
    const m = { uid: f.next++, raw, flags, at, labels, thread };
    f.mails.push(m);
    return m;
  }
  private threadOf(raw: string): string {
    const p = parse(raw);
    const ids: string[] = `${value(p, "References")} ${value(p, "In-Reply-To")}`.match(/<[^<>\s]+>/g) ?? [];
    return this.folders.flatMap((f) => f.mails).find((m) => ids.includes(value(parse(m.raw), "Message-ID")))?.thread ?? String(++this.threads);
  }
  /** An email arrives. At Google it's in the one big folder too, unless it's spam or in the bin. */
  deliver(raw: string, o: { folder?: string; at?: Date } = {}): Stored {
    const f = this.folder(o.folder ?? "INBOX");
    const [at, thread] = [o.at ?? new Date(), this.threadOf(raw)];
    const m = this.put(f, raw, at, thread, []);
    if (this.gmail && !["\\Junk", "\\Trash", "\\All"].includes(f.role ?? "")) this.put(this.folder("All"), raw, at, thread, f.path === "INBOX" ? ["\\Inbox"] : [f.path]);
    return m;
  }
  /** The copy in the Sent folder. */
  keep(raw: string, at = new Date()) {
    const thread = this.threadOf(raw);
    this.put(this.folder("Sent"), raw, at, thread, [], ["\\Seen"]);
    if (this.gmail) this.put(this.folder("All"), raw, at, thread, ["\\Sent"], ["\\Seen"]);
  }
  move(m: Stored, from: string, to: string) {
    const f = this.folder(from);
    f.mails = f.mails.filter((x) => x !== m);
    return this.put(this.folder(to), m.raw, m.at, m.thread, m.labels, m.flags);
  }

  private talk(socket: TLSSocket) {
    this.sockets.add(socket);
    socket.setNoDelay(true);
    socket.on("close", () => this.sockets.delete(socket));
    socket.on("error", () => undefined);
    const say = (s: string) => void (socket.writable && socket.write(`${s}\r\n`));
    const capabilities = `IMAP4rev1 LITERAL+ SASL-IR AUTH=PLAIN ID NAMESPACE UIDPLUS SPECIAL-USE${this.gmail ? " X-GM-EXT-1" : ""}`;
    let open: Folder | null = null;
    let signedIn = false;
    let buffer = Buffer.alloc(0);
    let line = "";
    let literals: string[] = [];
    let missing = -1;
    let plain = null as string | null;
    say(`* OK [CAPABILITY ${capabilities}] ready`);

    const login = (tag: string, user: string, password: string) => {
      this.logins++;
      signedIn = user === this.email && password === this.password;
      say(signedIn ? `${tag} OK [CAPABILITY ${capabilities}] Logged in` : `${tag} NO [AUTHENTICATIONFAILED] Invalid credentials (Failure)`);
    };
    const authPlain = (tag: string, b64: string) => {
      const [, user, password] = Buffer.from(b64, "base64").toString("utf8").split("\u0000");
      login(tag, user, password);
    };

    const run = (text: string) => {
      if (plain !== null) {
        const tag = plain;
        plain = null;
        return authPlain(tag, text);
      }
      const [tag, first, ...rest] = tokens(text, literals);
      const byUid = String(first).toUpperCase() === "UID";
      const command = String(byUid ? rest.shift() : first).toUpperCase();
      const secret = command === "LOGIN" || command === "AUTHENTICATE";
      this.commands.push(`${byUid ? "UID " : ""}${command}${secret ? "" : ` ${JSON.stringify(rest)}`}`);
      const trouble = this.imapTrouble.findIndex((t) => t.command === command);
      if (trouble >= 0) {
        const [{ answer }] = this.imapTrouble.splice(trouble, 1);
        return answer === "cut" ? void socket.destroy() : say(`${String(tag)} ${answer}`);
      }
      const ok = (what = "done") => say(`${String(tag)} OK ${what}`);
      const no = (what: string) => say(`${String(tag)} NO ${what}`);
      if (command === "CAPABILITY") return say(`* CAPABILITY ${capabilities}`), ok();
      if (command === "ID") return say('* ID ("name" "test")'), ok();
      if (command === "NOOP") return ok();
      if (command === "LOGOUT") return say("* BYE"), ok(), void socket.end();
      if (command === "LOGIN") return login(String(tag), String(rest[0]), String(rest[1]));
      if (command === "AUTHENTICATE") {
        if (rest[1]) return authPlain(String(tag), String(rest[1]));
        plain = String(tag);
        return say("+ ");
      }
      if (!signedIn) return no("log in first");
      if (command === "NAMESPACE") return say('* NAMESPACE (("" "/")) NIL NIL'), ok();
      if (command === "LIST" || command === "LSUB") {
        if (!rest[1]) return say(`* ${command} (\\Noselect) "/" ""`), ok();
        if (this.gmail && command === "LIST") say('* LIST (\\HasChildren \\Noselect) "/" "[Gmail]"');
        for (const f of this.folders) say(`* ${command} (\\HasNoChildren${f.role && command === "LIST" ? ` ${f.role}` : ""}) "/" "${f.path}"`);
        return ok();
      }
      const find = (path: Token) => this.folders.find((f) => f.path === path || (String(path).toUpperCase() === "INBOX" && f.path === "INBOX"));
      if (command === "STATUS") {
        const f = find(rest[0]);
        if (!f) return no("[NONEXISTENT] no such folder");
        const all: Record<string, number> = { MESSAGES: f.mails.length, UIDNEXT: f.next, UIDVALIDITY: f.validity, RECENT: 0, UNSEEN: 0 };
        return say(`* STATUS "${f.path}" (${(rest[1] as string[]).map((k) => `${k} ${all[k.toUpperCase()]}`).join(" ")})`), ok();
      }
      if (command === "SELECT" || command === "EXAMINE") {
        open = find(rest[0]) ?? null;
        if (!open) return no("[NONEXISTENT] no such folder");
        say("* FLAGS (\\Seen \\Draft)");
        say(`* ${open.mails.length} EXISTS`);
        say("* 0 RECENT");
        say(`* OK [UIDVALIDITY ${open.validity}] ok`);
        say(`* OK [UIDNEXT ${open.next}] ok`);
        return ok(command === "EXAMINE" ? "[READ-ONLY] open" : "[READ-WRITE] open");
      }
      if (command === "CLOSE" || command === "UNSELECT") {
        open = null;
        return ok();
      }
      if (command === "APPEND") {
        const f = find(rest[0]);
        if (!f) return no("[TRYCREATE] no such folder");
        const m = this.put(f, String(rest.at(-1)), new Date(), String(++this.threads), [], rest.find((x) => Array.isArray(x)) as string[] | undefined);
        return ok(`[APPENDUID ${f.validity} ${m.uid}] kept`);
      }
      if (!open) return no("open a folder first");
      const folder: Folder = open;
      if (command === "SEARCH") {
        const words = String(rest[0]).toUpperCase() === "CHARSET" ? rest.slice(2) : [...rest];
        const fits: ReturnType<typeof key>[] = [];
        while (words.length) fits.push(key(words, folder));
        const hits = folder.mails.flatMap((m, i) => (fits.every((f) => f(m, i)) ? [byUid ? m.uid : i + 1] : []));
        return say(`* SEARCH${hits.map((h) => ` ${h}`).join("")}`), ok();
      }
      if (command === "FETCH") {
        const items = (Array.isArray(rest[1]) ? rest[1] : rest.slice(1)).flat() as Token[];
        for (const m of inRange(String(rest[0]), folder, byUid)) {
          const p = parse(m.raw);
          const out: string[] = byUid ? [`UID ${m.uid}`] : [];
          for (const raw of items) {
            const item = String(raw);
            const name = item.toUpperCase();
            const body = item.match(/^BODY(?:\.PEEK)?\[(.*)\](?:<(\d+)\.(\d+)>)?$/i);
            if (body) {
              const all = Buffer.from(section(p, body[1]), "utf8");
              const piece = body[2] ? all.subarray(Number(body[2]), Number(body[2]) + Number(body[3])) : all;
              out.push(`BODY[${body[1]}]${body[2] ? `<${body[2]}>` : ""} {${piece.length}}\r\n${piece.toString("utf8")}`);
            } else if (name === "UID") {
              if (!byUid) out.push(`UID ${m.uid}`);
            } else if (name === "FLAGS") out.push(`FLAGS (${m.flags.join(" ")})`);
            else if (name === "INTERNALDATE") out.push(`INTERNALDATE ${internalDate(m.at)}`);
            else if (name === "ENVELOPE") out.push(`ENVELOPE ${envelope(p)}`);
            else if (name === "BODYSTRUCTURE") out.push(`BODYSTRUCTURE ${structure(p)}`);
            else if (name === "RFC822.SIZE") out.push(`RFC822.SIZE ${Buffer.byteLength(m.raw)}`);
            else if (name === "X-GM-LABELS") out.push(`X-GM-LABELS (${m.labels.map((l) => (l.startsWith("\\") ? `"\\${l}"` : `"${l}"`)).join(" ")})`);
            else if (name === "X-GM-THRID") out.push(`X-GM-THRID ${m.thread}`);
            else if (name === "X-GM-MSGID") out.push(`X-GM-MSGID ${m.uid}${folder.validity}`);
            else throw new Error(`the pretend mail server doesn't know ${item}`);
          }
          say(`* ${folder.mails.indexOf(m) + 1} FETCH (${out.join(" ")})`);
        }
        return ok();
      }
      say(`${String(tag)} BAD unknown command ${command}`);
    };

    socket.on("data", (data: Buffer) => {
      buffer = Buffer.concat([buffer, data]);
      for (;;) {
        if (missing >= 0) {
          if (buffer.length < missing) return;
          literals.push(buffer.subarray(0, missing).toString("utf8"));
          line += `\u0000${literals.length - 1}\u0000`;
          buffer = buffer.subarray(missing);
          missing = -1;
        }
        const end = buffer.indexOf("\r\n");
        if (end < 0) return;
        const text = buffer.subarray(0, end).toString("utf8");
        buffer = buffer.subarray(end + 2);
        const literal = text.match(/\{(\d+)(\+?)\}$/);
        if (literal) {
          line += text.slice(0, literal.index);
          missing = Number(literal[1]);
          if (!literal[2]) say("+ go on");
          continue;
        }
        const whole = line + text;
        line = "";
        try {
          run(whole);
        } catch (e) {
          say(`${whole.split(" ")[0]} BAD ${e instanceof Error ? e.message : String(e)}`);
        }
        literals = [];
      }
    });
  }
}

/** An email as it arrives from somebody else. */
export function letter(o: { from: string; to: string; subject: string; text?: string; id?: string; inReplyTo?: string; references?: string; headers?: Record<string, string>; body?: string }): string {
  const headers = {
    Date: new Date().toUTCString(),
    From: o.from,
    To: o.to,
    Subject: o.subject,
    ...(o.id ? { "Message-ID": o.id } : {}),
    ...(o.inReplyTo ? { "In-Reply-To": o.inReplyTo } : {}),
    ...(o.references ? { References: o.references } : {}),
    "MIME-Version": "1.0",
    ...(o.body ? {} : { "Content-Type": "text/plain; charset=utf-8" }),
    ...o.headers,
  };
  return `${Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join("")}\r\n${o.body ?? `${o.text ?? ""}\r\n`}`;
}
