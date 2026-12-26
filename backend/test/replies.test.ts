import { and, eq } from "drizzle-orm";
import { isInSendWindow } from "shared";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, pool, schema } from "db";
import { mail, type Mail } from "./mailServer";
import { account, after, application, approved, campaign, connect, DAY, HOUR, job, message, MINUTE, newUser, NO_GAP, notices, person, quiet, workday } from "./helpers";

vi.mock("../src/lib/http", async (orig) => ({ ...(await orig<object>()), httpFetch: (await import("./mailServer")).fakeFetch }));

const { createApp } = await import("../src/app");
const { dispatchDue } = await import("../src/services/dispatch");
const { syncAll, syncMailbox, trySync } = await import("../src/services/sync");
const { readBounce } = await import("../src/services/replies");
const { mailKind } = await import("../src/services/mail/providers");
const app = createApp();

beforeEach(quiet);
afterAll(() => pool.end());

type Provider = "gmail" | "outlook";
/** A user who wrote to somebody in a campaign, so a follow-up is planned. The email left just now. */
async function wrote(provider: Provider = "gmail") {
  const user = await newUser(app, { plan: "pro" });
  const box = await connect(user, provider);
  const to = await person();
  const c = await campaign(user.id);
  const first = await approved(user, to);
  await db.update(schema.messages).set({ campaignId: c.id }).where(eq(schema.messages.id, first.id));
  await dispatchDue(new Date(Date.now() + 6 * MINUTE), NO_GAP);
  const [sent] = mail.sentTo(to.email!);
  const followup = async () => (await db.select().from(schema.messages).where(eq(schema.messages.parentId, first.id)))[0];
  const read = async () => syncMailbox(await account(box.account.id));
  const answers = () => db.select().from(schema.replies).where(eq(schema.replies.userId, user.id));
  return { user, ...box, to, c, first: await message(first.id), sent, followup, read, answers };
}
const later = () => new Date(Date.now() + 10 * MINUTE);
const blocked = (email: string) => db.select().from(schema.suppressions).where(eq(schema.suppressions.email, email));

describe("someone asks to be left alone", () => {
  it.each(["gmail", "outlook"] as const)("stops everything to them, for every Miso user (%s)", async (provider) => {
    const s = await wrote(provider);
    mail.reply(s.email, s.sent, "Not interested, please remove me from your list.\n\nOn Tue, Asha wrote:\n> Hi Riya", { at: later() });
    expect((await s.read()).handled).toBe(1);
    const [reply] = await s.answers();
    expect(reply).toMatchObject({ category: "opted_out", angry: false, suggestedReply: null });
    expect(await blocked(s.to.email!)).toMatchObject([{ reason: "unsubscribe", scope: "platform" }]);
    expect((await s.followup()).status).toBe("cancelled");
    expect((await application(s.first.applicationId)).stage).toBe("rejected");
    expect((await notices(s.user)).some((n) => n.type === "reply" && /asked not to be emailed again/.test(n.title))).toBe(true);
    // Not by the same user, and not by anybody else
    for (const u of [s.user, await newUser(app)]) {
      const draft = await u.agent.post("/api/outreach/drafts").send({ contactId: s.to.id });
      expect(draft.status).toBe(400);
      expect(draft.body.error).toMatch(/asked not to be emailed/);
    }
  });

  it("an approved email from somebody else to them never leaves", async () => {
    const s = await wrote();
    const other = await newUser(app);
    await connect(other);
    const theirs = await approved(other, s.to, { sendNow: false });
    mail.reply(s.email, s.sent, "Stop emailing me.", { at: later() });
    await s.read();
    await dispatchDue(workday(3), NO_GAP);
    expect(mail.sentTo(s.to.email!)).toHaveLength(1);
    expect((await message(theirs.id)).status).toBe("cancelled");
  });

  it("the block stays when the user who caused it closes their account", async () => {
    const s = await wrote();
    mail.reply(s.email, s.sent, "Please unsubscribe me", { at: later() });
    await s.read();
    await s.user.agent.post("/api/account/delete").send({ email: s.user.email, password: "supersecret1" }).expect(200);
    const other = await newUser(app);
    expect((await other.agent.post("/api/outreach/drafts").send({ contactId: s.to.id })).status).toBe(400);
  });

  it("one-click unsubscribe does the same, and the sender hears about it", async () => {
    const s = await wrote();
    const link = s.sent.headers["List-Unsubscribe"].match(/<([^>]+)>/)![1];
    const path = new URL(link).pathname;
    const { default: request } = await import("supertest");
    const seen = await request(app).get(path); // a link scanner opens it
    expect(seen.text).toContain('method="post"');
    expect(await blocked(s.to.email!)).toHaveLength(0);
    await request(app).post(path).expect(200);
    expect(await blocked(s.to.email!)).toMatchObject([{ reason: "unsubscribe", scope: "platform" }]);
    expect((await s.followup()).status).toBe("cancelled");
    expect((await notices(s.user)).some((n) => n.type === "opt_out")).toBe(true);
  });

  it.each(["gmail", "outlook"] as const)("the link in the email still works after its sender closed their account (%s)", async (provider) => {
    const s = await wrote(provider);
    const path = new URL(s.sent.headers["List-Unsubscribe"].match(/<([^>]+)>/)![1]).pathname;
    await s.user.agent.post("/api/account/delete").send({ email: s.user.email, password: "supersecret1" }).expect(200);
    const { default: request } = await import("supertest");
    const seen = await request(app).get(path).expect(200);
    expect(seen.text).toContain(s.to.email!);
    expect(seen.text).toContain("closed their account");
    expect(seen.text).toContain(`action="${path}"`);
    for (let i = 0; i < 2; i++) await request(app).post(path).expect(200);
    expect(await blocked(s.to.email!)).toMatchObject([{ reason: "unsubscribe", scope: "platform", userId: null }]);
    expect((await (await newUser(app)).agent.post("/api/outreach/drafts").send({ contactId: s.to.id })).status).toBe(400);
  });

  it("a link that says nothing never claims it worked", async () => {
    const { default: request } = await import("supertest");
    for (const path of ["/api/t/u/nobody", "/api/t/u/nobody/cut.off"]) {
      expect((await request(app).get(path).expect(404)).text).not.toContain("<form");
      expect((await request(app).post(path).expect(404)).text).not.toContain("Done");
    }
  });

  it("the page says where the address came from, or nothing", async () => {
    const s = await wrote();
    const { default: request } = await import("supertest");
    const why = async () => (await request(app).get(new URL(s.sent.headers["List-Unsubscribe"].match(/<([^>]+)>/)![1]).pathname).expect(200)).text;
    await db.update(schema.contacts).set({ emailSource: "published" }).where(eq(schema.contacts.id, s.to.id));
    expect(await why()).toContain("We got your address from your company's website");
    await db.update(schema.messages).set({ contactId: null }).where(eq(schema.messages.id, s.first.id)); // we know nothing about them any more
    expect(await why()).not.toContain("We got your address");
  });

  it("reads an answer that has no plain text", async () => {
    const s = await wrote();
    mail.reply(s.email, s.sent, "<html><body><div>Hi,</div><div>Please don&rsquo;t email me again.</div><div>Riya</div></body></html>", { html: true, at: later() });
    await s.read();
    expect((await s.answers())[0]).toMatchObject({ category: "opted_out", body: expect.stringContaining("don\u2019t email me") });
    expect(await blocked(s.to.email!)).toHaveLength(1);
  });

  it("a guess doesn't lock anybody out for good", async () => {
    const s = await wrote();
    mail.reply(s.email, s.sent, "I'm not interested in this.", { at: later() });
    await s.read();
    expect((await s.answers())[0].category).toBe("rejected");
    expect(await blocked(s.to.email!)).toHaveLength(0);
    expect((await s.followup()).status).toBe("cancelled");
  });

  it("what they asked for can't be lifted through the user's own list", async () => {
    const s = await wrote();
    mail.reply(s.email, s.sent, "Remove me from your list", { labels: ["SPAM"], at: later() });
    await s.read();
    await s.user.agent.post("/api/mailboxes/suppressions").send({ email: s.to.email }).expect(201);
    const [row] = await blocked(s.to.email!);
    expect(row).toMatchObject({ reason: "unsubscribe", scope: "user" });
    await s.user.agent.delete(`/api/mailboxes/suppressions/${row.id}`).expect(409);
  });
});

describe("answers of every kind", () => {
  it("anyone who answers stops the follow-ups, also a colleague in the same conversation", async () => {
    const s = await wrote();
    mail.reply(s.email, s.sent, "Hi Asha, Riya forwarded me your mail. What are your salary expectations?", { from: `Dev <dev@${s.to.company.domain}>`, at: later() });
    await s.read();
    const [r] = await s.answers();
    expect(r).toMatchObject({ messageId: s.first.id, fromEmail: `dev@${s.to.company.domain}` });
    expect((await s.followup()).status).toBe("cancelled");
    expect((await message(s.first.id)).repliedAt).toBeTruthy();
    expect((await application(s.first.applicationId)).stage).toBe("replied");
  });

  it("an answer in a new conversation counts too", async () => {
    const s = await wrote();
    mail.reply(s.email, s.sent, "Hello Asha, can we talk on Thursday?", { newThread: true, subject: "Your email", at: later() });
    await s.read();
    expect((await s.followup()).status).toBe("cancelled");
  });

  it("an unclear answer never closes the application", async () => {
    const s = await wrote();
    mail.reply(s.email, s.sent, "We don't have the budget for this at the moment but would love to chat in Q1, are you around then?", { at: later() });
    await s.read();
    expect((await application(s.first.applicationId)).stage).toBe("replied");
    expect(await blocked(s.to.email!)).toHaveLength(0);
  });

  it("an out-of-office moves the follow-up to after they're back", async () => {
    const s = await wrote();
    const before = await s.followup();
    const back = after(before.scheduledAt!, 9 * DAY);
    const day = back.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
    mail.reply(s.email, s.sent, `Thanks for your message! I'm out of the office until ${day} with no access to email.`, { headers: { "Auto-Submitted": "auto-replied" }, at: later() });
    await s.read();
    expect((await s.answers())[0].category).toBe("out_of_office");
    const moved = await s.followup();
    expect(moved.status).toBe("planned");
    expect(moved.scheduledAt!.getTime()).toBeGreaterThan(back.getTime() + DAY);
    expect(isInSendWindow("Asia/Kolkata", moved.scheduledAt!)).toBe(true);
    expect((await message(s.first.id)).repliedAt).toBeNull(); // nobody answered
    expect((await application(s.first.applicationId)).stage).toBe("emailed");
    expect((await notices(s.user)).filter((n) => n.type === "reply")).toHaveLength(0);
  });

  it("a machine can't be interested", async () => {
    const s = await wrote();
    mail.reply(s.email, s.sent, "Thank you for contacting Startup! We would love to chat. Someone will get back to you soon.", { headers: { "Auto-Submitted": "auto-generated" }, at: later() });
    await s.read();
    expect((await s.answers())[0].category).toBe("out_of_office");
    expect((await s.followup()).status).toBe("planned");
  });

  it("somebody who left: no more emails to them, and the person they name is saved for this user only", async () => {
    const s = await wrote();
    mail.reply(s.email, s.sent, `Riya no longer works at the company. Please contact Priya Nair at priya@${s.to.company.domain}.`, { headers: { "Auto-Submitted": "auto-replied" }, at: later() });
    await s.read();
    expect((await s.followup()).status).toBe("cancelled");
    const [old] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, s.to.id));
    expect(old.leftAt).toBeTruthy();
    const mine = (await s.user.agent.get(`/api/companies/${s.to.companyId}`)).body.contacts as { email: string }[];
    expect(mine.map((c) => c.email)).toContain(`priya@${s.to.company.domain}`);
    const other = await newUser(app);
    const theirs = (await other.agent.get(`/api/companies/${s.to.companyId}`)).body.contacts as { email: string }[];
    expect(theirs.map((c) => c.email)).not.toContain(`priya@${s.to.company.domain}`);

    // Nobody writes to the old address any more, but Riya at a new one is fine
    const draft = (contactId: string) => s.user.agent.post("/api/outreach/drafts").send({ contactId });
    expect((await draft(s.to.id)).status).toBe(400);
    const moved = await s.user.agent.patch(`/api/contacts/${s.to.id}`).send({ email: `riya.kapoor@new${s.to.company.domain}` }).expect(200);
    expect(moved.body.contact.leftAt).toBeNull();
    expect((await draft(moved.body.contact.id)).status).toBe(201);
  });

  it("a call is booked: the card moves, and the reminders carry the link as a link", async () => {
    const s = await wrote();
    mail.reply(s.email, s.sent, "Happy to talk! Does Tuesday at 10 work?", { at: later() });
    await s.read();
    const [r] = await s.answers();
    const book = (body: object) => s.user.agent.post(`/api/inbox/${r.id}/interview`).send(body);
    expect((await book({ link: "call me on Tuesday" }).expect(400)).body.error).toContain("Enter the meeting's web address");
    await book({ at: new Date(Date.now() + 3 * DAY).toISOString(), link: "meet.google.com/abc-defg-hij" }).expect(200);
    expect((await application(s.first.applicationId!)).stage).toBe("interview");
    const reminders = await db.select().from(schema.reminders).where(and(eq(schema.reminders.userId, s.user.id), eq(schema.reminders.kind, "interview")));
    expect(reminders).toHaveLength(2);
    expect(reminders.every((x) => x.text.endsWith("(https://meet.google.com/abc-defg-hij)"))).toBe(true);
    await book({ link: "" }).expect(200); // neither is known yet
  });

  it("correcting us undoes what followed from the wrong reading", async () => {
    const s = await wrote();
    mail.reply(s.email, s.sent, "I'm not interested in this.", { at: later() });
    await s.read();
    const [r] = await s.answers();
    expect((await application(s.first.applicationId)).stage).toBe("rejected");
    await s.user.agent.post(`/api/inbox/${r.id}/category`).send({ category: "interested" }).expect(200);
    expect((await application(s.first.applicationId)).stage).toBe("replied");
    await s.user.agent.post(`/api/inbox/${r.id}/category`).send({ category: "out_of_office" }).expect(200);
    expect((await s.followup()).status).toBe("planned"); // it wasn't an answer after all
    expect((await message(s.first.id)).repliedAt).toBeNull();
    const stranger = await newUser(app);
    expect((await stranger.agent.post(`/api/inbox/${r.id}/category`).send({ category: "other" })).status).toBe(404);
  });
});

describe("bounces", () => {
  const cases: [string, Parameters<typeof readBounce>[0]["body"], string][] = [
    ["no such address", "Final-Recipient: rfc822; a@b.co\nAction: failed\nStatus: 5.1.1", "hard"],
    ["words only", "Your message wasn't delivered to a@b.co because the address couldn't be found.", "hard"],
    ["refused as spam", "Final-Recipient: rfc822; a@b.co\nAction: failed\nStatus: 5.7.1\nMessage blocked due to spam", "blocked"],
    ["mailbox full", "Final-Recipient: rfc822; a@b.co\nAction: failed\nStatus: 5.2.2\nMailbox full", "soft"],
    ["still trying", "Final-Recipient: rfc822; a@b.co\nAction: delayed\nStatus: 4.4.1\nWe will keep trying for 46 hours", "delay"],
  ];
  it.each(cases)("%s", (_n, body, kind) => expect(readBounce({ subject: "Delivery Status Notification", body })).toMatchObject({ kind, recipient: "a@b.co" }));

  it("a dead address is burned, follow-ups stop, and the counters say so", async () => {
    const s = await wrote();
    mail.bounce(s.email, s.sent);
    await s.read();
    expect(await message(s.first.id)).toMatchObject({ status: "bounced" });
    expect((await s.followup()).status).toBe("cancelled");
    expect((await db.select().from(schema.contacts).where(eq(schema.contacts.id, s.to.id)))[0].emailStatus).toBe("invalid");
    expect(await blocked(s.to.email!)).toMatchObject([{ reason: "bounce", scope: "user" }]);
  });

  it("'still trying' changes nothing", async () => {
    const s = await wrote();
    mail.bounce(s.email, s.sent, "4.4.1", "Delivery incomplete. There was a temporary problem. Gmail will retry for 46 more hours.");
    await s.read();
    expect((await message(s.first.id)).status).toBe("sent");
    expect((await s.followup()).status).toBe("planned");
    expect(await blocked(s.to.email!)).toHaveLength(0);
  });

  it("refused as spam stops the emails but doesn't call the address dead", async () => {
    const s = await wrote();
    mail.bounce(s.email, s.sent, "5.7.1", "Message rejected due to our spam policy.");
    await s.read();
    expect((await message(s.first.id)).status).toBe("bounced");
    expect((await s.followup()).status).toBe("cancelled");
    expect((await db.select().from(schema.contacts).where(eq(schema.contacts.id, s.to.id)))[0].emailStatus).toBe("valid");
  });

  it("a person writing 'Re: Undeliverable…' is a person", () => {
    expect(mailKind({ from: "Riya <riya@acme.dev>", subject: "Re: Undeliverable: your mail" }).isBounce).toBe(false);
    expect(mailKind({ from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>", subject: "Delivery Status Notification (Failure)" }).isBounce).toBe(true);
    expect(mailKind({ from: "riya@acme.dev", subject: "Read: hi", headers: [{ name: "Content-Type", value: "multipart/report; report-type=disposition-notification" }] })).toMatchObject({ isReceipt: true, isBounce: false });
  });

  it("three dead addresses pause the mailbox and say why; the queue waits", async () => {
    const user = await newUser(app, { plan: "pro" });
    const { account: a, email } = await connect(user);
    const people = await Promise.all(Array.from({ length: 5 }, () => person()));
    for (const p of people.slice(0, 4)) await approved(user, p);
    await dispatchDue(new Date(Date.now() + 6 * MINUTE), NO_GAP);
    for (const p of people.slice(0, 3)) mail.bounce(email, mail.sentTo(p.email!)[0]);
    await syncMailbox(await account(a.id));
    expect(await account(a.id)).toMatchObject({ status: "paused", pauseReason: expect.stringMatching(/3 of your last 4 emails came back/) });
    expect((await notices(user)).some((n) => n.type === "mailbox" && /paused/.test(n.title))).toBe(true);
    // The user can still approve emails. They wait, and the app says why
    const draft = await user.agent.post("/api/outreach/drafts").send({ contactId: people[4].id });
    const ok = await user.agent.post(`/api/outreach/messages/${draft.body.message.id}/approve`).send({ sendNow: true }).expect(200);
    expect(ok.body.note).toMatch(/is paused/);
    const next = ok.body.message as { id: string };
    await dispatchDue(new Date(Date.now() + 6 * MINUTE), NO_GAP);
    expect((await message(next.id)).status).toBe("scheduled");
    // The user has a look and starts it again: old bounces don't pause it a second time
    await user.agent.patch(`/api/mailboxes/${a.id}`).send({ status: "active" }).expect(200);
    await dispatchDue(new Date(Date.now() + 7 * MINUTE), NO_GAP);
    expect((await message(next.id)).status).toBe("sent");
    expect((await account(a.id)).status).toBe("active");
  });

  it("two complaints pause it too", async () => {
    const user = await newUser(app, { plan: "pro" });
    const { account: a, email } = await connect(user);
    const people = await Promise.all([person(), person()]);
    for (const p of people) await approved(user, p);
    await dispatchDue(new Date(Date.now() + 6 * MINUTE), NO_GAP);
    for (const p of people) mail.reply(email, mail.sentTo(p.email!)[0], "This is spam. Reported.", { at: later() });
    await syncMailbox(await account(a.id));
    expect(await account(a.id)).toMatchObject({ status: "paused", pauseReason: expect.stringMatching(/complained/) });
    expect(await blocked(people[0].email!)).toMatchObject([{ reason: "complaint", scope: "platform" }]);
  });
});

describe("no answer gets lost", () => {
  it.each(["gmail", "outlook"] as const)("reads every page (%s)", async (provider) => {
    const s = await wrote(provider);
    mail.pageSize = 3;
    for (let i = 0; i < 8; i++) mail.box(s.email).add({ headers: { From: `news${i}@shop.example`, To: s.email, Subject: `Sale ${i}`, "Message-ID": `<n${i}@shop.example>` }, text: "50% off", at: later() });
    mail.reply(s.email, s.sent, "Yes, let's talk!", { at: later() });
    expect((await s.read()).handled).toBe(1);
    expect(await s.answers()).toHaveLength(1);
  });

  it("only opens mail that has to do with our emails", async () => {
    const s = await wrote();
    const box = mail.box(s.email);
    const bank = box.add({ headers: { From: "bank@bank.example", To: s.email, Subject: "Your statement", "Message-ID": "<b1@bank.example>" }, text: "Private", at: later() });
    mail.reply(s.email, s.sent, "Sure!", { at: later() });
    mail.calls = [];
    await s.read();
    expect(mail.calls.filter((c) => c.path.endsWith(bank.id) && /format=full/.test(c.url))).toHaveLength(0);
    expect(mail.calls.filter((c) => /format=full/.test(c.url))).toHaveLength(1);
  });

  it("a message deleted in the meantime doesn't block the ones after it", async () => {
    const s = await wrote();
    const gone = mail.reply(s.email, s.sent, "Oops, wrong person", { from: "x@y.example", at: later() });
    gone.gone = true;
    mail.reply(s.email, s.sent, "Yes, let's talk!", { at: later() });
    await s.read();
    expect((await s.answers()).map((r) => r.category)).toEqual(["interested"]);
    expect((await s.read()).handled).toBe(0);
  });

  it("Gmail forgot the history: everything recent is listed instead", async () => {
    const s = await wrote();
    mail.pageSize = 4;
    for (let i = 0; i < 9; i++) mail.box(s.email).add({ headers: { From: `n${i}@shop.example`, To: s.email, Subject: "x", "Message-ID": `<m${i}@shop.example>` }, text: "x", at: later() });
    mail.reply(s.email, s.sent, "Sounds great, are you free on Friday?", { at: later() });
    mail.box(s.email).oldestHistory = mail.box(s.email).history + 1;
    expect((await s.read()).handled).toBe(1);
    expect((await account(s.account.id)).syncCursor).toBe(String(mail.box(s.email).history));
    mail.box(s.email).oldestHistory = 0;
    expect((await s.read()).handled).toBe(0);
  });

  it("an outage in the middle leaves our place where it was, so nothing is skipped", async () => {
    const s = await wrote();
    const before = (await account(s.account.id)).syncCursor;
    mail.reply(s.email, s.sent, "Interested, call me", { at: later() });
    const opening = /GET .*messages\/.+/;
    mail.trouble(opening, { status: 503 });
    expect(await trySync(await account(s.account.id))).toBe(false);
    mail.trouble(opening, { first: () => {} }); // the headers arrive this time,
    mail.trouble(opening, { status: 503 }); // the text doesn't
    expect(await trySync(await account(s.account.id))).toBe(false);
    expect(await account(s.account.id)).toMatchObject({ syncCursor: before, status: "active", syncError: expect.any(String) });
    expect(await trySync(await account(s.account.id))).toBe(true);
    expect(await s.answers()).toHaveLength(1);
    expect((await account(s.account.id)).syncError).toBeNull();
  });

  it("two looks at the same time save it once", async () => {
    const s = await wrote();
    mail.reply(s.email, s.sent, "Sounds great!", { at: later() });
    const a = await account(s.account.id);
    await Promise.all([syncMailbox({ ...a }), syncMailbox({ ...a }), syncMailbox({ ...a })]);
    expect(await s.answers()).toHaveLength(1);
    expect((await notices(s.user)).filter((n) => n.type === "reply")).toHaveLength(1);
  });

  it("an Outlook mailbox with a thousand new messages is read to the end", async () => {
    const s = await wrote("outlook");
    const box = mail.box(s.email);
    for (let i = 0; i < 1010; i++) box.add({ headers: { From: `n${i}@shop.example`, To: s.email, Subject: "x", "Message-ID": `<o${i}@shop.example>` }, text: "x", at: new Date(Date.now() + i * 1000) });
    mail.reply(s.email, s.sent, "Yes! When can you start?", { at: new Date(Date.now() + 1100 * 1000) });
    const now = new Date(Date.now() + 9 * HOUR);
    expect((await syncMailbox(await account(s.account.id), now)).more).toBe(false);
    expect(await s.answers()).toHaveLength(1);
    expect((await account(s.account.id)).lastSyncedAt).toEqual(now);
  });

  it("more than one look can take in? The next one carries on where it stopped", async () => {
    const s = await wrote("outlook");
    const box = mail.box(s.email);
    mail.pageSize = 2; // 200 messages a look
    for (let i = 0; i < 210; i++) box.add({ headers: { From: `n${i}@shop.example`, To: s.email, Subject: "x", "Message-ID": `<p${i}@shop.example>` }, text: "x", at: new Date(Date.now() + i * 1000) });
    mail.reply(s.email, s.sent, "Yes! When can you start?", { at: new Date(Date.now() + 300 * 1000) });
    const now = new Date(Date.now() + 9 * HOUR);
    expect((await syncMailbox(await account(s.account.id), now)).more).toBe(true);
    expect(await s.answers()).toHaveLength(0);
    expect((await account(s.account.id)).lastSyncedAt! < now).toBe(true);
    expect((await syncMailbox(await account(s.account.id), now)).more).toBe(false);
    expect(await s.answers()).toHaveLength(1);
  });

  it.each(["gmail", "outlook"] as const)("a new email that crossed our second one belongs to the first (%s)", async (provider) => {
    const s = await wrote(provider);
    mail.reply(s.email, s.sent, "Hi Asha, happy to talk. Call me on Monday.", { newThread: true, subject: "Your email", at: later() });
    // We hadn't read it when another email to them left
    const second = await approved(s.user, s.to, { jobId: (await job(s.to.companyId, "Crossed Paths Engineer")).id, confirm: ["already_emailed"] });
    await db.update(schema.messages).set({ status: "sent", sentAt: new Date(Date.now() + 3 * HOUR), providerThreadId: "elsewhere" }).where(eq(schema.messages.id, second.id));
    await s.read();
    const [answer] = await s.answers();
    expect(answer.messageId).toBe(s.first.id);
    expect((await s.followup()).status).toBe("cancelled");
  });

  it("an answer in the spam folder is found, but a possible fake only counts for this user", async () => {
    const s = await wrote();
    mail.reply(s.email, s.sent, "Remove me from your list", { labels: ["SPAM"], at: later() });
    await s.read();
    expect((await s.answers())[0].category).toBe("opted_out");
    expect(await blocked(s.to.email!)).toMatchObject([{ scope: "user" }]);
    const other = await newUser(app);
    expect((await other.agent.post("/api/outreach/drafts").send({ contactId: s.to.id })).status).toBe(201);
  });

  it.each([
    ["TRASH", "as it comes in"],
    ["TRASH", "from the list, when Gmail forgot the history"],
    ["SPAM", "from the list, when Gmail forgot the history"],
  ])("an answer in %s still stops the follow-ups, read %s", async (label, how) => {
    const s = await wrote();
    mail.reply(s.email, s.sent, "Thanks, but we aren't hiring right now.", { labels: [label], at: later() });
    if (how.startsWith("from the list")) mail.box(s.email).oldestHistory = mail.box(s.email).history + 1;
    expect((await s.read()).handled).toBe(1);
    expect((await s.answers()).map((r) => r.category)).toEqual(["rejected"]);
    expect((await s.followup()).status).toBe("cancelled");
  });

  it("leaves out our own mail, read receipts, and mail from before we wrote", async () => {
    const s = await wrote();
    mail.reply(s.email, s.sent, "note to self", { from: s.email, at: later() });
    mail.reply(s.email, s.sent, "Your message was read", { headers: { "Content-Type": "multipart/report; report-type=disposition-notification" }, at: later() });
    mail.reply(s.email, s.sent, "Our old conversation", { newThread: true, at: new Date(Date.now() - DAY) });
    await s.read();
    expect(await s.answers()).toHaveLength(0);
    expect((await s.followup()).status).toBe("planned");
  });

  it("every mailbox is read each hour, also without a push from Google or Microsoft", async () => {
    const s = await wrote();
    await db.update(schema.emailAccounts).set({ status: "error" }).where(and(eq(schema.emailAccounts.status, "active")));
    await db.update(schema.emailAccounts).set({ status: "active", lastSyncedAt: new Date(Date.now() - 2 * HOUR) }).where(eq(schema.emailAccounts.id, s.account.id));
    mail.reply(s.email, s.sent, "Yes please", { at: later() });
    expect(await syncAll()).toEqual({ mailboxes: 1, failed: 0 });
    expect(await s.answers()).toHaveLength(1);
    expect(await syncAll()).toEqual({ mailboxes: 0, failed: 0 });
  });

  it("an answer proves that an email we lost track of did leave", async () => {
    const user = await newUser(app);
    const { account: a, email } = await connect(user);
    const to = await person();
    const m = await approved(user, to);
    mail.trouble(/POST .*send$/, { lost: true });
    await dispatchDue(new Date(Date.now() + 6 * MINUTE), NO_GAP);
    expect((await message(m.id)).status).toBe("sending");
    const [sent] = mail.sentTo(to.email!) as Mail[];
    mail.reply(email, sent, "Happy to talk!", { at: later() });
    await syncMailbox(await account(a.id));
    const [r] = await db.select().from(schema.replies).where(eq(schema.replies.userId, user.id));
    expect(r.messageId).toBe(m.id);
  });
});
