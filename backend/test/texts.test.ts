import { mkdir, readFile, writeFile } from "node:fs/promises";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, pool, schema } from "db";
import { setSecret } from "db/secret";
import { mail } from "./mailServer";
import { account, after, approved, campaign, connect, DAY, HOUR, message, MINUTE, newUser, NO_GAP, person, quiet } from "./helpers";
import { makePdf } from "./pdf";

vi.mock("../src/lib/http", async (orig) => ({ ...(await orig<object>()), httpFetch: (await import("./mailServer")).fakeFetch }));

const { createApp } = await import("../src/app");
const { config } = await import("../src/config");
const { readResume, resumePath, saveResume, UPLOAD_DIR } = await import("../src/lib/storage");
const { dispatchDue } = await import("../src/services/dispatch");
const { writeDueFollowups } = await import("../src/services/followups");
const { contextOf } = await import("../src/services/gate");
const { syncMailbox } = await import("../src/services/sync");
const { checkKey, letGo, sealOldTexts } = await import("../src/services/texts");
const { runTask, tasks } = await import("../src/tasks");
const app = createApp();

beforeEach(quiet);
afterAll(() => pool.end());

type Provider = "gmail" | "outlook";
/** Somebody wrote to Riya, who answered. A follow-up is planned until the answer is read. */
async function wrote(provider: Provider | "dev" = "gmail") {
  const user = await newUser(app, { plan: "pro" });
  const box = await connect(user, provider);
  const to = await person();
  const c = await campaign(user.id);
  const draft = await approved(user, to);
  await db.update(schema.messages).set({ campaignId: c.id }).where(eq(schema.messages.id, draft.id));
  await dispatchDue(new Date(Date.now() + 6 * MINUTE), NO_GAP);
  const first = await message(draft.id);
  const open = async (id = first.id) => (await user.agent.get(`/api/outreach/messages/${id}`).expect(200)).body as { message: { body: string; textNote: string | null; evidence: unknown[]; checks: unknown[]; subject: string }; earlier: { body: string; textNote: string | null }[] };
  const followup = async () => (await db.select().from(schema.messages).where(eq(schema.messages.parentId, first.id)))[0];
  const answered = async (text = "Happy to talk! Does Tuesday at ten work for you?") => {
    mail.reply(box.email, mail.sentTo(to.email!)[0], text, { at: new Date(Date.now() + 10 * MINUTE) });
    await syncMailbox(await account(box.account.id));
    return (await db.select().from(schema.replies).where(eq(schema.replies.userId, user.id)))[0];
  };
  const answer = async (id: string) => (await user.agent.get(`/api/inbox/${id}`).expect(200)).body as { body: string; textNote: string | null; original: { body: string; textNote: string | null } };
  return { user, ...box, to, first, open, followup, answered, answer };
}
const raw = async (query: ReturnType<typeof sql>) => JSON.stringify((await db.execute(query)).rows);

describe("what the database shows to somebody who only has the database", () => {
  it("no email, no answer, no summary, no resume", async () => {
    const s = await wrote();
    const r = await s.answered();
    expect(s.first.body).toContain("Riya"); // the program reads it as before
    expect(r.body).toContain("Does Tuesday at ten work");
    const emails = await raw(sql`select body, evidence from messages where user_id = ${s.user.id}`);
    const answers = await raw(sql`select body, summary, suggested_reply from replies where user_id = ${s.user.id}`);
    const notices = await raw(sql`select body from notifications where user_id = ${s.user.id}`);
    const profile = await raw(sql`select summary, projects, experience, education from profiles where user_id = ${s.user.id}`);
    for (const stored of [emails, answers, notices, profile]) expect(stored).toContain("enc1:");
    for (const word of ["Riya", "Tuesday", "ShopSmart", "storefront"]) for (const stored of [emails, answers, notices, profile]) expect(stored).not.toContain(word);
    // The same text never looks the same twice
    const [a, b] = await Promise.all([db.insert(schema.outreachDrafts).values({ userId: s.user.id, kind: "linkedin_note", content: "Hi" }).returning(), db.insert(schema.outreachDrafts).values({ userId: s.user.id, kind: "linkedin_note", content: "Hi" }).returning()]);
    expect([a[0].content, b[0].content]).toEqual(["Hi", "Hi"]);
    const stored = await db.execute<{ content: string }>(sql`select distinct content from outreach_drafts where user_id = ${s.user.id}`);
    expect(stored.rows).toHaveLength(2);
  });

  it("not the resume file either", async () => {
    const user = await newUser(app);
    const file = makePdf(["Asha Verma", "Skills: TypeScript, React"]);
    await saveResume(user.id, file);
    expect((await readFile(resumePath(user.id))).includes("%PDF")).toBe(false);
    expect((await readResume(user.id))!.equals(file)).toBe(true);
    expect((await user.agent.get("/api/profile/resume.pdf").expect(200)).body.equals(file)).toBe(true);
  });

  it("what an older version stored gets encrypted too, once", async () => {
    const s = await wrote();
    await db.execute(sql`update messages set body = 'An old email in plain text', evidence = '[{"sentence":"Plain","status":"no_claim","problems":[]}]' where id = ${s.first.id}`);
    await db.execute(sql`update profiles set summary = 'Plain summary', projects = '[{"name":"Old project","description":"","technologies":[]}]' where user_id = ${s.user.id}`);
    expect((await message(s.first.id)).body).toBe("An old email in plain text"); // readable until then
    await mkdir(UPLOAD_DIR, { recursive: true });
    const file = makePdf(["An old resume"]);
    await writeFile(resumePath(s.user.id), file);
    expect((await readResume(s.user.id))!.equals(file)).toBe(true);

    expect(await runTask("tidy")).toMatchObject({ encrypted: expect.any(Number) });
    expect(await raw(sql`select body, evidence from messages where id = ${s.first.id}`)).not.toMatch(/plain/i);
    expect(await raw(sql`select summary, projects from profiles where user_id = ${s.user.id}`)).not.toMatch(/plain|old project/i);
    expect(await message(s.first.id)).toMatchObject({ body: "An old email in plain text", evidence: [{ sentence: "Plain" }] });
    expect((await readFile(resumePath(s.user.id))).includes("%PDF")).toBe(false);
    expect((await readResume(s.user.id))!.equals(file)).toBe(true);
    expect(await sealOldTexts()).toBe(0);
  });

  it("the wrong key stops the program with a reason instead of mixing two keys", async () => {
    await checkKey();
    setSecret("some other key that was never used here");
    try {
      await expect(checkKey()).rejects.toThrow("ENCRYPTION_KEY isn't the one this database was written with");
    } finally {
      setSecret(config.ENCRYPTION_KEY);
    }
    await checkKey();
  });
});

describe("online, texts don't stay", () => {
  it.each(["gmail", "outlook"] as const)("a day after it was sent, an email is only in the mailbox, and still opens (%s)", async (provider) => {
    const s = await wrote(provider);
    const text = s.first.body;
    await letGo(after(s.first.sentAt!, DAY - MINUTE));
    expect((await message(s.first.id)).body).toBe(text);
    expect((await s.open()).message.evidence.length).toBeGreaterThan(0);

    await letGo(after(s.first.sentAt!, DAY + MINUTE));
    const kept = await message(s.first.id);
    expect(kept).toMatchObject({ body: "", evidence: [], holdReasons: [], subject: s.first.subject, status: "sent" });
    expect(kept.textGoneAt).not.toBeNull();
    mail.calls = [];
    const shown = (await s.open()).message;
    expect(shown.body.replace(/\s+/g, " ")).toBe(text.replace(/\s+/g, " ").trim());
    expect(shown.textNote).toBeNull();
    expect(shown.checks.length).toBeGreaterThan(0); // why it went out is still there
    await s.open();
    expect(mail.requests(/GET .*messages\//)).toHaveLength(1); // looked up once, not on every look
    expect((await message(s.first.id)).body).toBe(""); // and not stored again
  });

  it.each(["gmail", "outlook"] as const)("an answer stays until a day after it was opened (%s)", async (provider) => {
    const s = await wrote(provider);
    const r = await s.answered();
    const list = async () => (await s.user.agent.get("/api/inbox").expect(200)).body.items[0];
    expect(await list()).toMatchObject({ id: r.id, preview: r.summary, readAt: null });
    expect(await list()).not.toHaveProperty("body");
    const reply = async () => (await db.select().from(schema.replies).where(eq(schema.replies.id, r.id)))[0];
    await letGo(after(new Date(), 5 * DAY));
    expect((await reply()).body).toBe(r.body); // nobody has seen it yet

    expect((await s.answer(r.id)).body).toBe(r.body);
    const { readAt } = await reply();
    expect(readAt).not.toBeNull();
    await letGo(after(readAt!, DAY - MINUTE));
    expect((await reply()).body).toBe(r.body);
    await letGo(after(readAt!, DAY + MINUTE));
    expect(await reply()).toMatchObject({ body: "", summary: r.summary, category: "interested", suggestedReply: r.suggestedReply, readAt });
    const opened = await s.answer(r.id);
    expect(opened.body).toContain("Does Tuesday at ten work for you?");
    expect(opened.original.body.replace(/\s+/g, " ")).toBe(s.first.body.replace(/\s+/g, " ").trim());
    // The list and the tracker know what it was about
    expect((await list()).preview).toBe(r.summary);
    const card = (await s.user.agent.get(`/api/crm/applications/${s.first.applicationId}`).expect(200)).body;
    expect(card.replies[0].body).toContain("Does Tuesday at ten work for you?");
    expect(card.messages[0].body).toContain("Riya");
    expect(card.events.find((e: { type: string }) => e.type === "reply").payload).toMatchObject({ category: "interested", summary: r.summary });
    expect(await raw(sql`select payload from application_events where application_id = ${s.first.applicationId}`)).not.toContain("Tuesday");

    // Reading it again still works, so "you read this wrong" does too
    const fixed = await s.user.agent.post(`/api/inbox/${r.id}/category`).send({ category: "asked_for_resume" }).expect(200);
    expect(fixed.body.reply).toMatchObject({ category: "asked_for_resume" });
  });

  it("an answer nobody opens goes after a month, and a suggestion once it's no longer needed", async () => {
    const s = await wrote();
    const r = await s.answered();
    expect(r.suggestedReply).toBeTruthy();
    const reply = async () => (await db.select().from(schema.replies).where(eq(schema.replies.id, r.id)))[0];
    await letGo(after(new Date(), 29 * DAY));
    expect(await reply()).toMatchObject({ body: r.body, suggestedReply: r.suggestedReply });
    await letGo(after(new Date(), 31 * DAY));
    expect(await reply()).toMatchObject({ body: "", suggestedReply: null });

    const b = await wrote();
    const other = await b.answered();
    await b.user.agent.post(`/api/inbox/${other.id}/handled`).expect(200);
    await letGo();
    const [left] = await db.select().from(schema.replies).where(eq(schema.replies.id, other.id));
    expect(left).toMatchObject({ suggestedReply: null, body: other.body });
  });

  it("a discarded email goes, one that still waits stays", async () => {
    const user = await newUser(app);
    await connect(user);
    const draft = async () => (await user.agent.post("/api/outreach/drafts").send({ contactId: (await person()).id }).expect(201)).body.message as { id: string; body: string };
    const [waiting, dropped] = [await draft(), await draft()];
    await user.agent.post(`/api/outreach/messages/${dropped.id}/cancel`).expect(200);
    await letGo(after(new Date(), 60 * DAY));
    expect((await message(waiting.id)).body).toBe(waiting.body);
    expect((await message(dropped.id)).body).toBe("");
    const shown = (await user.agent.get(`/api/outreach/messages/${dropped.id}`).expect(200)).body.message;
    expect(shown).toMatchObject({ body: "", textNote: "This one never left, and we've deleted its text." });
  });

  it("says why when a text can't be shown", async () => {
    const s = await wrote();
    await letGo(after(new Date(), 2 * DAY));
    const note = async () => (await s.open()).message.textNote;
    mail.trouble(/GET .*messages\//, { status: 503 }, 20);
    expect(await note()).toContain("didn't answer just now");
    mail.calm();
    await db.update(schema.emailAccounts).set({ status: "error" }).where(eq(schema.emailAccounts.id, s.account.id));
    expect(await note()).toBe(`The text is in your mailbox. Connect ${s.email} again to see it here.`);
    await db.update(schema.emailAccounts).set({ status: "active" }).where(eq(schema.emailAccounts.id, s.account.id));
    mail.sentTo(s.to.email!)[0].gone = true;
    expect(await note()).toBe("It's no longer in your mailbox, so we can't show the text any more.");
    await s.user.agent.delete(`/api/mailboxes/${s.account.id}`).expect(200);
    expect(await note()).toBe("The text is in a mailbox that isn't connected any more.");
  });

  it("a follow-up still knows what the first email said", async () => {
    const s = await wrote();
    const m = await s.followup();
    expect(m.status).toBe("planned");
    await letGo(after(new Date(), 2 * DAY));
    const before = async (wait?: boolean) => (await contextOf(await message(m.id), { wait })).previous;
    mail.trouble(/GET .*messages\//, { status: 503 }, 2);
    await expect(before(true)).rejects.toThrow("your mailbox didn't answer");
    expect(await before()).toEqual({ subject: s.first.subject, body: "" }); // the last try makes do
    expect((await before(true))!.body.replace(/\s+/g, " ")).toBe(s.first.body.replace(/\s+/g, " ").trim());

    const day = after(m.scheduledAt!, -HOUR);
    expect(await writeDueFollowups(day)).toMatchObject({ written: 1, failed: 0 });
    const written = await message(m.id);
    expect(written.status).toBe("pending_approval");
    const { earlier } = await s.open(m.id);
    expect(earlier[0].body.replace(/\s+/g, " ")).toBe(s.first.body.replace(/\s+/g, " ").trim());
    await s.user.agent.post(`/api/outreach/messages/${m.id}/approve`).send({ sendNow: true }).expect(200);
    await letGo(after(new Date(), 3 * DAY));
    expect((await message(m.id)).body).toBe(written.body); // it's still waiting to leave
  });

  it("keeps what's in a practice mailbox, and everything on a laptop", async () => {
    const s = await wrote("dev");
    await letGo(after(new Date(), 60 * DAY));
    expect((await message(s.first.id)).body).toBe(s.first.body);
    const real = await wrote();
    Object.assign(config, { MISO_EDITION: "local" });
    try {
      expect(await tasks.texts(after(new Date(), 60 * DAY))).toEqual({ skipped: "texts stay on a laptop" });
    } finally {
      Object.assign(config, { MISO_EDITION: "cloud" });
    }
    expect((await message(real.first.id)).body).toBe(real.first.body);
    expect(await tasks.texts(after(new Date(), 60 * DAY))).toMatchObject({ emails: expect.any(Number) });
    expect((await message(real.first.id)).body).toBe("");
  });

  it("nobody else can open an answer", async () => {
    const s = await wrote();
    const r = await s.answered();
    const stranger = await newUser(app);
    expect((await stranger.agent.get(`/api/inbox/${r.id}`)).status).toBe(404);
    expect((await db.select().from(schema.replies).where(eq(schema.replies.id, r.id)))[0].readAt).toBeNull();
  });
});
