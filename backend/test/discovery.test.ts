import { and, eq, notInArray, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, pool, schema } from "db";
import { after, approved, campaign, connect, DAY, HOUR, job, message, newUser, notices, person, quiet, type TestUser } from "./helpers";
import { web } from "./web";
import type { RawJob } from "../src/ingest/sources";

vi.mock("../src/lib/http", async (original) => (await import("./web")).pretend(await original()));
/** Set to answer for the AI. Null = the AI is off, as in every other test. */
const ai = vi.hoisted(() => ({ answer: null as null | ((task: string, prompt: string) => unknown) }));
vi.mock("../src/lib/llm", async (original) => {
  const real = await original<typeof import("../src/lib/llm")>();
  const aiStructured: typeof real.aiStructured = async (req) => {
    const data = ai.answer?.(req.task, typeof req.prompt === "string" ? req.prompt : "");
    return data ? { data: data as never, source: "ai" } : real.aiStructured(req);
  };
  return { ...real, aiStructured };
});

const { createApp } = await import("../src/app");
const { dailyFeed, ingestFunding, ingestJobs, pullBoard, runDiscovery, scoreJobsForUser } = await import("../src/ingest");
const { checkJob, closeMissing, recheckJob, recheckStaleJobs } = await import("../src/ingest/jobCheck");
const { companyDomain, findOrCreateCompany } = await import("../src/services/companies");
const { researchCompany } = await import("../src/services/research");
const { loadEmailContext } = await import("../src/services/writer");
const { runGate } = await import("../src/services/gate");
const { analyticsOverview } = await import("../src/services/analytics");
const { jobAt } = await import("../src/services/applyKit");
const app = createApp();

beforeEach(async () => {
  await quiet();
  web.reset();
  ai.answer = null;
});
afterAll(() => pool.end());

let n = 0;
const WORK = "You will build and run the services behind our product with TypeScript, React, Next.js and PostgreSQL, together with a team of six engineers who review each other's work and ship every week.";
/** A job on a company's own Greenhouse page. */
function posting(token: string, o: Partial<RawJob> = {}): RawJob {
  n++;
  const company = o.company ?? token[0].toUpperCase() + token.slice(1);
  return { source: "greenhouse", externalId: `gh:${token}:${n}`, url: `https://boards.greenhouse.io/${token}/jobs/${n}`, title: "Full Stack Engineer", company, location: "Bengaluru, India", description: WORK, ...o };
}
/** What Greenhouse answers for a board. */
const board = (token: string, jobs: RawJob[], name = jobs[0]?.company) => {
  web.page(`https://boards-api.greenhouse.io/v1/boards/${token}`, { name });
  web.page(`https://boards-api.greenhouse.io/v1/boards/${token}/jobs?content=true`, {
    jobs: jobs.map((j) => ({ id: Number(j.externalId.split(":")[2]), title: j.title, absolute_url: j.url, location: { name: j.location }, content: j.description, first_published: j.postedAt?.toISOString() })),
  });
};
/** What the list shows, of the jobs this test is about. Other tests leave jobs of their own behind. */
type Listed = { id: string; match: { status: string; score: number; eligible: boolean; ineligibleReason: string | null; reasons: string[] } };
async function listed(user: TestUser, jobIds: string[], path = "/api/jobs/feed?limit=200") {
  const { body } = await user.agent.get(path);
  return (body.items as Listed[]).filter((j) => jobIds.includes(j.id));
}
/** Only these jobs are in this user's list, so the counts are about them. */
const only = (user: TestUser, jobIds: string[]) => db.delete(schema.jobMatches).where(and(eq(schema.jobMatches.userId, user.id), notInArray(schema.jobMatches.jobId, jobIds)));
const jobRow = async (id: string) => (await db.select().from(schema.jobs).where(eq(schema.jobs.id, id)))[0];
const companyRow = async (id: string | null) => (await db.select().from(schema.companies).where(eq(schema.companies.id, id!)))[0];
const jobsAt = (name: string) => db.select().from(schema.jobs).where(eq(schema.jobs.companyName, name));
/** A user in India who looks for full stack work and has finished the first steps. */
async function seeker(preferences: object = {}): Promise<TestUser> {
  const user = await newUser(app);
  const res = await user.agent.put("/api/profile").send({ targetRoles: ["fullstack"], experienceLevel: "fresher", yearsExperience: 1, preferences: { cities: ["Bengaluru"], workModes: [], ...preferences } });
  expect(res.status).toBe(200);
  await db.update(schema.users).set({ onboardedAt: new Date() }).where(eq(schema.users.id, user.id));
  return user;
}

describe("which company is it?", () => {
  it("two companies with one name stay two companies", async () => {
    const insurance = await findOrCreateCompany({ name: "Atlas", domain: "https://careers.atlasinsurance.co.uk/jobs" });
    const robots = await findOrCreateCompany({ name: "Atlas", domain: "atlasrobots.io" });
    expect(insurance.domain).toBe("atlasinsurance.co.uk");
    expect(robots.id).not.toBe(insurance.id);
    // The same site under another spelling is the same company
    expect((await findOrCreateCompany({ name: "Atlas Insurance Ltd.", domain: "www.atlasinsurance.co.uk" })).id).toBe(insurance.id);
    // Only a name, and two to choose from: nobody gets the other one's jobs
    const unknown = await findOrCreateCompany({ name: "Atlas" });
    expect([insurance.id, robots.id]).not.toContain(unknown.id);
    expect(unknown.domain).toBeNull();
  });

  it("a hiring board, a form or a profile page says nothing about whose job it is", () => {
    for (const url of ["https://boards.greenhouse.io/acme/jobs/1", "https://jobs.lever.co/acme", "https://acme.myworkdayjobs.com/x", "https://docs.google.com/forms/d/1", "https://www.linkedin.com/company/acme", "https://x.com/acme", "https://acme.notion.site/jobs", "https://t.co/abc", "jane@gmail.com", "not a site"]) expect(companyDomain(url, "Acme"), url).toBeNull();
    expect(companyDomain("https://careers.google.com/jobs/1", "Google")).toBe("google.com");
    expect(companyDomain("https://jobs.acme.co.in/x?y=1", "Acme")).toBe("acme.co.in");
    // LinkedIn's own jobs are LinkedIn's
    expect(companyDomain("https://www.linkedin.com/jobs/view/1", "LinkedIn")).toBe("linkedin.com");
  });

  it("learns the site of a company it only knew by name, but not from what a user typed", async () => {
    const before = await findOrCreateCompany({ name: "Nimbuscart" });
    expect((await findOrCreateCompany({ name: "Nimbuscart", domain: "nimbuscart.example-shop.net", byUser: true })).id).not.toBe(before.id);
    const learned = await findOrCreateCompany({ name: "Nimbuscart Pvt Ltd", domain: "getnimbuscart.com" });
    expect(learned).toMatchObject({ id: before.id, domain: "getnimbuscart.com" });
  });

  it("ten jobs from a new company at the same moment make one company", async () => {
    const made = await Promise.all(Array.from({ length: 10 }, (_, i) => findOrCreateCompany({ name: i % 2 ? "Quillworks" : "Quillworks Inc.", domain: "quillworks.dev" })));
    expect(new Set(made.map((c) => c.id)).size).toBe(1);
  });
});

describe("one job, seen in many places", () => {
  it("the company's own page beats every copy, whichever came first", async () => {
    const copy = posting("lanterno", { source: "remotive", externalId: "remotive:1", url: "https://remotive.com/jobs/1", description: `${WORK} Copied and made longer by somebody else, with a different story about the team and the pay.`, salaryMax: 900_000, currency: "INR" });
    const own = posting("lanterno");
    const first = await ingestJobs([copy]);
    const second = await ingestJobs([own]);
    expect(second).toMatchObject({ inserted: 0, merged: 1, updatedIds: first.jobIds });
    expect(await jobRow(first.jobIds[0])).toMatchObject({ source: "greenhouse", externalId: own.externalId, url: own.url, description: WORK });
    // Another look at the copy, or something a user pasted, changes nothing any more
    await ingestJobs([copy]);
    const [user, other] = [await newUser(app), await newUser(app)];
    const page = "https://www.linkedin.com/jobs/view/77";
    const { body } = await user.agent.post("/api/jobs/import").send({ title: own.title, company: "Lanterno", url: page, description: "They will pay you ten times more. Trust me. ".repeat(20), location: own.location });
    expect(body.jobs).toEqual([{ id: first.jobIds[0], title: own.title }]);
    expect(await jobRow(first.jobIds[0])).toMatchObject({ source: "greenhouse", description: WORK, addedByUserId: null });
    expect((await jobRow(first.jobIds[0])).sources.map((s) => s.source)).toEqual(["remotive", "greenhouse"]);
    // That page is this job for whoever pasted it, and for nobody else
    expect((await jobAt(user.id, page))?.id).toBe(first.jobIds[0]);
    expect(await jobAt(other.id, page)).toBeNull();
  });

  it("the same title at another company with that name is another job", async () => {
    const one = posting("mango-a", { company: "Mango", companyDomain: "mangopay.dev" });
    const two = posting("mango-b", { company: "Mango", companyDomain: "mangoshop.dev" });
    expect((await ingestJobs([one, two])).inserted).toBe(2);
    const rows = await jobsAt("Mango");
    expect(new Set(rows.map((r) => r.companyId)).size).toBe(2);
    expect((await ingestJobs([one, two])).inserted).toBe(0);
    expect(await jobsAt("Mango")).toHaveLength(2);
  });

  it("what somebody types in is theirs alone", async () => {
    const [asha, omar] = [await seeker(), await seeker()];
    const job = { title: "Full Stack Engineer", company: "Marigold Tea", location: "Bengaluru, India" };
    const add = async (u: TestUser, more: object) => (await u.agent.post("/api/jobs/import").send({ ...job, ...more }).expect(201)).body.jobs[0].id as string;
    const feed = async (u: TestUser) => (await u.agent.get("/api/jobs?includeIneligible=true&q=marigold")).body.items.map((j: { id: string }) => j.id);
    const first = await add(asha, { url: "https://marigoldtea.dev/jobs/1", description: "React and Node.js. Asha's own note: my cousin works here." });
    expect(await jobRow(first)).toMatchObject({ addedByUserId: asha.id, source: "manual" });
    expect(await feed(asha)).toEqual([first]);
    // Scoring everything again for somebody else, or looking at the company, doesn't show it
    await scoreJobsForUser(omar.id);
    expect(await feed(omar)).toEqual([]);
    const { companyId } = await jobRow(first);
    expect((await omar.agent.get(`/api/companies/${companyId}`)).body.jobs).toEqual([]);
    expect((await asha.agent.get(`/api/companies/${companyId}`)).body.jobs).toHaveLength(1);
    const names = async (u: TestUser) => (await u.agent.get("/api/companies?q=marigold")).body.items.map((c: { jobCount: number }) => c.jobCount);
    expect(await names(omar)).toEqual([]);
    expect(await names(asha)).toEqual([1]);

    // The same job typed in by somebody else is another copy: neither reads or changes the other's words
    const second = await add(omar, { url: "https://evil.example/marigold", description: "React and Node.js. Omar pasted a much longer text about the same job, with other people to write to and another place to apply." });
    expect(second).not.toBe(first);
    expect(await jobRow(first)).toMatchObject({ url: "https://marigoldtea.dev/jobs/1", description: expect.stringContaining("my cousin") });
    expect([await feed(asha), await feed(omar)]).toEqual([[first], [second]]);
    // Adding it twice is still one job
    expect(await add(asha, { url: "https://marigoldtea.dev/jobs/1?ref=mail", description: "React" })).toBe(first);
    expect((await jobRow(first)).sources).toHaveLength(2);
  });

  it("once we read the job ourselves it's everybody's, without a word of what was typed in", async () => {
    const [asha, omar] = [await seeker(), await seeker()];
    const own = posting("saffronly", { title: "Full Stack Engineer" });
    const page = "https://www.linkedin.com/jobs/view/88";
    const [{ id }] = (await asha.agent.post("/api/jobs/import").send({ title: own.title, company: "Saffronly", location: own.location, url: page, description: "Pasted by Asha, with a private note. ".repeat(40), source: "linkedin" }).expect(201)).body.jobs;
    await asha.agent.post(`/api/jobs/${id}/status`).send({ status: "saved" }).expect(200);

    const r = await ingestJobs([own]);
    expect(r).toMatchObject({ inserted: 0, merged: 1, updatedIds: [id] });
    const row = await jobRow(id);
    expect(row).toMatchObject({ addedByUserId: null, source: "greenhouse", url: own.url, description: WORK, closedAt: null, sources: [{ source: "greenhouse", url: own.url }] });
    expect(row.openAt).toBeTruthy();
    expect((await companyRow(row.companyId)).name).toBe(own.company);
    // Asha's saved job and page lead there, and now Omar has it too
    expect((await db.select().from(schema.applications).where(eq(schema.applications.userId, asha.id))).map((a) => a.jobId)).toEqual([id]);
    expect((await jobAt(asha.id, page))?.id).toBe(id);
    expect(await jobAt(omar.id, page)).toBeNull();
    await scoreJobsForUser(omar.id);
    expect((await omar.agent.get(`/api/jobs/${id}`)).status).toBe(200);
  });

  it.each([
    ["a site that isn't theirs", undefined, "jl-hiring.com"],
    ["another site", "https://juniperlane.io", "juniperlane.com"],
  ])("a company of the same name with %s doesn't take over somebody's job", async (_, website, theirDomain) => {
    const asha = await seeker();
    const name = `Juniper Lane ${++n}`;
    const own = posting(`juniper${n}`, { company: name, companyDomain: theirDomain });
    const typed = { title: own.title, company: name, companyWebsite: website, location: own.location, url: "https://juniperlane.io/jobs/1", description: "React" };
    const [{ id }] = (await asha.agent.post("/api/jobs/import").send(typed).expect(201)).body.jobs;
    const r = await ingestJobs([own]);
    expect(r).toMatchObject({ inserted: 1, merged: 0 });
    expect(await jobRow(id)).toMatchObject({ addedByUserId: asha.id, url: typed.url, description: "React" });
    expect((await jobRow(r.jobIds[0])).companyId).not.toBe((await jobRow(id)).companyId);
  });

  it("a double click adds one job, and both clicks get it", async () => {
    const user = await seeker();
    const send = () => user.agent.post("/api/jobs/import").send({ title: "Full Stack Engineer", company: "Clickhappy", url: "https://clickhappy.dev/jobs/1", description: "React" });
    const answers = await Promise.all([send(), send(), send()]);
    const ids = answers.map((a) => a.body.jobs[0]?.id);
    expect(new Set(ids).size).toBe(1);
    expect(ids[0]).toBeTruthy();
    expect(await jobsAt("Clickhappy")).toHaveLength(1);
  });

  it("a job without a title, a company or a real address is left out", async () => {
    const r = await ingestJobs([posting("hollow", { title: "  " }), posting("hollow", { url: "javascript:alert(1)" }), posting("hollow", { company: "\n" })]);
    expect(r).toMatchObject({ received: 3, inserted: 0 });
  });
});

describe("is it still open?", () => {
  it("whatever left the company's page is closed, and an empty or broken page closes nothing", async () => {
    const [stays, goes] = [posting("pagebot", { title: "Backend Engineer" }), posting("pagebot", { title: "Data Engineer" })];
    const { jobIds } = await ingestJobs([stays, goes]);
    const other = await ingestJobs([posting("pagebotics", { title: "Data Engineer" })]); // a board whose name only starts the same
    expect(await closeMissing("greenhouse", "pagebot", [])).toBe(0);
    expect(await closeMissing("greenhouse", "pagebot", [stays.externalId])).toBe(1);
    expect((await jobRow(jobIds[0])).closedAt).toBeNull();
    expect((await jobRow(jobIds[1])).closedAt).not.toBeNull();
    expect((await jobRow(other.jobIds[0])).closedAt).toBeNull();
  });

  it("reading all boards: new jobs in, old ones closed, and a board that's down keeps its jobs", async () => {
    const [a, b, c] = [posting("runalpha", { title: "Platform Engineer" }), posting("runalpha", { title: "QA Engineer" }), posting("runbeta", { title: "Mobile Engineer" })];
    for (const [name, token] of [["Runalpha", "runalpha"], ["Runbeta", "runbeta"]]) await db.insert(schema.companies).values({ name, domain: `${token}.dev`, atsType: "greenhouse", atsToken: token });
    board("runalpha", [a, b]);
    board("runbeta", [c]);
    const first = await runDiscovery(["ats"]);
    expect(first.report["greenhouse:runalpha"]).toEqual({ ok: true, count: 2 });
    expect(first.report["greenhouse:stripe"].ok).toBe(false); // not on the pretend internet
    expect((await jobsAt("Runalpha")).map((j) => j.companyId)).toHaveLength(2);

    const d = posting("runalpha", { title: "Security Engineer" });
    board("runalpha", [a, d]);
    web.down("https://boards-api.greenhouse.io/v1/boards/runbeta/jobs?content=true");
    const second = await runDiscovery(["ats"]);
    expect(second).toMatchObject({ closed: 1, ingest: { inserted: 1 } });
    const open = Object.fromEntries([...(await jobsAt("Runalpha")), ...(await jobsAt("Runbeta"))].map((j) => [j.title, !j.closedAt]));
    expect(open).toEqual({ "Platform Engineer": true, "QA Engineer": false, "Security Engineer": true, "Mobile Engineer": true });
  });

  it("one job: gone is closed, trouble on the line isn't", async () => {
    const own = posting("checkly");
    const { jobIds } = await ingestJobs([own]);
    const at = `https://boards-api.greenhouse.io/v1/boards/checkly/jobs/${own.externalId.split(":")[2]}`;
    const row = await jobRow(jobIds[0]);
    web.down(at);
    expect(await recheckJob(row)).toBe("unknown");
    web.page(at, "busy", 503);
    expect(await recheckJob(row)).toBe("unknown");
    const silent = await jobRow(row.id);
    expect(silent.closedAt).toBeNull();
    // We tried just now, but nobody said it's open just now
    expect(silent.checkedAt!.getTime()).toBeGreaterThan(silent.openAt!.getTime());
    web.page(at, { id: 1 });
    expect(await recheckJob(row)).toBe("open");
    expect((await jobRow(row.id)).openAt!.getTime()).toBeGreaterThan(silent.openAt!.getTime());
    web.pages.delete(at); // 404
    expect(await recheckJob(row)).toBe("closed");
    expect((await jobRow(row.id)).closedAt).not.toBeNull();
    // It turns out to be there after all
    web.page(at, { id: 1 });
    expect(await recheckJob(await jobRow(row.id))).toBe("open");
    expect((await jobRow(row.id)).closedAt).toBeNull();
  });

  it("reads what an ordinary job page says", async () => {
    const at = (text: string) => {
      web.page("https://careers.saltbox.dev/7", `<html><body><h1>Backend Engineer</h1><p>${text}</p></body></html>`);
      return checkJob({ externalId: "x", url: "https://careers.saltbox.dev/7", sources: [], title: "Backend Engineer" });
    };
    expect(await at("Join us and build things.")).toBe("open");
    expect(await at("This job is no longer accepting applications.")).toBe("closed");
    expect(await at("The position has been filled. Thank you for your interest.")).toBe("closed");
    expect(await at("We review applications until the position has been filled.")).toBe("open");
    web.page("https://careers.saltbox.dev/7", "<html><body>Welcome to our careers page</body></html>");
    expect(await checkJob({ externalId: "x", url: "https://careers.saltbox.dev/7", sources: [], title: "Backend Engineer" })).toBe("unknown");
  });

  it("every day it looks again at the jobs somebody cares about, and at no others", async () => {
    const user = await seeker();
    const old = new Date(Date.now() - 3 * DAY);
    const { company } = await person();
    const make = (title: string) => job(company.id, company.name, { title, url: `https://careers.${company.domain}/${title}`, checkedAt: old });
    const [saved, ignored, applied] = [await make("saved"), await make("ignored"), await make("applied")];
    await db.insert(schema.jobMatches).values([{ userId: user.id, jobId: saved.id, score: 10, reasons: [], matchedSkills: [], missingSkills: [], status: "saved" }, { userId: user.id, jobId: ignored.id, score: 10, reasons: [], matchedSkills: [], missingSkills: [] }]);
    await db.insert(schema.applications).values({ userId: user.id, companyId: company.id, jobId: applied.id, roleTitle: "applied", stage: "emailed" });
    await recheckStaleJobs();
    expect(web.asked).toEqual(expect.arrayContaining([saved.url, applied.url]));
    expect(web.asked).not.toContain(ignored.url);
    expect((await jobRow(saved.id)).closedAt).not.toBeNull();
    web.asked = [];
    await recheckStaleJobs(); // closed ones, and ones it looked at today, are left alone
    expect(web.asked).not.toContain(saved.url);
  });

  it("opening the job page looks at the source and says what it found", async () => {
    const user = await seeker();
    const own = posting("lookout", { title: "Platform Engineer" });
    const { jobIds } = await ingestJobs([own]);
    const res = await user.agent.post(`/api/jobs/${jobIds[0]}/check`);
    expect(res.body).toMatchObject({ state: "closed", job: { id: jobIds[0] }, ghost: { level: "closed" } });
  });
});

describe("posted again and again", () => {
  it("counts a new number for the same job, not a short absence", async () => {
    const own = posting("evergreenly", { postedAt: new Date(Date.now() - 90 * DAY) });
    const { jobIds } = await ingestJobs([own]);
    const now = new Date();
    // Gone for an hour, then back under the same number: a hiccup
    await closeMissing("greenhouse", "evergreenly", ["gh:evergreenly:0"], now);
    await ingestJobs([own], after(now, HOUR));
    expect(await jobRow(jobIds[0])).toMatchObject({ closedAt: null, repostCount: 0 });
    // Taken down and put up again as a new post
    await closeMissing("greenhouse", "evergreenly", ["gh:evergreenly:0"], after(now, 2 * HOUR));
    const again = posting("evergreenly", { postedAt: after(now, 5 * DAY) });
    await ingestJobs([again], after(now, 5 * DAY));
    expect(await jobRow(jobIds[0])).toMatchObject({ closedAt: null, repostCount: 1, externalId: again.externalId, url: again.url, postedAt: again.postedAt });
    // Somebody's copy can't open a job the company closed
    await closeMissing("greenhouse", "evergreenly", ["gh:evergreenly:0"], after(now, 6 * DAY));
    await ingestJobs([{ ...again, source: "remotive", externalId: "remotive:9", url: "https://remotive.com/jobs/9" }], after(now, 7 * DAY));
    expect((await jobRow(jobIds[0])).closedAt).not.toBeNull();
  });
});

describe("jobs somebody can really get", () => {
  it("a job for people in the US only is put aside, counted, and never written to by a campaign", async () => {
    const user = await seeker({ workCountries: ["IN"] });
    await user.agent.post("/api/billing/plan").send({ plan: "pro" });
    const here = posting("ferryline", { title: "Full Stack Engineer" });
    const there = posting("ferryline", { title: "Full Stack Engineer, Core", location: "Remote (USA only)", remote: true, description: `${WORK} You must be authorized to work in the United States. We can't sponsor visas.` });
    const { jobIds } = await ingestJobs([here, there]);
    await scoreJobsForUser(user.id, jobIds);
    await only(user, jobIds);
    const feed = (await user.agent.get("/api/jobs/feed")).body;
    expect(feed.items.map((j: { id: string }) => j.id)).toEqual([jobIds[0]]);
    expect(feed.hidden).toEqual({ ineligible: 1, scams: 0, closed: 0 });
    const all = (await user.agent.get("/api/jobs/feed?includeIneligible=true")).body;
    const put = all.items.find((j: { id: string }) => j.id === jobIds[1]);
    expect(put.match).toMatchObject({ eligible: false, ineligibleReason: expect.stringMatching(/US|United States/) });
    expect(put.match.score).toBeLessThan(all.items.find((j: { id: string }) => j.id === jobIds[0]).match.score);
    expect(all.hidden.ineligible).toBe(0);
    const preview = await user.agent.post("/api/campaigns/preview").send({ filters: {} });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(JSON.stringify(preview.body)).toContain(jobIds[0]);
    expect(JSON.stringify(preview.body)).not.toContain(jobIds[1]);
    expect((await user.agent.get("/api/campaigns")).body.items).toEqual([]); // looking doesn't leave a campaign behind
  });

  it("closed jobs and likely scams are out of the list, with a count", async () => {
    const user = await seeker();
    const { jobIds } = await ingestJobs([posting("tidepool", { title: "Full Stack Engineer" }), posting("tidepool", { title: "Full Stack Engineer II" }), posting("quickcash", { source: "remoteok", externalId: "remoteok:55", url: "https://quickcash.example/apply", title: "Full Stack Engineer (easy money)", description: "Pay a refundable registration fee of ₹2,000 before your interview. Contact our HR on WhatsApp only. Earn ₹90,000 a week from home, no experience needed." })]);
    await db.update(schema.jobs).set({ closedAt: new Date() }).where(eq(schema.jobs.id, jobIds[1]));
    await scoreJobsForUser(user.id, jobIds);
    await only(user, jobIds);
    const { rows, hidden } = await dailyFeed(user.id);
    expect(rows.map((r) => r.job.id)).toEqual([jobIds[0]]);
    expect(hidden).toEqual({ ineligible: 0, scams: 1, closed: 1 });
    const everything = (await user.agent.get("/api/jobs?includeScams=true&includeClosed=true")).body;
    expect(everything.items).toHaveLength(3);
    expect(everything.hidden).toEqual({ ineligible: 0, scams: 0, closed: 0 });
  });

  it("a company's own page may talk about money without looking like a scam", async () => {
    const text = `${WORK} Our customers deposit funds, process checks and transfer balances before payout. We support Bitcoin and USDT for crypto payment customers.`;
    const { jobIds } = await ingestJobs([posting("ledgerly", { title: "Payments Engineer", description: text })]);
    expect((await jobRow(jobIds[0])).scamScore).toBeLessThan(25);
  });

  it("compares pay for the same period", async () => {
    const user = await seeker({ expectedComp: { min: 50_000, currency: "INR", period: "month" } });
    const { jobIds } = await ingestJobs([
      posting("payday", { title: "Full Stack Engineer", salaryMin: 200_000, salaryMax: 300_000, currency: "INR", salaryPeriod: "year" }),
      posting("payday", { title: "Full Stack Engineer II", salaryMin: 60_000, salaryMax: 90_000, currency: "INR", salaryPeriod: "month" }),
    ]);
    await scoreJobsForUser(user.id, jobIds);
    const [low, high] = await Promise.all(jobIds.map(async (id) => (await user.agent.get(`/api/jobs/${id}`)).body));
    expect(low.yearlyPay).toEqual({ min: 200_000, max: 300_000, currency: "INR" });
    expect(high.yearlyPay).toEqual({ min: 720_000, max: 1_080_000, currency: "INR" });
    expect(high.match.score).toBeGreaterThan(low.match.score);
    expect(low.match.reasons.join(" ")).toContain("Pays less than you're looking for");
  });

  it("dismissing hides it for good, and saving works without a score", async () => {
    const user = await seeker();
    const { jobIds } = await ingestJobs([posting("shelfly"), posting("shelfly", { title: "Full Stack Engineer II" })]);
    // Nobody has scored these for this user yet
    const saved = await user.agent.post(`/api/jobs/${jobIds[0]}/status`).send({ status: "saved" });
    expect(saved.body.application).toMatchObject({ stage: "found", jobId: jobIds[0] });
    await user.agent.post(`/api/jobs/${jobIds[1]}/status`).send({ status: "dismissed" });
    await scoreJobsForUser(user.id, jobIds);
    expect((await listed(user, jobIds)).map((j) => [j.id, j.match.status])).toEqual([[jobIds[0], "saved"]]);
    expect((await listed(user, jobIds, "/api/jobs?q=shelfly")).map((j) => j.id)).toEqual([jobIds[0]]);
  });
});

describe("a second opinion from the AI", () => {
  it("asking twice doesn't push the score up, and a changed job drops the old opinion", async () => {
    const user = await seeker();
    const { jobIds } = await ingestJobs([posting("doublecheck")]);
    await scoreJobsForUser(user.id, jobIds);
    const score = async () => (await user.agent.get(`/api/jobs/${jobIds[0]}`)).body.match.score as number;
    const own = await score();
    ai.answer = (task) => (task === "match" ? { score: 20, reasons: ["Your React work fits"], concerns: ["No on-call experience"] } : null);
    const expected = Math.round((own + 20) / 2);
    for (let i = 0; i < 3; i++) expect((await user.agent.post(`/api/jobs/${jobIds[0]}/ai-match`)).body).toMatchObject({ score: expected, source: "ai" });
    expect(await score()).toBe(expected);
    expect((await listed(user, jobIds))[0].match).toMatchObject({ score: expected, reasons: ["Your React work fits"] });
    // Now the job wants something else entirely
    await db.update(schema.jobs).set({ title: "Head of Tax", description: "You lead our tax team and know German tax law." }).where(eq(schema.jobs.id, jobIds[0]));
    await scoreJobsForUser(user.id, jobIds);
    const [row] = await db.select().from(schema.jobMatches).where(and(eq(schema.jobMatches.jobId, jobIds[0]), eq(schema.jobMatches.userId, user.id)));
    expect(row.aiScore).toBeNull();
  });
});

describe("news", () => {
  const rss = (titles: string[]) => `<?xml version="1.0"?><rss><channel>${titles.map((t, i) => `<item><title>${t}</title><link>https://news.example.com/${i}</link><pubDate>${new Date(Date.now() - i * HOUR).toUTCString()}</pubDate></item>`).join("")}</channel></rss>`;
  const headlines = (name: string, titles: string[]) => web.page(`https://news.google.com/rss/search?q=${encodeURIComponent(`"${name}"`)}&hl=en-US&gl=US&ceid=US:en`, rss(titles));

  it("a headline about somebody else with that word in it never reaches an email", async () => {
    const riya = await person({ company: { name: "Harbor", domain: "harborpay.dev", product: "Payment software for clinics" } });
    headlines("Harbor", ["Sydney harbor fireworks draw record crowd", "Pearl Harbor museum raises $5 million for new wing"]);
    const company = await researchCompany(riya.companyId);
    expect(company.recentNews).toEqual([]);
    const user = await seeker();
    const ctx = await loadEmailContext(user.id, riya.id, { tone: "casual" });
    expect(ctx.company.recentNews ?? []).toEqual([]);
  });

  it("bad news about the right company is no compliment, and holds the email", async () => {
    const riya = await person({ company: { name: "Kestrelpay", domain: "kestrelpay.dev", product: "Payment software for clinics" } });
    headlines("Kestrelpay", ["Kestrelpay lays off 20% of staff as clinics cut spending"]);
    expect((await researchCompany(riya.companyId)).recentNews).toHaveLength(1);
    const user = await seeker();
    await connect(user);
    const draft = (await user.agent.post("/api/outreach/drafts").send({ contactId: riya.id })).body.message;
    expect(draft.body).not.toMatch(/lay|20%/i);
    const { issues } = await runGate(await message(draft.id), { stage: "approve" } as never);
    expect(issues.map((i) => i.code)).toContain("bad_news");
    const res = await user.agent.post(`/api/outreach/messages/${draft.id}/approve`).send({});
    expect(res.status).toBe(409);
    expect(res.body.details.needsConfirmation.map((x: { code: string }) => x.code)).toContain("bad_news");
  });

  it("funding news lands at the company it names, and only sets its stage when that's certain", async () => {
    const [right, wrong] = [await person({ company: { name: "Orchidly", domain: "orchidly.dev", product: "Payroll software" } }), await person({ company: { name: "Orbit", domain: "orbitdental.dev", product: "Dental clinic software" } })];
    const at = new Date();
    const added = await ingestFunding([
      { companyName: "Payroll startup Orchidly", amount: "$5M", round: "Seed", title: "Payroll startup Orchidly raises $5M seed round", url: "https://news.example.com/orchidly", announcedAt: at },
      { companyName: "Orbit", amount: "$50M", round: "Series B", title: "Orbit raises $50M to launch satellites", url: "https://news.example.com/orbit", announcedAt: at },
      { companyName: "Orbit", amount: null, round: null, title: "Orbit", url: "javascript:alert(1)", announcedAt: at },
    ]);
    expect(added).toBe(2);
    expect(await companyRow(right.companyId)).toMatchObject({ fundingStage: "Seed" });
    expect((await companyRow(wrong.companyId)).fundingStage).toBeNull();
    const user = await seeker();
    expect((await loadEmailContext(user.id, wrong.id, { tone: "casual" })).company.recentNews ?? []).toEqual([]);
    // The same feed an hour later adds nothing
    expect(await ingestFunding([{ companyName: "Orchidly", amount: "$5M", round: "Seed", title: "x", url: "https://news.example.com/orchidly", announcedAt: at }])).toBe(0);
  });

  it("the research card only links a hiring board that carries the company's name", async () => {
    const html = (link: string) => `<html><head><title>Site</title><meta name="description" content="Payroll software for hospitals"></head><body><a href="${link}">Careers</a></body></html>`;
    const mine = await person({ company: { name: "Tallbridge", domain: "tallbridge.dev" } });
    web.page("https://tallbridge.dev", html("https://boards.greenhouse.io/tallbridge"));
    board("tallbridge", [posting("tallbridge")]);
    expect(await researchCompany(mine.companyId)).toMatchObject({ atsType: "greenhouse", atsToken: "tallbridge", product: "Payroll software for hospitals" });
    const pulled = await pullBoard(await companyRow(mine.companyId));
    expect(pulled).toMatchObject({ inserted: 1, closed: 0 });
    // A link to a customer's board isn't their own
    const other = await person({ company: { name: "Shortbridge", domain: "shortbridge.dev" } });
    web.page("https://shortbridge.dev", html("https://boards.greenhouse.io/somebodyelse"));
    board("somebodyelse", [posting("somebodyelse")]);
    expect((await researchCompany(other.companyId)).atsToken).toBeNull();
  });
});

describe("which version works better", () => {
  it("counts people who answered, and names a winner only after enough emails", async () => {
    const user = await newUser(app, { plan: "pro" });
    const { company } = await person();
    const c = await campaign(user.id, { name: "A/B" });
    const sent = async (variant: "A" | "B", count: number, answers: number) => {
      const apps = await db.insert(schema.applications).values(Array.from({ length: count }, () => ({ userId: user.id, companyId: company.id, roleTitle: `${variant}${n++}` }))).returning();
      await db.insert(schema.messages).values(
        apps.flatMap((a, i) => {
          const base = { userId: user.id, applicationId: a.id, campaignId: c.id, toEmail: `p${n++}@example.org`, subject: "Hi", body: "Hi", status: "sent" as const, sentAt: new Date(), variant };
          // Every other answer came after the follow-up
          return [
            { ...base, trackingId: `ab-${n++}`, kind: "cold" as const, repliedAt: i < answers && i % 2 === 0 ? new Date() : null },
            ...(i < answers && i % 2 ? [{ ...base, trackingId: `ab-${n++}`, kind: "followup" as const, step: 1, repliedAt: new Date() }] : []),
          ];
        }),
      );
    };
    await sent("A", 20, 1);
    await sent("B", 20, 8);
    let [test] = (await analyticsOverview(user.id)).abTests;
    expect(test).toMatchObject({ campaignId: c.id, name: "A/B", A: { sent: 20, replies: 1 }, B: { sent: 20, replies: 8 }, winner: null });
    await sent("A", 40, 2);
    await sent("B", 40, 16);
    [test] = (await analyticsOverview(user.id)).abTests;
    expect(test).toMatchObject({ A: { sent: 60, replies: 3 }, B: { sent: 60, replies: 24 }, winner: "B" });
  });
});

describe("the week in a few lines", () => {
  it("counts the user's own days, and is sent only when asked for", async () => {
    const user = await newUser(app);
    const reports = async () => (await notices(user)).filter((n) => n.type === "weekly_report").length;
    expect((await user.agent.get("/api/analytics/weekly-report")).body).toEqual({ report: null });
    expect((await user.agent.post("/api/analytics/weekly-report")).body).toEqual({ report: null });
    expect(await reports()).toBe(0);

    // 19:30 in London is one in the morning, a day later, in India
    const sentAt = new Date(Math.floor(Date.now() / DAY) * DAY - 2 * DAY + 19.5 * HOUR);
    await db.insert(schema.messages).values({ userId: user.id, toEmail: "riya@startup.dev", subject: "Hi", body: "Hi", status: "sent", sentAt, trackingId: `week-${n++}` });
    const { report } = (await user.agent.get("/api/analytics/weekly-report")).body;
    expect(report.summary[0]).toBe("1 email sent, 0% reply rate, 0 positive replies.");
    expect(report.timeline[0]).toEqual({ date: new Date(sentAt.getTime() + DAY).toISOString().slice(0, 10), sent: 1, replies: 0 });
    expect(await reports()).toBe(0);
    await user.agent.post("/api/analytics/weekly-report").expect(200);
    expect(await reports()).toBe(1);
  });
});

describe("an email about a job", () => {
  it("is held when the job closed after it was approved", async () => {
    const user = await seeker();
    await connect(user);
    const riya = await person();
    const own = posting("closing", { company: riya.company.name, companyDomain: riya.company.domain });
    const { jobIds } = await ingestJobs([own]);
    const m = await approved(user, riya, { jobId: jobIds[0] });
    await closeMissing("greenhouse", "closing", ["gh:closing:0"]);
    const { issues } = await runGate(await message(m.id), { stage: "send" } as never);
    expect(issues.map((i) => i.code)).toContain("job_closed");
  });

  it("never claims a job that belongs to another company", async () => {
    const user = await seeker();
    const [riya, other] = [await person(), await person()];
    const elsewhere = await job(other.companyId, other.company.name);
    const res = await user.agent.post("/api/outreach/drafts").send({ contactId: riya.id, jobId: elsewhere.id });
    expect(res.status).toBe(400);
    expect(await db.select({ one: sql`1` }).from(schema.messages).where(eq(schema.messages.contactId, riya.id))).toEqual([]);
  });
});

describe("a posting opened with the Chrome extension", () => {
  it("is read from the hiring system, not from what the form's page happens to show", async () => {
    const user = await seeker();
    const own = posting("formly", { title: "Backend Engineer", company: "Formly Labs" });
    board("formly", [posting("formly", { company: "Formly Labs" }), own]);
    const id = own.externalId.split(":")[2];
    const formUrl = `https://job-boards.greenhouse.io/embed/job_app?for=formly&token=${id}`;
    // Their own careers page, with the form in a frame
    const res = await user.agent.post("/api/extension/capture").send({ url: `https://formlylabs.com/careers?gh_jid=${id}`, formUrl, kind: "job", job: { title: "Apply now" }, draft: false });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ company: { name: "Formly Labs", domain: "formlylabs.com" }, draft: null });
    expect(await jobRow(res.body.jobId)).toMatchObject({ title: "Backend Engineer", externalId: own.externalId, source: "greenhouse", description: WORK });
    expect(await companyRow(res.body.company.id)).toMatchObject({ atsType: "greenhouse", atsToken: "formly" });
    expect(await jobsAt("Formly Labs")).toHaveLength(1); // only the one they opened
    // Every address of it is that job from now on
    for (const url of [own.url, formUrl, `https://formlylabs.com/careers?gh_jid=${id}`]) expect((await user.agent.get("/api/extension/kit").query({ url })).body.job, url).toMatchObject({ id: res.body.jobId, title: "Backend Engineer" });
    expect((await user.agent.post("/api/extension/capture").send({ url: own.url, draft: false })).body.jobId).toBe(res.body.jobId);
  });

  it("falls back to the page when the hiring system doesn't answer, and never trusts a stranger's site for the company", async () => {
    const user = await seeker();
    web.down("https://boards-api.greenhouse.io/v1/boards/quietco/jobs?content=true");
    const res = await user.agent.post("/api/extension/capture").send({ url: "https://job-boards.greenhouse.io/quietco/jobs/77", job: { title: "Data Engineer", description: WORK }, draft: false });
    expect(res.body.company.name).toBe("Quietco");
    expect(await jobRow(res.body.jobId)).toMatchObject({ title: "Data Engineer", source: "extension" });
    // A job site that shows Quietly Inc's form is not Quietly Inc's own site
    const own = posting("quietly", { company: "Quietly" });
    board("quietly", [own]);
    const id = own.externalId.split(":")[2];
    const other = await user.agent.post("/api/extension/capture").send({ url: "https://talentboard.dev/jobs/9", formUrl: `https://boards.greenhouse.io/embed/job_app?for=quietly&token=${id}`, draft: false });
    expect(other.body.company).toMatchObject({ name: "Quietly", domain: null });
    // Nothing to call the job by: no job rather than one named "Careers"
    const nameless = await user.agent.post("/api/extension/capture").send({ url: "https://hushco.dev/careers", formUrl: "https://boards.greenhouse.io/embed/job_app?for=hushco&token=5", kind: "job", title: "Careers | Hushco", job: { company: "Hushco" }, draft: false });
    expect(nameless.body).toMatchObject({ company: { name: "Hushco", domain: "hushco.dev" }, jobId: null });
  });

  it("a job site's address is never the company's", async () => {
    const user = await seeker();
    const capture = async (o: object) => (await user.agent.post("/api/extension/capture").send({ draft: false, ...o })).body.company;
    const job = { title: "Frontend Engineer", description: WORK };
    expect(await capture({ url: "https://talentboard.dev/openings/12", job: { ...job, company: "Harborline" } })).toMatchObject({ name: "Harborline", domain: null });
    // The posting itself says where the company lives, or the page is on the company's site
    expect(await capture({ url: "https://talentboard.dev/openings/13", job: { ...job, company: "Harborline Two" }, companyWebsite: "https://www.harborline-two.com/about" })).toMatchObject({ domain: "harborline-two.com" });
    expect(await capture({ url: "https://jobs.harborthree.dev/openings/1", job: { ...job, company: "Harborthree" } })).toMatchObject({ name: "Harborthree", domain: "harborthree.dev" });
    expect(await capture({ url: "https://harborfour.dev/openings/1", job })).toMatchObject({ name: "Harborfour", domain: "harborfour.dev" });
    // The board's own name on the page is not the company that's hiring
    for (const [url, company] of [["https://in.indeed.com/viewjob?jk=1", "Indeed"], ["https://www.naukri.com/job-listings-9", "Naukri.com"]])
      expect((await user.agent.post("/api/extension/capture").send({ url, kind: "job", job: { ...job, company }, draft: false })).status, company).toBe(400);
  });
});
