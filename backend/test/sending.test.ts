import { and, asc, eq } from "drizzle-orm";
import { isInSendWindow, PLAN_LIMITS } from "shared";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, pool, schema } from "db";
import { decodeWords, mail } from "./mailServer";
import { account, after, approved, campaign, colleague, connect, DAY, HOUR, job, message, MINUTE, newUser, NO_GAP, notices, person, quiet, until, workday, workdayAfter } from "./helpers";

vi.mock("../src/lib/http", async (orig) => ({ ...(await orig<object>()), httpFetch: (await import("./mailServer")).fakeFetch }));
vi.mock("../src/services/usage", async (orig) => {
  const real = await orig<typeof import("../src/services/usage")>();
  return { ...real, countSend: vi.fn(real.countSend) };
});

const { createApp } = await import("../src/app");
const { dispatchDue, recoverStuck } = await import("../src/services/dispatch");
const { ingestInbound } = await import("../src/services/replies");
const { setSendingSwitch } = await import("../src/services/platform");
const { writeDueFollowups } = await import("../src/services/followups");
const { ensureFollowups } = await import("../src/services/sequencer");
const { countSend } = await import("../src/services/usage");
const { saveResume, deleteResume } = await import("../src/lib/storage");
const { makePdf } = await import("./pdf");
const { config } = await import("../src/config");
Object.assign(config, { GOOGLE_CLIENT_ID: "test-google", GOOGLE_CLIENT_SECRET: "test-google-secret" });
const app = createApp();

const setup = async (provider: "gmail" | "outlook" = "gmail", o: { plan?: "trial" | "pro"; dailyLimit?: number } = {}) => {
  const user = await newUser(app, o);
  const box = await connect(user, provider, o);
  return { user, ...box, to: await person() };
};
const go = (at: Date, gap = NO_GAP) => dispatchDue(at, gap);
/** Just after the five minutes to undo. "Send now" goes at any hour. */
const soon = () => new Date(Date.now() + 6 * MINUTE);

beforeEach(quiet);
afterAll(() => pool.end());

describe("every email leaves once", () => {
  it.each(["gmail", "outlook"] as const)("two workers at the same moment send one %s email", async (provider) => {
    const { user, to } = await setup(provider);
    const m = await approved(user, to);
    mail.trouble(/POST .*send$/, { first: () => new Promise((ok) => setTimeout(ok, 300)) });
    const reports = await Promise.all([go(soon()), go(soon()), go(soon())]);
    expect(reports.reduce((n, r) => n + r.sent, 0)).toBe(1);
    expect(mail.sentTo(to.email!)).toHaveLength(1);
    expect((await message(m.id)).status).toBe("sent");
  });

  it("a second run while the first is still sending leaves the email alone", async () => {
    const { user, to } = await setup();
    await approved(user, to);
    let second: Awaited<ReturnType<typeof go>> | undefined;
    mail.trouble(/POST .*send$/, { first: async () => void (second = await go(soon())) });
    await go(soon());
    expect(second).toMatchObject({ sent: 0 });
    expect(mail.sentTo(to.email!)).toHaveLength(1);
  });

  it.each(["gmail", "outlook"] as const)("%s took the email but the answer got lost: it's found in the Sent folder, not sent again", async (provider) => {
    const { user, to } = await setup(provider);
    const m = await approved(user, to);
    mail.trouble(/POST .*send$/, { lost: true });
    expect((await go(soon())).sent).toBe(0);
    expect((await message(m.id)).status).toBe("sending");
    await go(after(soon(), 3 * MINUTE));
    const found = await message(m.id);
    expect(found.status).toBe("sent");
    expect(found.providerMessageId).toBe(mail.sentTo(to.email!)[0].id);
    await go(after(soon(), HOUR));
    await go(after(soon(), DAY));
    expect(mail.sentTo(to.email!)).toHaveLength(1);
  });

  it.each(["gmail", "outlook"] as const)("the line dropped before %s got it: sent once, after making sure it isn't in the Sent folder", async (provider) => {
    const { user, to, box } = await setup(provider);
    const m = await approved(user, to);
    mail.trouble(/POST .*send$/, { dropped: true });
    await go(soon());
    await go(after(soon(), 3 * MINUTE));
    expect((await message(m.id)).status).toBe("sending"); // Sent folders can be a little behind, so not yet
    await go(after(soon(), 12 * MINUTE));
    await go(after(soon(), 13 * MINUTE));
    expect((await message(m.id)).status).toBe("sent");
    expect(mail.sentTo(to.email!)).toHaveLength(1);
    expect(box.drafts).toHaveLength(0); // and no copy left in Drafts
  });

  it("a crash right after the email was handed over doesn't send it again", async () => {
    const { user, to, box } = await setup();
    const m = await approved(user, to);
    await go(soon());
    // As if the process died before it could write down that the email left
    await db.update(schema.messages).set({ status: "sending", claimedAt: soon(), sentAt: null, providerMessageId: null }).where(eq(schema.messages.id, m.id));
    await go(after(soon(), 5 * MINUTE));
    expect(await message(m.id)).toMatchObject({ status: "sent", providerMessageId: box.sent[0].id });
    expect(mail.sentTo(to.email!)).toHaveLength(1);
  });

  it("asks the user when nobody can say if it left", async () => {
    const { user, to } = await setup();
    const m = await approved(user, to);
    mail.trouble(/POST .*send$/, { lost: true });
    mail.trouble(/GET .*messages$/, { status: 503 }, 99);
    await go(soon());
    await go(after(soon(), HOUR));
    expect((await message(m.id)).status).toBe("sending");
    await go(after(soon(), DAY + HOUR));
    const held = await message(m.id);
    expect(held.status).toBe("held");
    expect(held.holdReasons[0]).toMatchObject({ code: "unconfirmed_send", canConfirm: true });
    expect((await notices(user)).some((x) => x.type === "attention")).toBe(true);
    // Approving it again needs a clear yes, because it may be the second copy
    const again = await user.agent.post(`/api/outreach/messages/${m.id}/approve`).send({ sendNow: true });
    expect(again.status).toBe(409);
    expect(again.body.details.needsConfirmation[0].code).toBe("unconfirmed_send");
    expect((await user.agent.post(`/api/outreach/messages/${m.id}/approve`).send({ sendNow: true, confirm: ["unconfirmed_send"] })).status).toBe(200);
  });

  it("a failure in the bookkeeping afterwards doesn't bring the email back", async () => {
    const { user, to } = await setup();
    const m = await approved(user, to);
    vi.mocked(countSend).mockRejectedValueOnce(new Error("database is busy"));
    await go(soon());
    expect((await message(m.id)).status).toBe("sent");
    await go(after(soon(), DAY));
    expect(mail.sentTo(to.email!)).toHaveLength(1);
  });

  it("gives up after a few lost tries and asks, instead of trying forever", async () => {
    const { user, to } = await setup();
    const m = await approved(user, to);
    mail.trouble(/POST .*send$/, { dropped: true }, 99);
    let at = soon();
    for (let i = 0; i < 8; i++) {
      await go(at);
      at = after(at, 12 * MINUTE);
    }
    expect(await message(m.id)).toMatchObject({ status: "held", attempts: 3 });
    expect(mail.sentTo(to.email!)).toHaveLength(0);
  });
});

describe("stop means stop", () => {
  it("cancelling works until the moment of sending", async () => {
    const { user, to } = await setup();
    const m = await approved(user, to);
    expect((await user.agent.post(`/api/outreach/messages/${m.id}/cancel`)).status).toBe(200);
    await go(soon());
    expect(mail.sentTo(to.email!)).toHaveLength(0);
    const gone = await approved(user, await person());
    await go(soon());
    const late = await user.agent.post(`/api/outreach/messages/${gone.id}/cancel`);
    expect(late.status).toBe(409);
    expect(late.body.error).toMatch(/already sent/);
    expect((await message(gone.id)).status).toBe("sent");
  });

  it("cancelling and pausing while others are being sent really stops this one", async () => {
    const a = await setup();
    const b = await setup();
    const first = await approved(a.user, a.to);
    await db.update(schema.messages).set({ scheduledAt: new Date(Date.now() - HOUR) }).where(eq(schema.messages.id, first.id));
    const mine = await approved(b.user, b.to);
    mail.trouble(/POST .*send$/, {
      first: async () => {
        await b.user.agent.post(`/api/outreach/messages/${mine.id}/cancel`);
        await b.user.agent.post("/api/sending/pause");
      },
    });
    await go(soon());
    expect(mail.sentTo(b.to.email!).length + mail.sentTo(a.to.email!).length).toBeLessThanOrEqual(2);
    // Either it had left before the click (and the click said so), or it never leaves
    const now = await message(mine.id);
    expect(mail.sentTo(b.to.email!)).toHaveLength(now.status === "sent" ? 1 : 0);
  });

  it("once 'pause' answers, nothing more leaves", async () => {
    const { user } = await setup();
    for (let i = 0; i < 4; i++) await approved(user, await person());
    let leftAtPause = -1;
    mail.trouble(/POST .*send$/, {
      first: () => {
        void user.agent.post("/api/sending/pause").then(() => (leftAtPause = mail.requests(/POST .*send$/).length));
        return new Promise((ok) => setTimeout(ok, 400));
      },
    });
    await go(soon());
    await until(async () => leftAtPause >= 0);
    await go(after(soon(), HOUR));
    expect(mail.requests(/POST .*send$/)).toHaveLength(leftAtPause);
    expect(leftAtPause).toBeLessThan(4);
  });

  it("the platform switch stops everybody at once, and sending resumes where it was", async () => {
    const { user, to } = await setup();
    const m = await approved(user, to);
    await setSendingSwitch({ off: true, reason: "Checking something", by: "test" });
    try {
      expect(await go(soon())).toMatchObject({ sent: 0 });
      expect((await user.agent.get("/api/sending")).body).toMatchObject({ platformOff: true, platformReason: "Checking something" });
    } finally {
      await setSendingSwitch({ off: false, reason: "", by: "test" });
    }
    expect((await message(m.id)).status).toBe("scheduled");
    expect((await go(soon())).sent).toBe(1);
  });
});

describe("five minutes to change your mind", () => {
  it("nothing leaves before the five minutes are over, not even 'send now'", async () => {
    const { user, to } = await setup();
    const m = await approved(user, to, { sendNow: true });
    expect(m.scheduledAt!.getTime() - m.approvedAt!.getTime()).toBeGreaterThanOrEqual(5 * MINUTE);
    await go(new Date(Date.now() + 4 * MINUTE));
    expect(mail.sentTo(to.email!)).toHaveLength(0);
    // Even when something put it earlier in the queue
    await db.update(schema.messages).set({ scheduledAt: new Date(Date.now() - HOUR) }).where(eq(schema.messages.id, m.id));
    await go(new Date(Date.now() + 4 * MINUTE));
    expect(mail.sentTo(to.email!)).toHaveLength(0);
    await go(soon());
    expect(mail.sentTo(to.email!)).toHaveLength(1);
  });

  it("undo puts it back in the list; a late undo says it's gone", async () => {
    const { user, to } = await setup();
    const m = await approved(user, to);
    expect((await user.agent.post(`/api/outreach/messages/${m.id}/undo`)).body.message.status).toBe("pending_approval");
    await go(soon());
    expect(mail.sentTo(to.email!)).toHaveLength(0);
    await user.agent.post(`/api/outreach/messages/${m.id}/approve`).send({ sendNow: true });
    await go(soon());
    const late = await user.agent.post(`/api/outreach/messages/${m.id}/undo`);
    expect(late.status).toBe(409);
    expect((await message(m.id)).status).toBe("sent");
  });

  it("changing an approved email starts the five minutes again", async () => {
    const { user, to } = await setup();
    const m = await approved(user, to);
    await db.update(schema.messages).set({ approvedAt: new Date(Date.now() - HOUR), scheduledAt: new Date(Date.now() + MINUTE) }).where(eq(schema.messages.id, m.id));
    const res = await user.agent.patch(`/api/outreach/messages/${m.id}`).send({ body: `${m.body}\n\nOne more thing: I love your docs.` });
    expect(res.status).toBe(200);
    expect(res.body.message.status).toBe("scheduled");
    expect(new Date(res.body.message.scheduledAt).getTime()).toBeGreaterThan(Date.now() + 4 * MINUTE);
  });
});

describe("one last look before it leaves", () => {
  const nothingSent = async (to: { email: string | null }, id: string, status: string) => {
    expect(mail.sentTo(to.email!)).toHaveLength(0);
    const m = await message(id);
    expect(m.status).toBe(status);
    return m;
  };

  it("they answered in the meantime", async () => {
    const { user, account: a, to } = await setup("gmail", { plan: "pro" });
    const c = await campaign(user.id);
    const first = await approved(user, to);
    await db.update(schema.messages).set({ campaignId: c.id }).where(eq(schema.messages.id, first.id));
    await go(soon());
    const [sent] = mail.sentTo(to.email!);
    const [next] = await db.select().from(schema.messages).where(eq(schema.messages.parentId, first.id));
    expect(next.status).toBe("planned");
    await ingestInbound(a, { providerMessageId: "x1", threadId: sent.threadId, from: to.email!, subject: "Re: hi", body: "Sounds good, let's talk next week.", receivedAt: after(soon(), MINUTE), isBounce: false });
    expect(await message(next.id)).toMatchObject({ status: "cancelled", error: "They replied" });
  });

  it("the user moved it on in the tracker", async () => {
    const { user, to } = await setup("gmail", { plan: "pro" });
    const m = await approved(user, to);
    const move = async (stage: string) => (await user.agent.patch(`/api/crm/applications/${m.applicationId}`).send({ stage })).body;
    expect(await move("interview")).toMatchObject({ application: { stage: "interview" }, stopped: 1 });
    expect(await message(m.id)).toMatchObject({ status: "cancelled", error: "You moved this to Interview" });
    expect(await move("rejected")).toMatchObject({ stopped: 0 });
  });

  it("the user took it out of the tracker, and who was written to is still known", async () => {
    const { user, to } = await setup("gmail", { plan: "pro" });
    const c = await campaign(user.id);
    const first = await approved(user, to);
    await db.update(schema.messages).set({ campaignId: c.id }).where(eq(schema.messages.id, first.id));
    await go(soon());
    const [next] = await db.select().from(schema.messages).where(eq(schema.messages.parentId, first.id));
    await user.agent.delete(`/api/crm/applications/${first.applicationId}`).expect(200);
    expect(await message(next.id)).toMatchObject({ status: "cancelled", error: "You took this out of your tracker", applicationId: null });
    expect(await message(first.id)).toMatchObject({ status: "sent", applicationId: null });
    // Writing to the same person again is not a first email
    const again = await user.agent.post("/api/outreach/drafts").send({ contactId: to.id });
    const said = await user.agent.post(`/api/outreach/messages/${again.body.message.id}/approve`).send({ sendNow: true });
    expect(said.status).toBe(409);
    expect(said.body.details.needsConfirmation.map((x: { code: string }) => x.code)).toContain("already_emailed");
  });

  it("the address asked not to be emailed", async () => {
    const { user, to } = await setup();
    const m = await approved(user, to);
    await db.insert(schema.suppressions).values({ userId: user.id, email: to.email!, reason: "manual" });
    await go(soon());
    const gone = await nothingSent(to, m.id, "cancelled");
    expect(gone.error).toBeTruthy();
  });

  it("the address turned out not to exist", async () => {
    const { user, to } = await setup();
    const m = await approved(user, to);
    await db.update(schema.contacts).set({ emailStatus: "invalid" }).where(eq(schema.contacts.id, to.id));
    await go(soon());
    expect((await nothingSent(to, m.id, "held")).holdReasons[0]).toMatchObject({ code: "bad_address", canConfirm: false });
  });

  it("the job was taken down", async () => {
    const { user, to } = await setup();
    const j = await job(to.companyId, to.company.name);
    const m = await approved(user, to, { jobId: j.id });
    await db.update(schema.jobs).set({ closedAt: new Date() }).where(eq(schema.jobs.id, j.id));
    await go(soon());
    expect((await nothingSent(to, m.id, "held")).holdReasons[0].code).toBe("job_closed");
    // The user may still want to write: they say so, once, for this text
    const ask = await user.agent.post(`/api/outreach/messages/${m.id}/approve`).send({ sendNow: true });
    expect(ask.status).toBe(409);
    expect(ask.body.details.needsConfirmation.map((x: { code: string }) => x.code)).toEqual(["job_closed"]);
    expect((await user.agent.post(`/api/outreach/messages/${m.id}/approve`).send({ sendNow: true, confirm: ["job_closed"] })).status).toBe(200);
    await go(soon());
    expect(mail.sentTo(to.email!)).toHaveLength(1);
  });

  it("a placeholder is left in the text", async () => {
    const { user, to } = await setup();
    const m = await approved(user, to);
    await db.update(schema.messages).set({ body: "Hi Riya,\n\nI'm [Your Name] and I'd love to help {{company}}." }).where(eq(schema.messages.id, m.id));
    await go(soon());
    expect((await nothingSent(to, m.id, "held")).holdReasons.map((h) => h.code)).toContain("placeholder_left");
    const res = await user.agent.post(`/api/outreach/messages/${m.id}/approve`).send({ sendNow: true, confirm: ["placeholder_left"] });
    expect(res.status).toBe(400); // can't be waved through
  });

  it("the resume that should be attached is gone", async () => {
    const { user, to } = await setup();
    await saveResume(user.id, makePdf(["Asha Verma"]));
    const m = await approved(user, to);
    await db.update(schema.messages).set({ attachResume: true }).where(eq(schema.messages.id, m.id));
    await deleteResume(user.id);
    await go(soon());
    expect((await nothingSent(to, m.id, "held")).holdReasons[0].message).toMatch(/resume/i);
  });

  it("an unconfirmed address needs the user's yes", async () => {
    const { user } = await setup();
    const to = await person({ emailStatus: "catch_all", emailConfidence: 60 });
    const draft = await user.agent.post("/api/outreach/drafts").send({ contactId: to.id });
    const ask = await user.agent.post(`/api/outreach/messages/${draft.body.message.id}/approve`).send({ sendNow: true });
    expect(ask.status).toBe(409);
    expect(ask.body.details.needsConfirmation[0].code).toBe("address_unverified");
    await user.agent.post(`/api/outreach/messages/${draft.body.message.id}/approve`).send({ sendNow: true, confirm: ["address_unverified"] }).expect(200);
    await go(soon());
    expect(mail.sentTo(to.email!)).toHaveLength(1);
  });
});

describe("good hours only", () => {
  it("an email that comes up at night waits for the next morning on their clock", async () => {
    const { user, to } = await setup();
    const m = await approved(user, to, { sendNow: false });
    expect(isInSendWindow("Asia/Kolkata", m.scheduledAt!)).toBe(true);
    const night = workday(5, 3);
    await go(night);
    expect(mail.sentTo(to.email!)).toHaveLength(0);
    const moved = await message(m.id);
    expect(moved.status).toBe("scheduled");
    expect(moved.scheduledAt! > night).toBe(true);
    expect(isInSendWindow("Asia/Kolkata", moved.scheduledAt!)).toBe(true);
  });

  it("not on weekends either", async () => {
    const { user, to } = await setup();
    const m = await approved(user, to, { sendNow: false });
    let sunday = workday(8, 11);
    while (sunday.getUTCDay() !== 0) sunday = after(sunday, DAY);
    await go(sunday);
    expect(mail.sentTo(to.email!)).toHaveLength(0);
    expect((await message(m.id)).status).toBe("scheduled");
  });

  it("'send now' is about now: a day later it waits for a good hour like any other", async () => {
    const { user, to } = await setup();
    const m = await approved(user, to, { sendNow: true });
    await user.agent.post("/api/sending/pause");
    await go(soon());
    await user.agent.post("/api/sending/resume");
    await go(workday(3, 2));
    expect(mail.sentTo(to.email!)).toHaveLength(0);
    expect(isInSendWindow("Asia/Kolkata", (await message(m.id)).scheduledAt!)).toBe(true);
  });
});

describe("limits", () => {
  it("counts the last 24 hours, not the calendar day", async () => {
    const { user } = await setup("gmail", { dailyLimit: 2 });
    for (let i = 0; i < 3; i++) await approved(user, await person(), { sendNow: false });
    const late = workday(10, 16);
    expect((await go(late)).sent).toBe(2);
    // Next morning is another day on the calendar, but only 18 hours later
    const morning = workday(11, 10);
    expect((await go(morning)).sent).toBe(0);
    let at = morning;
    for (let i = 0; i < 6 && (await db.select().from(schema.messages).where(and(eq(schema.messages.userId, user.id), eq(schema.messages.status, "sent")))).length < 3; i++) await go((at = after(at, DAY)));
    expect((await db.select().from(schema.messages).where(and(eq(schema.messages.userId, user.id), eq(schema.messages.status, "sent")))).length).toBe(3);
  });

  it("a second mailbox doesn't double what the plan allows", async () => {
    const { user, account: a } = await setup("gmail", { plan: "trial" });
    const b = await connect(user, "gmail");
    const at = workday(12);
    const max = PLAN_LIMITS.trial.dailySends;
    await db.insert(schema.messages).values(
      Array.from({ length: max - 1 }, (_, i) => ({ userId: user.id, emailAccountId: a.id, toEmail: `x${i}@full.dev`, kind: "cold" as const, subject: "s", body: "b", status: "sent" as const, sentAt: after(at, -HOUR), trackingId: `lim${i}-${Math.random()}` })),
    );
    for (let i = 0; i < 3; i++) {
      const m = await approved(user, await person(), { sendNow: false });
      await db.update(schema.messages).set({ emailAccountId: b.account.id }).where(eq(schema.messages.id, m.id));
    }
    let sent = 0;
    for (let i = 0; i < 3; i++) sent += (await go(after(at, i * MINUTE))).sent;
    expect(sent).toBe(1);
  });

  it("connecting the same address again doesn't start a fresh allowance", async () => {
    const { user, email } = await setup("gmail", { dailyLimit: 1 });
    await approved(user, await person(), { sendNow: false });
    const at = workday(13);
    expect((await go(at)).sent).toBe(1);
    const other = await newUser(app);
    await connect(other, "gmail", { email, dailyLimit: 1 });
    await approved(other, await person(), { sendNow: false });
    expect((await go(after(at, MINUTE))).sent).toBe(0);
  });

  it("answers to people who wrote back go out even when the day is full", async () => {
    const { user, to, account: a } = await setup("gmail", { dailyLimit: 1 });
    const first = await approved(user, to);
    await go(soon());
    const [sent] = mail.sentTo(to.email!);
    const { reply } = (await ingestInbound(a, { providerMessageId: "x2", threadId: sent.threadId, from: to.email!, subject: `Re: ${first.subject}`, body: "Happy to chat, when are you free?", receivedAt: after(soon(), MINUTE), isBounce: false })) as { reply: { id: string } };
    const res = await user.agent.post(`/api/inbox/${reply.id}/respond`).send({ body: "Thank you, Riya! Would Tuesday work?" });
    expect(res.status).toBe(201);
    expect(new Date(res.body.message.scheduledAt).getTime()).toBeLessThan(Date.now() + 6 * MINUTE); // now, not at ten tomorrow
    await go(after(soon(), MINUTE));
    expect(mail.sentTo(to.email!)).toHaveLength(2);
  });

  it("one paused user with a long queue doesn't keep others waiting", async () => {
    const busy = await setup();
    await db.insert(schema.messages).values(Array.from({ length: 300 }, (_, i) => ({ userId: busy.user.id, emailAccountId: busy.account.id, toEmail: `q${i}@queue.dev`, kind: "cold" as const, subject: "s", body: "b", status: "scheduled" as const, approvedBy: "user" as const, approvedAt: new Date(Date.now() - DAY), scheduledAt: new Date(Date.now() - DAY), trackingId: `q${i}-${Math.random()}` })));
    await busy.user.agent.post("/api/sending/pause");
    const { user, to } = await setup();
    await approved(user, to);
    await go(soon());
    expect(mail.sentTo(to.email!)).toHaveLength(1);
  });

  it("keeps a random gap between two emails from one mailbox", async () => {
    const { user } = await setup("gmail", { plan: "pro" });
    for (let i = 0; i < 3; i++) await approved(user, await person(), { sendNow: false });
    const at = workday(14);
    const gap = { minGapSeconds: 90, maxGapSeconds: 90 };
    expect((await go(at, gap)).sent).toBe(1);
    expect((await go(after(at, 30_000), gap)).sent).toBe(0);
    expect((await go(after(at, 91_000), gap)).sent).toBe(1);
    expect((await go(after(at, 92_000), gap)).sent).toBe(0);
    expect((await go(after(at, 200_000), gap)).sent).toBe(1);
  });

  it("one stranger a day and three a week is the most a person hears from Miso", async () => {
    const to = await person();
    const at = workday(15);
    let sent = 0;
    for (let i = 0; i < 5; i++) {
      const { user } = await setup();
      await approved(user, to, { sendNow: false });
    }
    for (let d = 0; d < 7; d++) sent += (await go(after(at, d * DAY + (d + 1) * MINUTE))).sent;
    expect(sent).toBeLessThanOrEqual(3);
    expect(sent).toBeGreaterThanOrEqual(2);
    expect(mail.sentTo(to.email!)).toHaveLength(sent);
  });
});

describe("when Google or Microsoft says no", () => {
  const limit = { status: 403, json: { error: { code: 403, message: "User-rate limit exceeded. Retry after 2030-01-01T00:00:00.000Z", errors: [{ reason: "userRateLimitExceeded" }] } } };

  it("'too fast' makes the mailbox wait and leaves the queue alone", async () => {
    const { user, account: a } = await setup();
    const m1 = await approved(user, await person());
    const m2 = await approved(user, await person());
    mail.trouble(/POST .*send$/, { status: 429, json: { error: { code: 429, message: "Too many requests" } }, headers: { "retry-after": "1200" } });
    await go(soon());
    const box = await account(a.id);
    expect(box.status).toBe("active");
    expect(box.cooldownUntil! > new Date(Date.now() + 20 * MINUTE)).toBe(true);
    expect([(await message(m1.id)).status, (await message(m2.id)).status]).toEqual(["scheduled", "scheduled"]);
    expect((await go(after(soon(), 10 * MINUTE))).sent).toBe(0);
    expect((await go(after(soon(), 30 * MINUTE))).sent).toBe(2);
    expect((await account(a.id)).cooldownCount).toBe(0);
  });

  it("Gmail's limit comes as a 403, which isn't a lost login", async () => {
    const { user, account: a, to } = await setup();
    const m = await approved(user, to);
    mail.trouble(/POST .*send$/, limit);
    await go(soon());
    expect((await account(a.id)).status).toBe("active");
    expect((await message(m.id)).status).toBe("scheduled");
  });

  it("a revoked login holds the queue, and it goes out after reconnecting", async () => {
    const { user, account: a, to, box } = await setup();
    const m = await approved(user, to, { sendNow: false });
    const later = await approved(user, await person(), { sendNow: false });
    box.signedOut = true;
    const at = workday(16);
    await go(at);
    expect((await account(a.id)).status).toBe("error");
    expect([(await message(m.id)).status, (await message(later.id)).status]).toEqual(["scheduled", "scheduled"]);
    expect((await notices(user)).some((x) => x.type === "mailbox")).toBe(true);
    await go(after(at, HOUR));
    expect((await message(m.id)).status).toBe("scheduled");
    box.signedOut = false;
    await db.update(schema.emailAccounts).set({ status: "active" }).where(eq(schema.emailAccounts.id, a.id));
    expect((await go(after(at, 2 * HOUR))).sent).toBe(2);
  });

  it("an expired token is renewed on the way", async () => {
    const { user, account: a, to } = await setup();
    await approved(user, to);
    await db.update(schema.emailAccounts).set({ tokenExpiresAt: new Date(Date.now() - HOUR) }).where(eq(schema.emailAccounts.id, a.id));
    expect((await go(soon())).sent).toBe(1);
  });

  it("an email they refuse for good is held with their reason", async () => {
    const { user, to } = await setup();
    const m = await approved(user, to);
    mail.trouble(/POST .*send$/, { status: 400, json: { error: { code: 400, message: "Message too large", errors: [{ reason: "invalidArgument" }] } } });
    await go(soon());
    const held = await message(m.id);
    expect(held.status).toBe("held");
    expect(held.holdReasons[0].message).toContain("Message too large");
  });

  it("we never reached them: tries again later", async () => {
    const { user, to } = await setup();
    const m = await approved(user, to, { sendNow: false });
    mail.trouble(/POST .*send$/, { refused: true });
    const at = workday(17);
    await go(at);
    expect(await message(m.id)).toMatchObject({ status: "scheduled", attempts: 1 });
    await go(after(at, 20 * MINUTE));
    expect(mail.sentTo(to.email!)).toHaveLength(1);
  });

  it.each([
    ["the text", /PATCH .*\/messages\//],
    ["the attachment", /POST .*\/attachments$/],
  ])("an Outlook draft that couldn't take %s doesn't stay behind", async (_, step) => {
    const { user, to, account: a, box, email } = await setup("outlook");
    await approved(user, to);
    await go(soon());
    const [sent] = mail.sentTo(to.email!);
    const asked = mail.reply(email, sent, "Can you send me your resume?", { at: after(soon(), MINUTE) });
    const { reply } = (await ingestInbound(a, { providerMessageId: asked.id, threadId: asked.threadId, from: to.email!, subject: asked.headers.Subject, body: asked.text, receivedAt: asked.at, isBounce: false })) as { reply: { id: string } };
    await saveResume(user.id, makePdf(["Asha Verma"]));
    await user.agent.post(`/api/inbox/${reply.id}/respond`).send({ body: "Here it is!", attachResume: true }).expect(201);
    mail.trouble(step, { status: 503 });
    expect((await go(after(soon(), MINUTE))).sent).toBe(0);
    expect(box.drafts).toHaveLength(0);
    expect((await go(after(soon(), HOUR))).sent).toBe(1);
    expect(mail.sentTo(to.email!)).toHaveLength(2);
    expect(box.drafts).toHaveLength(0);
  });
});

describe("what the other side receives", () => {
  it("name and address are separate, and odd names stay one safe line", async () => {
    const { user } = await setup();
    const to = await person({ name: 'José "Pepe" Núñez, PhD' });
    await approved(user, to);
    await go(soon());
    const [m] = mail.sentTo(to.email!);
    expect(decodeWords(m.headers.To)).toBe(`José "Pepe" Núñez, PhD <${to.email}>`);
    expect(m.headers["List-Unsubscribe"]).toMatch(/^<https?:.*\/api\/t\/u\/[^>]+>$/);
    expect(m.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(m.html).toContain("/api/t/o/");
  });

  it.each(["gmail", "outlook"] as const)("a follow-up on %s goes to the same person, in the same conversation, with the first email's id", async (provider) => {
    const { user, to, email } = await setup(provider, { plan: "pro" });
    const c = await campaign(user.id);
    const first = await approved(user, to, { sendNow: false });
    await db.update(schema.messages).set({ campaignId: c.id }).where(eq(schema.messages.id, first.id));
    const at = workday(18);
    await go(at);
    const [planned] = await db.select().from(schema.messages).where(eq(schema.messages.parentId, first.id));
    const res = await user.agent.post(`/api/outreach/messages/${planned.id}/write`);
    expect(res.status).toBe(200);
    await user.agent.post(`/api/outreach/messages/${planned.id}/approve`).send({}).expect(200);
    await go(after((await message(planned.id)).scheduledAt!, MINUTE));
    const [one, two] = mail.sentTo(to.email!);
    expect(two, "the follow-up reached them, not the sender").toBeTruthy();
    for (const m of [one, two]) expect(m.headers["List-Unsubscribe"]).toMatch(/^<https?:.*\/api\/t\/u\/[^>]+>$/);
    expect(mail.sentTo(email)).toHaveLength(0);
    expect(two.threadId).toBe(one.threadId);
    expect(two.headers["In-Reply-To"]).toBe(one.headers["Message-ID"]);
    expect(decodeWords(two.headers.Subject)).toBe(`Re: ${decodeWords(one.headers.Subject)}`);
    expect((await message(planned.id)).providerMessageId).toBe(two.id); // also after Outlook moved it to Sent
  });

  it("an email Outlook won't put the unsubscribe link on still leaves, once", async () => {
    const { user, to } = await setup("outlook");
    await approved(user, to);
    mail.trouble(/PATCH .*messages\/[^/]+$/, { status: 400 }, 9);
    expect((await go(soon())).sent).toBe(1);
    expect(mail.sentTo(to.email!)).toHaveLength(1);
  });

  it("asks Outlook for permanent ids on every request", async () => {
    const { user, to } = await setup("outlook");
    await approved(user, to);
    await go(soon());
    const graph = mail.calls.filter((c) => c.url.startsWith("https://graph.microsoft.com"));
    expect(graph.length).toBeGreaterThan(1);
    expect(graph.every((c) => /ImmutableId/.test(c.headers.prefer ?? ""))).toBe(true);
  });

  it.each(["gmail", "outlook"] as const)("attaches the resume, small and large, on %s", async (provider) => {
    const { user, to, account: a } = await setup(provider);
    const first = await approved(user, to);
    await go(soon());
    const [sent] = mail.sentTo(to.email!);
    const { reply } = (await ingestInbound(a, { providerMessageId: `ask-${provider}`, threadId: sent.threadId, from: to.email!, subject: `Re: ${first.subject}`, body: "Can you send me your resume?", receivedAt: after(soon(), MINUTE), isBounce: false })) as { reply: { id: string } };
    const big = Buffer.concat([makePdf(["Asha Verma"]), Buffer.alloc(3.5 * 1024 * 1024, "%")]);
    for (const [file, body] of [[makePdf(["Asha Verma"]), "Here it is!"], [big, "And the long version."]] as const) {
      await saveResume(user.id, file);
      const res = await user.agent.post(`/api/inbox/${reply.id}/respond`).send({ body, attachResume: true });
      expect(res.status).toBe(201);
      await go(after(soon(), MINUTE));
      const last = mail.sentTo(to.email!).at(-1)!;
      expect(last.attachments).toEqual([{ name: "Asha_Verma_Resume.pdf", size: file.length }]);
      expect(last.headers["List-Unsubscribe"]).toBeUndefined(); // a personal answer
    }
  });
});

describe("follow-ups", () => {
  const started = async (o: { mode?: "approval" | "autopilot" } = {}) => {
    const s = await setup("gmail", { plan: "pro" });
    const c = await campaign(s.user.id, o);
    const first = await approved(s.user, s.to, { sendNow: false });
    await db.update(schema.messages).set({ campaignId: c.id }).where(eq(schema.messages.id, first.id));
    const at = workday(19);
    await go(at);
    const next = async () => (await db.select().from(schema.messages).where(and(eq(schema.messages.campaignId, c.id), eq(schema.messages.kind, "followup"))).orderBy(asc(schema.messages.step))).at(-1)!;
    return { ...s, c, first: await message(first.id), at, next };
  };

  it("the next one is on the calendar as soon as an email leaves, in a good hour, and only once", async () => {
    const s = await started();
    const next = await s.next();
    expect(next).toMatchObject({ status: "planned", step: 1, body: "", toEmail: s.to.email });
    const days = (next.scheduledAt!.getTime() - s.first.sentAt!.getTime()) / DAY;
    expect(days).toBeGreaterThanOrEqual(2.9);
    expect(days).toBeLessThan(6);
    expect(isInSendWindow("Asia/Kolkata", next.scheduledAt!)).toBe(true);
    await ensureFollowups(after(s.at, HOUR));
    await ensureFollowups(after(s.at, HOUR));
    expect(await db.select().from(schema.messages).where(eq(schema.messages.parentId, s.first.id))).toHaveLength(1);
  });

  it("a miss gets repaired", async () => {
    const s = await started();
    await db.update(schema.messages).set({ parentId: null, campaignId: null, status: "cancelled" }).where(eq(schema.messages.id, (await s.next()).id));
    await ensureFollowups(after(s.at, HOUR));
    const [again] = await db.select().from(schema.messages).where(eq(schema.messages.parentId, s.first.id));
    expect(again.status).toBe("planned");
  });

  it("is written the day before, after looking for an answer, and waits for a yes", async () => {
    const s = await started();
    const next = await s.next();
    await writeDueFollowups(after(next.scheduledAt!, -2 * DAY));
    expect((await message(next.id)).status).toBe("planned");
    await writeDueFollowups(after(next.scheduledAt!, -20 * HOUR));
    const written = await message(next.id);
    expect(written.status).toBe("pending_approval");
    expect(written.body.length).toBeGreaterThan(40);
    expect((await notices(s.user)).some((n) => n.type === "review")).toBe(true);
    // Nobody said yes: it doesn't go
    await go(after(next.scheduledAt!, HOUR));
    expect(mail.sentTo(s.to.email!)).toHaveLength(1);
  });

  it("an answer we hadn't read yet stops it at the last moment", async () => {
    const s = await started();
    const next = await s.next();
    await s.user.agent.post(`/api/outreach/messages/${next.id}/write`).expect(200);
    await s.user.agent.post(`/api/outreach/messages/${next.id}/approve`).send({}).expect(200);
    // The push notice never came, and the hourly check hasn't run
    mail.reply(s.email, mail.sentTo(s.to.email!)[0], "Thanks Asha, let's talk on Friday!", { at: after(s.at, DAY) });
    const r = await go(after(next.scheduledAt!, MINUTE));
    expect(r.sent).toBe(0);
    expect(mail.sentTo(s.to.email!)).toHaveLength(1);
    expect(await message(next.id)).toMatchObject({ status: "cancelled" });
    const [reply] = await db.select().from(schema.replies).where(eq(schema.replies.userId, s.user.id));
    expect(reply.category).toBe("interested");
  });

  it.each([
    ["in reply to another email of ours", {}],
    ["as a new email", { newThread: true, subject: "Your email" }],
  ])("an unread answer stops it wherever it came in: %s", async (_, how) => {
    const s = await started();
    // They also heard from the user about another job, and answer that one
    const second = await approved(s.user, s.to, { jobId: (await job(s.to.companyId, "Second Job Engineer")).id, confirm: ["already_emailed"], subject: "One more thing" });
    await go(after(s.at, HOUR));
    const other = mail.sentTo(s.to.email!).find((m) => decodeWords(m.headers.Subject) === "One more thing")!;
    expect((await message(second.id)).status).toBe("sent");
    const next = (await db.select().from(schema.messages).where(eq(schema.messages.parentId, s.first.id)))[0];
    await s.user.agent.post(`/api/outreach/messages/${next.id}/write`).expect(200);
    await s.user.agent.post(`/api/outreach/messages/${next.id}/approve`).send({}).expect(200);
    mail.reply(s.email, other, "Thanks Asha, let's talk on Friday!", { ...how, at: after(s.at, DAY) });
    await go(after(next.scheduledAt!, MINUTE));
    expect(mail.sentTo(s.to.email!)).toHaveLength(2);
    expect((await message(next.id)).status).toBe("cancelled");
  });

  it("an unread answer in the user's other mailbox stops it too", async () => {
    const s = await started();
    const other = await connect(s.user, "outlook");
    const second = await approved(s.user, s.to, { jobId: (await job(s.to.companyId, "Other Mailbox Engineer")).id, confirm: ["already_emailed"], subject: "From my other address" });
    await db.update(schema.messages).set({ emailAccountId: other.account.id }).where(eq(schema.messages.id, second.id));
    await go(after(s.at, HOUR));
    const [sent] = other.box.sent;
    const next = (await db.select().from(schema.messages).where(eq(schema.messages.parentId, s.first.id)))[0];
    await s.user.agent.post(`/api/outreach/messages/${next.id}/write`).expect(200);
    await s.user.agent.post(`/api/outreach/messages/${next.id}/approve`).send({}).expect(200);
    mail.reply(other.email, sent, "No thanks, we're not hiring.", { at: after(s.at, DAY) });
    await go(after(next.scheduledAt!, MINUTE));
    expect(s.box.sent).toHaveLength(1);
    expect((await message(next.id)).status).toBe("cancelled");
  });

  it("a second first email doesn't cross an answer the user hasn't seen", async () => {
    const s = await started();
    mail.reply(s.email, mail.sentTo(s.to.email!)[0], "Sure, send me your resume.", { at: after(s.at, HOUR) });
    const second = await approved(s.user, s.to, { jobId: (await job(s.to.companyId, "Unseen Answer Engineer")).id, confirm: ["already_emailed"], sendNow: false });
    await go(workdayAfter(s.at));
    expect(mail.sentTo(s.to.email!)).toHaveLength(1);
    expect((await message(second.id)).status).toBe("cancelled");
    expect((await notices(s.user)).some((n) => n.type === "reply")).toBe(true);
    // Now they know. A new email is their call (this test runs ahead of the real clock, so the answer moves back)
    await db.update(schema.replies).set({ receivedAt: new Date() }).where(eq(schema.replies.userId, s.user.id));
    const third = await approved(s.user, s.to, { jobId: (await job(s.to.companyId, "Known Answer Engineer")).id, confirm: ["already_emailed"], sendNow: false });
    await go(workdayAfter(s.at, 3));
    expect((await message(third.id)).status).toBe("sent");
  });

  it("a follow-up isn't even written for somebody who answered", async () => {
    const s = await started();
    const next = await s.next();
    mail.reply(s.email, mail.sentTo(s.to.email!)[0], "Thanks! I'll get back to you.", { newThread: true, subject: "Hello", at: after(s.at, HOUR) });
    await writeDueFollowups(after(next.scheduledAt!, -20 * HOUR));
    expect(await message(next.id)).toMatchObject({ status: "cancelled", body: "" });
  });

  it("can't look for answers? Then it waits, rather than risk talking over one", async () => {
    const s = await started();
    const next = await s.next();
    await s.user.agent.post(`/api/outreach/messages/${next.id}/write`).expect(200);
    await s.user.agent.post(`/api/outreach/messages/${next.id}/approve`).send({}).expect(200);
    for (const what of [/GET .*threads/, /GET .*(history|messages)$/]) {
      mail.calm();
      mail.trouble(what, { status: 503 }, 5);
      const { scheduledAt } = await message(next.id);
      await go(after(scheduledAt!, MINUTE));
      expect(mail.sentTo(s.to.email!)).toHaveLength(1);
      const m = await message(next.id);
      expect(m.status).toBe("scheduled");
      expect(m.scheduledAt! > scheduledAt!).toBe(true);
    }
  });

  it("approving early keeps the planned day, undo keeps it too", async () => {
    const s = await started();
    const next = await s.next();
    await s.user.agent.post(`/api/outreach/messages/${next.id}/write`).expect(200);
    const ok = await s.user.agent.post(`/api/outreach/messages/${next.id}/approve`).send({}).expect(200);
    expect(ok.body.message.scheduledAt).toBe(next.scheduledAt!.toISOString());
    await s.user.agent.post(`/api/outreach/messages/${next.id}/approve`).send({}).expect(409);
    await s.user.agent.post(`/api/outreach/messages/${next.id}/undo`).expect(200);
    const back = await message(next.id);
    expect(Math.abs(back.scheduledAt!.getTime() - next.scheduledAt!.getTime())).toBeLessThan(DAY);
  });

  it("another person at the same company isn't pulled into the conversation", async () => {
    const s = await started();
    const other = await colleague(s.to.companyId, { name: "Dev Malhotra", email: `dev@${s.to.company.domain}` });
    const m = await approved(s.user, other, { sendNow: false });
    expect(m.applicationId).toBe(s.first.applicationId);
    await go(workdayAfter(s.at));
    const [mailToDev] = mail.sentTo(other.email!);
    expect(mailToDev.threadId).not.toBe(mail.sentTo(s.to.email!)[0].threadId);
    expect(mailToDev.headers["In-Reply-To"]).toBeUndefined();
  });

  it("the user hears about it when one can't be written", async () => {
    const s = await started();
    const next = await s.next();
    await db.update(schema.messages).set({ contactId: null }).where(eq(schema.messages.id, next.id));
    let at = after(next.scheduledAt!, -HOUR);
    for (let i = 0; i < 3; i++) await writeDueFollowups((at = after(at, 11 * MINUTE)));
    expect(await message(next.id)).toMatchObject({ status: "held", holdReasons: [{ code: "write_failed" }] });
    expect((await notices(s.user)).some((n) => n.type === "attention" && /couldn't be written/.test(n.title))).toBe(true);
  });
});

describe("changing a campaign", () => {
  it("what isn't sent yet follows the new settings, what is sent stays", async () => {
    const user = await newUser(app, { plan: "pro" });
    const a = await connect(user);
    const b = await connect(user);
    const c = await campaign(user.id, { emailAccountId: a.account.id });
    const [first, second] = [await approved(user, await person(), { sendNow: false }), await approved(user, await person(), { sendNow: false })];
    for (const m of [first, second]) await db.update(schema.messages).set({ campaignId: c.id, emailAccountId: a.account.id }).where(eq(schema.messages.id, m.id));
    await db.update(schema.messages).set({ scheduledAt: workday(40) }).where(eq(schema.messages.id, second.id));
    await go(workday(21));
    await user.agent.patch(`/api/campaigns/${c.id}`).send({ emailAccountId: b.account.id }).expect(200);
    expect((await message(first.id)).emailAccountId).toBe(a.account.id);
    expect((await message(second.id)).emailAccountId).toBe(b.account.id);
    const [planned] = await db.select().from(schema.messages).where(eq(schema.messages.parentId, first.id));
    expect(planned.emailAccountId).toBe(a.account.id); // a follow-up stays where its conversation is
    await user.agent.patch(`/api/campaigns/${c.id}`).send({ sequence: [{ dayOffset: 0, kind: "initial" }] }).expect(200);
    expect((await message(planned.id)).status).toBe("cancelled");
    await user.agent.patch(`/api/campaigns/${c.id}`).send({ status: "paused" }).expect(200);
    await go(workday(41));
    expect((await message(second.id)).status).toBe("scheduled");
    await user.agent.delete(`/api/campaigns/${c.id}`).expect(200);
    expect((await message(second.id)).status).toBe("cancelled");
  });
});

it("recovering twice at the same time settles an email once", async () => {
  const { user, to } = await setup();
  const m = await approved(user, to);
  mail.trouble(/POST .*send$/, { lost: true });
  await go(soon());
  await Promise.all([recoverStuck(after(soon(), 3 * MINUTE)), recoverStuck(after(soon(), 3 * MINUTE))]);
  expect((await message(m.id)).status).toBe("sent");
  const events = await db.select().from(schema.applicationEvents).where(and(eq(schema.applicationEvents.applicationId, m.applicationId!), eq(schema.applicationEvents.type, "email_sent")));
  expect(events).toHaveLength(1);
});
