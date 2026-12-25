import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, pool, schema } from "db";
import { createApp } from "../src/app";
import { config } from "../src/config";
import { decrypt } from "../src/lib/crypto";
import { stripQuoted } from "shared";
import { dispatchDue, recoverStuck } from "../src/services/dispatch";
import { closeMailboxes, directPorts, trusted } from "../src/services/mail/imap";
import { syncMailbox, trySync } from "../src/services/sync";
import { signInKey } from "../src/services/mail/signInKeys";
import { letter, MailServerStub, tls } from "./imapServer";
import { mail } from "./mailServer";
import { account, after, approved, campaign, connect, HOUR, message, MINUTE, newUser, NO_GAP, notices, person, quiet, until, workday, type TestUser } from "./helpers";

vi.mock("../src/lib/http", async (orig) => ({ ...(await orig<object>()), httpFetch: (await import("./mailServer")).fakeFetch }));

const app = createApp();
const now = workday();
const PASSWORD = "abcd efgh ijkl mnop";
const servers: MailServerStub[] = [];

/** Somebody with Miso on their own computer. */
async function atHome(): Promise<TestUser> {
  Object.assign(config, { MISO_EDITION: "cloud" });
  const u = await newUser(app);
  await db.update(schema.users).set({ plan: "local" }).where(eq(schema.users.id, u.id));
  Object.assign(config, { MISO_EDITION: "local" });
  return u;
}
let n = 0;
async function serverFor(o: { gmail?: boolean; copies?: boolean } = {}): Promise<MailServerStub> {
  const s = new MailServerStub(`asha${++n}.${Date.now().toString(36)}@example.com`, o.gmail);
  s.copies = o.copies ?? true;
  await s.start();
  servers.push(s);
  directPorts.add(s.server.imap.port).add(s.server.smtp.port);
  return s;
}
async function connected(o: { gmail?: boolean; copies?: boolean } = {}) {
  const user = await atHome();
  const server = await serverFor(o);
  const res = await user.agent.post("/api/mailboxes/password").send({ email: server.email, password: PASSWORD.replace(/ /g, ""), server: { imap: server.server.imap, smtp: server.server.smtp } });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const id = res.body.account.id as string;
  await db.update(schema.emailAccounts).set({ warmupEnabled: false, dailyLimit: 50 }).where(eq(schema.emailAccounts.id, id));
  await until(async () => (await account(id)).lastSyncedAt); // the first look happens on its own
  return { user, server, id, box: () => account(id) };
}
const send = (at = now) => dispatchDue(at, NO_GAP);
const repliesOf = (u: TestUser) => db.select().from(schema.replies).where(eq(schema.replies.userId, u.id));

beforeAll(() => Object.assign(trusted, { ca: tls.cert }));
beforeEach(quiet);
afterEach(() => {
  Object.assign(config, { MISO_EDITION: "cloud" });
});
afterAll(async () => {
  closeMailboxes();
  await Promise.all(servers.map((s) => s.stop()));
  await pool.end();
});

describe("connecting with an app password", () => {
  it("logs in to both servers first, keeps the password encrypted and never gives it back", async () => {
    const { user, server, box } = await connected();
    const a = await box();
    expect(a).toMatchObject({ provider: "imap", email: server.email, status: "active", server: { ...server.server, user: server.email } });
    expect(a.accessToken).not.toContain("abcd");
    expect(decrypt(a.accessToken!)).toBe(server.password);
    const list = await user.agent.get("/api/mailboxes").expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(JSON.stringify(list.body)).not.toMatch(/abcd|accessToken/);
    expect(list.body.ownKeys.google).toEqual({ id: null, returnTo: `${config.API_URL}/api/oauth/google/callback` });
  });

  it("says what's wrong, and keeps nothing", async () => {
    const user = await atHome();
    const server = await serverFor();
    const { imap, smtp } = server.server;
    const attempt = async (body: object) => {
      const r = await user.agent.post("/api/mailboxes/password").send({ email: server.email, password: server.password, server: { imap, smtp }, ...body });
      return [r.status, r.body.error as string];
    };
    expect(await attempt({ password: "wrong" })).toEqual([400, expect.stringMatching(/doesn't accept this password. It has to be an app password.*Invalid credentials/)]);
    expect(await attempt({ password: "" })).toEqual([400, expect.stringContaining("Paste the app password")]);
    expect(await attempt({ server: { imap: { ...imap, port: 1 }, smtp } })).toEqual([400, expect.stringContaining("localhost didn't answer")]);
    expect(await attempt({ server: { imap: { host: "imap.example.com/x", port: 993 }, smtp } })).toEqual([400, expect.stringContaining("Only the name of the server")]);
    server.smtpTrouble = (step) => (step === "login" ? { code: 535, text: "5.7.8 Not over SMTP" } : null);
    expect(await attempt({})).toEqual([400, expect.stringContaining("Not over SMTP")]);
    // Without a server typed in, only what we know. OFFLINE stops the tests from asking the real ones
    expect(await attempt({ email: "a@outlook.com", server: undefined })).toEqual([400, expect.stringContaining("Connect Outlook")]);
    expect(await attempt({ email: "a@proton.me", server: undefined })).toEqual([400, expect.stringContaining("Proton Mail doesn't let other programs in")]);
    expect(await attempt({ email: "a@gmail.com", server: undefined })).toEqual([400, expect.stringContaining("offline")]);
    expect(await attempt({ email: "a@company.example", server: undefined })).toEqual([400, expect.stringContaining("Type in its two mail servers")]);
    expect((await user.agent.get("/api/mailboxes")).body.items).toHaveLength(0);
  });

  it("never sends the password to a server that can't prove who it is", async () => {
    const user = await atHome();
    const server = await serverFor();
    Object.assign(trusted, { ca: undefined });
    try {
      const r = await user.agent.post("/api/mailboxes/password").send({ email: server.email, password: server.password, server: { imap: server.server.imap, smtp: server.server.smtp } });
      expect([r.status, r.body.error]).toEqual([400, expect.stringContaining("isn't safe, so Miso didn't log in")]);
      expect(server.logins).toBe(0);
    } finally {
      Object.assign(trusted, { ca: tls.cert });
    }
  });

  it("only exists on somebody's own computer", async () => {
    const u = await newUser(app);
    for (const [how, path] of [["post", "/find"], ["post", "/password"], ["put", "/sign-in/google"], ["delete", "/sign-in/google"]] as const) expect((await u.agent[how](`/api/mailboxes${path}`).send({ email: "a@gmail.com", password: "x" })).status, path).toBe(404);
    expect((await u.agent.get("/api/mailboxes")).body.ownKeys).toBeUndefined();
  });

  it("knows who runs an address", async () => {
    const user = await atHome();
    const find = async (email: string) => (await user.agent.post("/api/mailboxes/find").send({ email })).body;
    expect(await find("Asha@Gmail.com")).toMatchObject({ kind: "password", provider: "gmail", imap: { host: "imap.gmail.com", port: 993 } });
    expect(await find("asha@hotmail.co.uk")).toEqual({ kind: "microsoft" });
    expect(await find("asha@company.example")).toEqual({ kind: "unknown" });
  });

  it("a new password replaces the old one, and one address is connected one way", async () => {
    const { user, server, id, box } = await connected();
    server.password = "newone";
    server.hangUp();
    expect(await trySync(await box())).toBe(false);
    expect(await box()).toMatchObject({ status: "error", lastError: expect.stringContaining("Make a new one and connect the mailbox again") });
    expect((await notices(user)).map((x) => x.title)).toContain(`Reconnect ${server.email}`);
    const again = await user.agent.post("/api/mailboxes/password").send({ email: server.email, password: "newone", server: { imap: server.server.imap, smtp: server.server.smtp } }).expect(200);
    expect(again.body.account).toMatchObject({ id, status: "active", lastError: null });
    expect(await trySync(await box())).toBe(true);
    await db.update(schema.emailAccounts).set({ provider: "gmail" }).where(eq(schema.emailAccounts.id, id));
    const twice = await user.agent.post("/api/mailboxes/password").send({ email: server.email, password: "newone", server: { imap: server.server.imap, smtp: server.server.smtp } });
    expect([twice.status, twice.body.error]).toEqual([409, expect.stringContaining("already connected through a sign-in")]);
  });

  it("disconnecting forgets the password", async () => {
    const { user, id } = await connected();
    await user.agent.delete(`/api/mailboxes/${id}`).expect(200);
    expect(await account(id)).toBeUndefined();
  });
});

describe("sending", () => {
  it("one email, to one person, with a copy in the Sent folder", async () => {
    const { user, server } = await connected();
    const m = await approved(user, await person());
    await send();
    expect(server.accepted).toHaveLength(1);
    const [{ from, to, raw }] = server.accepted;
    expect([from, to]).toEqual([server.email, [m.toEmail]]);
    expect(raw).toMatch(new RegExp(`^X-Miso-Id: ${m.trackingId}\\r$`, "m"));
    expect(raw).toContain(`List-Unsubscribe: <mailto:${server.email}?subject=unsubscribe%20${m.trackingId}>`);
    const sent = await message(m.id);
    expect(sent).toMatchObject({ status: "sent", rfcMessageId: raw.match(/^Message-ID: (.+)\r$/im)![1] });
    expect(sent.providerThreadId).toBe(sent.rfcMessageId);
    expect(server.folder("Sent").mails).toHaveLength(1);
  });

  it("files the copy itself where the server doesn't, once", async () => {
    const { user, server, box } = await connected({ copies: false });
    await approved(user, await person());
    await send();
    expect(server.accepted).toHaveLength(1);
    const [copy, ...more] = server.folder("Sent").mails;
    expect(more).toHaveLength(0);
    expect(copy.flags).toContain("\\Seen");
    expect(copy.raw.trimEnd()).toBe(server.accepted[0].raw.trimEnd());
    expect((await box()).server?.keepsCopy).toBe(false);
    // A server that starts to keep copies doesn't end up with two
    server.copies = true;
    await approved(user, await person());
    await send(after(now, HOUR));
    expect(server.folder("Sent").mails).toHaveLength(2);
    expect((await box()).server?.keepsCopy).toBe(true);
  });

  it("follows up in the same conversation", async () => {
    const { user, server } = await connected();
    const c = await campaign(user.id);
    const m = await approved(user, await person(), { sendNow: false });
    await db.update(schema.messages).set({ campaignId: c.id }).where(eq(schema.messages.id, m.id));
    await send();
    const first = await message(m.id);
    const [next] = await db.select().from(schema.messages).where(eq(schema.messages.parentId, m.id));
    await db.update(schema.messages).set({ status: "scheduled", subject: `Re: ${m.subject}`, body: "Hi Riya, did you get a chance to read this? Best, Asha", approvedAt: now, approvedBy: "user" }).where(eq(schema.messages.id, next.id));
    await send(workday(26));
    expect(server.accepted).toHaveLength(2);
    expect(server.accepted[1].raw).toContain(`In-Reply-To: ${first.rfcMessageId}`);
    expect(await message(next.id)).toMatchObject({ status: "sent", providerThreadId: first.providerThreadId });
  });

  it("a problem after it left doesn't make it look unsent", async () => {
    const { user, server } = await connected();
    const m = await approved(user, await person());
    server.hangUp();
    server.imapTrouble = Array.from({ length: 6 }, () => ({ command: "LIST", answer: "NO [UNAVAILABLE] later" }));
    await send();
    expect((await message(m.id)).status).toBe("sent");
    expect(server.accepted).toHaveLength(1);
  });

  it("the line breaks while sending: looks in the Sent folder, and never sends twice", async () => {
    const { user, server } = await connected();
    const m = await approved(user, await person());
    server.smtpTrouble = (step) => (step === "data" ? "cut" : null);
    await send();
    expect((await message(m.id)).status).toBe("sending");
    server.smtpTrouble = null;
    await recoverStuck(after(now, 3 * MINUTE));
    expect(await message(m.id)).toMatchObject({ status: "sent", rfcMessageId: m.rfcMessageId ?? expect.any(String) });
    await send(after(now, HOUR));
    expect(server.accepted).toHaveLength(1);
  });

  it("asks the user where the server keeps no copy, because nobody else can know", async () => {
    const { user, server } = await connected({ copies: false });
    const m = await approved(user, await person());
    server.smtpTrouble = (step) => (step === "data" ? "cut" : null);
    await send();
    server.smtpTrouble = null;
    expect(await recoverStuck(after(now, 3 * MINUTE))).toContain(user.id);
    expect(await message(m.id)).toMatchObject({ status: "held", holdReasons: [{ code: "unconfirmed_send", canConfirm: true, message: expect.stringContaining("keeps no copy") }] });
    await send(after(now, HOUR));
    expect(server.accepted).toHaveLength(1);
  });

  it.each([
    ["the address is refused", "rcpt", 550, "5.1.1 No such user", { m: { status: "held" }, a: { status: "active" } }],
    ["the daily limit is reached", "data", 550, "5.4.5 Daily user sending limit exceeded", { m: { status: "scheduled" }, a: { status: "active", cooldownUntil: expect.any(Date) } }],
    ["the server is busy", "rcpt", 451, "4.3.0 Try again later", { m: { status: "scheduled" }, a: { status: "active", cooldownUntil: null } }],
    ["the password was taken back", "login", 535, "5.7.8 Username and Password not accepted", { m: { status: "scheduled" }, a: { status: "error" } }],
    ["too many logins", "login", 454, "4.7.0 Too many login attempts", { m: { status: "scheduled" }, a: { status: "active", cooldownUntil: expect.any(Date) } }],
  ] as const)("nothing leaves when %s", async (_what, step, code, text, want) => {
    const { user, server, box } = await connected();
    const m = await approved(user, await person());
    server.smtpTrouble = (s) => (s === step ? { code, text } : null);
    await send();
    expect(server.accepted).toHaveLength(0);
    expect(await message(m.id)).toMatchObject(want.m);
    expect(await box()).toMatchObject(want.a);
    if (code === 550 && step === "data") expect((await box()).cooldownUntil!.getTime()).toBeGreaterThan(now.getTime() + 23 * HOUR);
  });
});

describe("reading", () => {
  /** An email that left, and who got it. */
  async function wrote(o: Parameters<typeof connected>[0] = {}) {
    const c = await connected(o);
    const m = await approved(c.user, await person());
    await send();
    const sent = await message(m.id);
    expect(sent.status).toBe("sent");
    const answer = (x: Partial<Parameters<typeof letter>[0]> = {}) => letter({ from: `Riya Kapoor <${sent.toEmail}>`, to: c.server.email, subject: `Re: ${sent.subject}`, id: `<${Math.random().toString(36).slice(2)}@acme.dev>`, inReplyTo: sent.rfcMessageId!, references: sent.rfcMessageId!, text: "Yes, let's talk on Tuesday.", ...x });
    return { ...c, sent, answer };
  }
  const look = async (c: { box: () => ReturnType<typeof account> }, at = after(now, HOUR)) => syncMailbox(await c.box(), at);

  it.each(["INBOX", "Junk", "Archive", "Trash"])("finds an answer in %s and stops the follow-ups", async (folder) => {
    const c = await wrote();
    c.server.deliver(c.answer(), { folder });
    expect(await look(c)).toMatchObject({ handled: 1 });
    const [r] = await repliesOf(c.user);
    expect(r).toMatchObject({ messageId: c.sent.id, fromEmail: c.sent.toEmail });
    expect(stripQuoted(r.body).trim()).toBe("Yes, let's talk on Tuesday.");
    const later = await db.select().from(schema.messages).where(and(eq(schema.messages.toEmail, c.sent.toEmail), eq(schema.messages.kind, "followup")));
    expect(later.every((x) => x.status === "cancelled")).toBe(true);
    // Once is enough, also after it was moved to another folder
    const [mail0] = c.server.folder(folder).mails;
    c.server.move(mail0, folder, folder === "Archive" ? "INBOX" : "Archive");
    await look(c, after(now, 2 * HOUR));
    expect(await repliesOf(c.user)).toHaveLength(1);
  });

  it("opens only what has to do with our emails", async () => {
    const c = await wrote();
    c.server.deliver(letter({ from: "bank@bank.example", to: c.server.email, subject: "Your statement", id: "<s1@bank.example>", text: "Private" }));
    c.server.deliver(c.answer());
    c.server.commands.length = 0;
    await look(c);
    const bodies = c.server.commands.filter((x) => /BODY\.PEEK\[(?!HEADER\.FIELDS)/i.test(x));
    expect(bodies.length).toBeGreaterThan(0);
    const statement = c.server.folder("INBOX").mails[0].uid;
    expect(bodies.some((x) => x.startsWith(`UID FETCH ["${statement}"`))).toBe(false);
    // And it changes nothing: folders are opened to look, not to write
    expect(c.server.commands.some((x) => /^(?:SELECT|UID STORE|STORE|EXPUNGE)/.test(x))).toBe(false);
  });

  it("reads on where it stopped, and starts over when the folder was rebuilt", async () => {
    const c = await wrote();
    await look(c);
    c.server.commands.length = 0;
    await look(c, after(now, 2 * HOUR));
    expect(c.server.commands.filter((x) => /FETCH|SEARCH/.test(x))).toEqual([]);
    c.server.deliver(c.answer());
    await look(c, after(now, 3 * HOUR));
    expect(c.server.commands.some((x) => x.includes("SEARCH"))).toBe(false);
    expect(await repliesOf(c.user)).toHaveLength(1);
    const inbox = c.server.folder("INBOX");
    Object.assign(inbox, { validity: 8, next: 100, mails: inbox.mails.map((m, i) => ({ ...m, uid: 50 + i })) });
    c.server.deliver(c.answer({ text: "One more thing: bring your laptop." }));
    // The clock of the test runs ahead of the server's
    await db.update(schema.emailAccounts).set({ lastSyncedAt: new Date() }).where(eq(schema.emailAccounts.id, c.id));
    await look(c, new Date());
    expect(await repliesOf(c.user)).toHaveLength(2);
  });

  it("goes on after the connection died, as when the laptop slept", async () => {
    const c = await wrote();
    await look(c);
    const before = c.server.logins;
    c.server.hangUp();
    c.server.deliver(c.answer());
    expect(await look(c, after(now, 2 * HOUR))).toMatchObject({ handled: 1 });
    expect(c.server.logins).toBe(before + 1);
    // Also when it breaks in the middle, once
    c.server.deliver(c.answer({ text: "And another thing." }));
    c.server.imapTrouble = [{ command: "FETCH", answer: "cut" }];
    expect(await look(c, after(now, 3 * HOUR))).toMatchObject({ handled: 1 });
  });

  it("an outage is no reason to skip an answer", async () => {
    const c = await wrote();
    c.server.deliver(c.answer());
    c.server.imapTrouble = [{ command: "FETCH", answer: "NO [UNAVAILABLE] come back later" }];
    expect(await trySync(await c.box(), after(now, HOUR))).toBe(false);
    expect(await c.box()).toMatchObject({ status: "active", syncError: expect.stringContaining("come back later") });
    expect(await trySync(await c.box(), after(now, 2 * HOUR))).toBe(true);
    expect(await repliesOf(c.user)).toHaveLength(1);
    expect((await c.box()).syncError).toBeNull();
  });

  it("an email that came back marks the address, and nothing else", async () => {
    const c = await wrote();
    const report = `--d\r\nContent-Type: text/plain\r\n\r\nYour email wasn't delivered.\r\n--d\r\nContent-Type: message/delivery-status\r\n\r\nReporting-MTA: dns; mx.example.com\r\n\r\nFinal-Recipient: rfc822; ${c.sent.toEmail}\r\nAction: failed\r\nStatus: 5.1.1\r\n\r\n--d--\r\n`;
    c.server.deliver(letter({ from: "Mail Delivery Subsystem <mailer-daemon@example.com>", to: c.server.email, subject: "Delivery Status Notification (Failure)", id: "<b1@example.com>", headers: { "Content-Type": 'multipart/report; report-type=delivery-status; boundary="d"' }, body: report }));
    await look(c);
    expect(await message(c.sent.id)).toMatchObject({ status: "bounced", error: "Address doesn't exist (5.1.1)" });
    expect(await repliesOf(c.user)).toHaveLength(0);
  });

  it("“Unsubscribe” from their mail app is a no for good", async () => {
    const c = await wrote();
    c.server.deliver(letter({ from: `someone.else@acme.dev`, to: c.server.email, subject: `unsubscribe ${c.sent.trackingId}`, id: "<u1@acme.dev>", text: "" }), { folder: "Junk" });
    await look(c);
    expect((await repliesOf(c.user))[0]).toMatchObject({ category: "opted_out" });
  });

  it("at Google: one folder for everything, our own emails left out, conversations by number", async () => {
    const c = await wrote({ gmail: true });
    expect(c.server.accepted).toHaveLength(1);
    c.server.deliver(c.answer());
    c.server.commands.length = 0;
    expect(await look(c)).toMatchObject({ handled: 1 });
    const opened = new Set(c.server.commands.filter((x) => x.startsWith("EXAMINE")).map((x) => JSON.parse(x.slice(8))[0]));
    expect([...opened].every((f) => /All Mail|Spam|Trash/.test(f as string))).toBe(true);
    expect((await repliesOf(c.user)).map((r) => r.messageId)).toEqual([c.sent.id]);
    // An answer that names nothing, in the same conversation: found before a follow-up goes out
    const { threadInbound } = await import("../src/services/mail/providers");
    const box = await c.box();
    expect((await threadInbound(box, c.sent.providerThreadId!)).map((x) => x.from)).toEqual([c.sent.toEmail]);
    expect(c.server.commands.some((x) => x.includes("X-GM-THRID"))).toBe(true);
    // Google keeps every copy itself
    expect(c.server.commands.some((x) => x.startsWith("APPEND"))).toBe(false);
  });

  it("sees where a test email landed", async () => {
    const seedBox = await connected();
    const { findPlacement } = await import("../src/services/mail/providers");
    const seed = await seedBox.box();
    expect(await findPlacement(seed, "JP-abc")).toBe("missing");
    seedBox.server.deliver(letter({ from: "x@y.dev", to: seed.email, subject: "Quick question (JP-abc)" }));
    expect(await findPlacement(seed, "JP-abc")).toBe("inbox");
    seedBox.server.deliver(letter({ from: "x@y.dev", to: seed.email, subject: "Quick question (JP-spam)" }), { folder: "Junk" });
    expect(await findPlacement(seed, "JP-spam")).toBe("spam");
  });
});

describe("a sign-in key of their own", () => {
  const CLIENT = "1a2b3c4d-1111-4222-8333-abcdefabcdef";

  it("is checked, kept encrypted, and used for signing in", async () => {
    const user = await atHome();
    const put = (who: string, body: object) => user.agent.put(`/api/mailboxes/sign-in/${who}`).send(body);
    expect((await put("google", { id: "nonsense", secret: "s" })).body.error).toContain(".apps.googleusercontent.com");
    expect((await put("google", { id: "123-abc.apps.googleusercontent.com" })).body.error).toContain("client secret");
    expect((await put("microsoft", { id: "nonsense" })).status).toBe(400);
    await put("google", { id: "123-abc.apps.googleusercontent.com", secret: "very-secret" }).expect(200);
    const [row] = await db.select().from(schema.platformSettings).where(eq(schema.platformSettings.key, "signIn"));
    expect(JSON.stringify(row.value)).not.toContain("very-secret");
    expect(await signInKey("google")).toEqual({ id: "123-abc.apps.googleusercontent.com", secret: "very-secret" });
    const list = (await user.agent.get("/api/mailboxes")).body;
    expect([list.oauth.google, list.ownKeys.google.id, JSON.stringify(list).includes("very-secret")]).toEqual([true, "123-abc.apps.googleusercontent.com", false]);
    const url = new URL((await user.agent.post("/api/mailboxes/oauth/google/start").expect(200)).body.url);
    expect([url.host, url.searchParams.get("client_id"), url.searchParams.get("code_challenge")]).toEqual(["accounts.google.com", "123-abc.apps.googleusercontent.com", null]);
    Object.assign(config, { MISO_EDITION: "cloud" }); // online it's never anybody's own
    expect(await signInKey("google")).toBeNull();
    Object.assign(config, { MISO_EDITION: "local" });
    await user.agent.delete("/api/mailboxes/sign-in/google").expect(200);
    expect(await signInKey("google")).toBeNull();
    expect((await user.agent.post("/api/mailboxes/oauth/google/start")).body.error).toContain("Add yours first");
  });

  it("Outlook works without a secret: the browser that began proves itself", async () => {
    const user = await atHome();
    await user.agent.put("/api/mailboxes/sign-in/microsoft").send({ id: CLIENT.toUpperCase() }).expect(200);
    const url = new URL((await user.agent.post("/api/mailboxes/oauth/microsoft/start").expect(200)).body.url);
    expect(url.searchParams.get("client_id")).toBe(CLIENT);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    const { email } = await connect(user, "outlook"); // makes the pretend Microsoft know this mailbox
    await db.update(schema.emailAccounts).set({ provider: "outlook", tokenExpiresAt: new Date(0) }).where(eq(schema.emailAccounts.email, email));
    const [box] = await db.select().from(schema.emailAccounts).where(eq(schema.emailAccounts.email, email));
    mail.calls.length = 0;
    await syncMailbox(box, new Date());
    const refresh = mail.calls.find((c) => c.url.includes("/token"))!;
    expect(refresh.body).toMatchObject({ client_id: CLIENT, grant_type: "refresh_token" });
    expect(refresh.body).not.toHaveProperty("client_secret");
    await user.agent.delete("/api/mailboxes/sign-in/microsoft").expect(200);
  });
});
