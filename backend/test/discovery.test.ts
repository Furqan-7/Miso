import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { db, pool, schema } from "db";
import { after, approved, campaign, connect, DAY, HOUR, job, message, newUser, notices, person, quiet, type TestUser } from "./helpers";
import { web } from "./web";
import { config } from "../src/config";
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
const { addUserJobs, dailyFeed, ingestFunding, ingestJobs, pullBoard, runDiscovery, scoreJobsForUser, searchEverywhere } = await import("../src/ingest");
const { checkJob, closeMissing, recheckJob, recheckStaleJobs } = await import("../src/ingest/jobCheck");
const { boardOwner } = await import("../src/ingest/sources");
const { companyDomain, findOrCreateCompany } = await import("../src/services/companies");
const { researchCompany } = await import("../src/services/research");
const { loadEmailContext } = await import("../src/services/writer");
const { runGate } = await import("../src/services/gate");
const { analyticsOverview } = await import("../src/services/analytics");
const { jobAt } = await import("../src/services/applyKit");
const { runTask, searchIsDue } = await import("../src/tasks");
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
const board = (token: string, jobs: RawJob[]) =>
  web.page(`https://boards-api.greenhouse.io/v1/boards/${token}/jobs?content=true`, {
    jobs: jobs.map((j) => ({ id: Number(j.externalId.split(":")[2]), title: j.title, company_name: j.company, absolute_url: j.url, location: { name: j.location }, content: j.description, first_published: j.postedAt?.toISOString() })),
  });
/** What the list shows, of the jobs this test is about. Other tests leave jobs of their own behind. */
type Listed = { id: string; match: { status: string; score: number; eligible: boolean; ineligibleReason: string | null; headsUp: string | null; reasons: string[] } };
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

describe("every posting on a company's own page", () => {
  /** What the feed would show: title, place and link of every open job there. */
  const shown = async (name: string) => (await jobsAt(name)).filter((j) => !j.closedAt && !j.addedByUserId).map((j) => [j.title, j.location, j.url]);
  const gone = (token: string, ...left: RawJob[]) => closeMissing("greenhouse", token, left.map((j) => j.externalId));
  const words = (what: string) => `${WORK} ${what}`;

  it("one title in several places is several jobs, and each keeps its own words and link", async () => {
    const [us, europe, second] = [
      posting("placely", { location: "Remote - US", remote: true, description: words("You work with our customers in the US.") }),
      posting("placely", { location: "Remote - Europe", remote: true, description: words("You work with our customers in Europe.") }),
      posting("placely", { location: "Remote - US", remote: true, description: words("You build the billing system.") }),
    ];
    const all = [us, europe, second];
    const first = await ingestJobs(all);
    expect(first).toMatchObject({ inserted: 3, merged: 0 });
    // Reading them again changes nothing, whatever the order
    for (const list of [all, [...all].reverse()]) expect(await ingestJobs(list)).toMatchObject({ inserted: 0, updatedIds: [] });
    const rows = await jobsAt("Placely");
    for (const j of all) expect(rows.find((r) => r.externalId === j.externalId), j.location!).toMatchObject({ url: j.url, location: j.location, description: j.description, closedAt: null, repostCount: 0 });
    // One of them goes, the others stay
    await ingestJobs([us, second]);
    expect(await gone("placely", us, second)).toBe(1);
    expect(await shown("Placely")).toEqual(expect.arrayContaining([us, second].map((j) => [j.title, j.location, j.url])));
    expect(await shown("Placely")).toHaveLength(2);
  });

  it("one posting listed twice, word for word, is one job under both links", async () => {
    const user = await seeker();
    const posted = new Date(Date.now() - 30 * DAY);
    const [one, twin] = [posting("twinly", { postedAt: posted }), posting("twinly", { postedAt: after(posted, 20 * DAY) })];
    const { inserted, jobIds } = await ingestJobs([one, twin]);
    expect(inserted).toBe(1);
    expect(await ingestJobs([one, twin])).toMatchObject({ inserted: 0, updatedIds: [] });
    for (const url of [one.url, twin.url]) expect((await jobAt(user.id, url))?.id).toBe(jobIds[0]);
    // They clean up and leave one of the two: still open, and not "posted again"
    await ingestJobs([twin]);
    await gone("twinly", twin);
    expect(await jobRow(jobIds[0])).toMatchObject({ externalId: twin.externalId, url: twin.url, closedAt: null, repostCount: 0 });
    // One of two gets words of its own: from then on it's a job of its own
    const [a, b] = [posting("twinsies"), posting("twinsies")];
    await ingestJobs([a, b]);
    expect(await ingestJobs([a, { ...b, description: words("This one leads the design system.") }])).toMatchObject({ inserted: 1, updatedIds: [] });
  });

  it("follows a posting when the company changes its title, place or pay", async () => {
    const user = await seeker();
    const own = posting("changely", { title: "Backend Engineer", location: "Bengaluru, India" });
    const copy = posting("changely", { source: "remotive", externalId: "remotive:771", url: "https://remotive.com/jobs/771", title: "Backend Engineer", location: "Bengaluru, India" });
    const { jobIds } = await ingestJobs([own, copy]);
    expect(jobIds).toHaveLength(1);
    await user.agent.post(`/api/jobs/${jobIds[0]}/status`).send({ status: "saved" }).expect(200);
    for (const change of [{ title: "Senior Platform Engineer" }, { location: "Remote - India", remote: true }, { location: "Bengaluru, India; Pune, India" }, { salaryMin: 2_000_000, salaryMax: 3_000_000, currency: "INR", salaryPeriod: "year" as const }, { description: "Short now." }]) {
      Object.assign(own, change);
      // The copy elsewhere still has the old title
      expect(await ingestJobs([own, copy]), JSON.stringify(change)).toMatchObject({ inserted: 0, updatedIds: jobIds });
      expect(await jobRow(jobIds[0])).toMatchObject({ title: own.title, location: own.location, salaryMin: own.salaryMin ?? null, description: own.description, repostCount: 0 });
      expect(await ingestJobs([own, copy])).toMatchObject({ inserted: 0, updatedIds: [] });
    }
    expect(await jobsAt("Changely")).toHaveLength(1);
    expect((await listed(user, jobIds, "/api/jobs?q=changely")).map((j) => [j.id, j.match.status])).toEqual([[jobIds[0], "saved"]]);
  });

  it("two postings can get the same title and place later on", async () => {
    const [a, b] = [posting("mergely", { title: "Backend Engineer", description: words("Payments.") }), posting("mergely", { title: "Data Engineer", description: words("Reports.") })];
    await ingestJobs([a, b]);
    Object.assign(b, { title: "Backend Engineer" });
    expect(await ingestJobs([a, b])).toMatchObject({ inserted: 0 });
    expect(await ingestJobs([b, a])).toMatchObject({ inserted: 0, updatedIds: [] });
    expect((await jobsAt("Mergely")).map((j) => [j.title, j.url, j.description]).sort()).toEqual([a, b].map((j) => [j.title, j.url, j.description]).sort());
  });

  it("jobs put up again under new numbers are the same jobs, each in its own place", async () => {
    const old = new Date(Date.now() - 60 * DAY);
    const at = (location: string, o: Partial<RawJob> = {}) => posting("againly", { location, remote: true, description: words(location), postedAt: old, ...o });
    const [us, europe] = [at("Remote - US"), at("Remote - Europe")];
    const { jobIds } = await ingestJobs([us, europe]);
    const now = new Date();
    const next = [at("Remote - Europe", { postedAt: now }), at("Remote - US", { postedAt: now }), at("Remote - India", { postedAt: now })];
    expect(await ingestJobs(next, now)).toMatchObject({ inserted: 1, updatedIds: expect.arrayContaining(jobIds) });
    await gone("againly", ...next);
    expect(await jobRow(jobIds[0])).toMatchObject({ location: "Remote - US", url: next[1].url, closedAt: null, repostCount: 1 });
    expect(await jobRow(jobIds[1])).toMatchObject({ location: "Remote - Europe", url: next[0].url, closedAt: null, repostCount: 1 });
    expect(await jobsAt("Againly")).toHaveLength(3);
  });

  it("another opening under the same title is not the old one put up again", async () => {
    const [first, second] = [posting("openly", { postedAt: new Date(Date.now() - 60 * DAY), description: "You sell our payment product to small shops in Chicago. You call owners, visit them, and close deals on the spot." }), posting("openly", { postedAt: new Date(), description: "Keep the reporting pipelines healthy: on call for Airflow, dbt and Snowflake, with a focus on data quality for finance." })];
    const { jobIds } = await ingestJobs([first]);
    expect(await ingestJobs([second])).toMatchObject({ inserted: 1, updatedIds: [] });
    expect(await gone("openly", second)).toBe(1);
    expect(await jobRow(jobIds[0])).toMatchObject({ url: first.url, description: first.description, repostCount: 0, closedAt: expect.any(Date) });
    expect(await shown("Openly")).toEqual([[second.title, second.location, second.url]]);
  });

  it("two readers at the same moment store every posting once", async () => {
    const all = Array.from({ length: 12 }, (_, i) => posting("racely", { location: i % 2 ? "Remote - US" : "Remote - Europe", remote: true, description: words(`Team ${i}.`) }));
    const runs = await Promise.all([ingestJobs(all), ingestJobs([...all].reverse()), ingestJobs(all)]);
    expect(runs.reduce((sum, r) => sum + r.inserted, 0)).toBe(12);
    expect((await jobsAt("Racely")).map((j) => [j.externalId, j.description]).sort()).toEqual(all.map((j) => [j.externalId, j.description]).sort());
    expect(await ingestJobs(all)).toMatchObject({ inserted: 0, updatedIds: [] });
  });

  it("a text that's cut off in the middle of an emoji stays the same text", async () => {
    const long = posting("emojily", { description: `${"a".repeat(29_999)}🚀 and more` });
    const { jobIds } = await ingestJobs([long]);
    expect((await jobRow(jobIds[0])).description).toHaveLength(29_999);
    expect(await ingestJobs([long])).toMatchObject({ updatedIds: [] });
  });

  it("a company that moves to another hiring site keeps its jobs", async () => {
    const lever = (title: string) => posting("movely", { source: "lever", externalId: `lever:movely:${++n}`, url: `https://jobs.lever.co/movely/${n}`, title, postedAt: new Date(Date.now() - 40 * DAY) });
    const [a, b] = [lever("Backend Engineer"), lever("Data Engineer")];
    const { jobIds } = await ingestJobs([a, b]);
    // Our daily look finds one of the old pages gone before we read the new site
    await db.update(schema.jobs).set({ closedAt: new Date() }).where(eq(schema.jobs.id, jobIds[1]));
    const moved = [a, b].map((j) => ({ ...j, source: "ashby", externalId: `ashby:movely:${++n}`, url: `https://jobs.ashbyhq.com/movely/${n}`, postedAt: new Date() }));
    expect(await ingestJobs(moved)).toMatchObject({ inserted: 0 });
    for (const i of [0, 1]) expect(await jobRow(jobIds[i])).toMatchObject({ source: "ashby", url: moved[i].url, closedAt: null, repostCount: 0 });
  });

  it("the words of a copy change with the copy, also when they get shorter", async () => {
    const copy = posting("shortly", { source: "remotive", externalId: `remotive:${++n}`, url: `https://remotive.com/jobs/${n}`, description: words("You must live in the US.") });
    const { jobIds } = await ingestJobs([copy]);
    await ingestJobs([{ ...copy, description: WORK }]);
    expect((await jobRow(jobIds[0])).description).toBe(WORK);
    // The same job on a second site, with more to read: that one is shown from then on, and it doesn't go back and forth
    const fuller = posting("shortly", { source: "remoteok", externalId: `remoteok:${++n}`, url: `https://remoteok.com/jobs/${n}`, description: words("Here is a lot more about the team, the product and the way we work.") });
    await ingestJobs([{ ...copy, description: WORK }, fuller]);
    expect(await jobRow(jobIds[0])).toMatchObject({ description: fuller.description, url: fuller.url, source: "remoteok" });
    expect(await ingestJobs([{ ...copy, description: WORK }, fuller])).toMatchObject({ inserted: 0, updatedIds: [] });
  });

  it("a job site's post that links to a posting on the company's page is that posting", async () => {
    const own = posting("threadlink", { title: "Senior Backend Engineer, Ledger" });
    const { jobIds } = await ingestJobs([own]);
    const post = posting("threadlink", { source: "remotive", externalId: `remotive:${++n}`, url: `${own.url.replace("boards.", "job-boards.")}?gh_src=abc`, title: "Backend people (several teams)" });
    expect(await ingestJobs([own, post])).toMatchObject({ inserted: 0, updatedIds: [] });
    expect((await jobRow(jobIds[0])).sources.map((s) => s.url)).toEqual([own.url, post.url]);
  });

  it("of several openings with one title, a copy goes with the one that says the same", async () => {
    const at = (what: string) => posting("teamly", { location: "Remote", remote: true, description: words(what) });
    const teams = [at("Team Payments moves money between banks and answers to auditors."), at("Team Search makes every document findable within a tenth of a second."), at("Team Mobile ships the app for phones and tablets every second week.")];
    await ingestJobs(teams);
    const copy = { ...teams[1], source: "remotive", externalId: `remotive:${++n}`, url: `https://remotive.com/jobs/${n}`, salaryMin: 100_000, currency: "USD" };
    expect(await ingestJobs([...teams, copy])).toMatchObject({ inserted: 0, merged: 1 });
    expect((await jobsAt("Teamly")).filter((j) => j.sources.length > 1).map((j) => [j.url, j.salaryMin])).toEqual([[teams[1].url, 100_000]]);
    // One that could be about any of them must not say what one of them pays
    const vague = { ...copy, externalId: `remotive:${++n}`, url: `https://remotive.com/jobs/${n}`, description: "", salaryMin: 50_000 };
    expect(await ingestJobs([...teams, copy, vague])).toMatchObject({ inserted: 0, updatedIds: [] });
    expect((await jobsAt("Teamly")).map((j) => j.salaryMin).filter(Boolean)).toEqual([100_000]);
  });

  it("a copy of a closed job says nothing new, unless it was put up long after", async () => {
    const [own, other] = [posting("copyly", { postedAt: new Date(Date.now() - 90 * DAY) }), posting("copyly", { title: "Designer" })];
    const { jobIds } = await ingestJobs([own, other]);
    await gone("copyly", other);
    const closed = (days: number) => db.update(schema.jobs).set({ closedAt: new Date(Date.now() - days * DAY) }).where(eq(schema.jobs.id, jobIds[0]));
    const copy = () => posting("copyly", { source: "remotive", externalId: `remotive:${++n}`, url: `https://remotive.com/jobs/${n}`, postedAt: new Date(Date.now() - 5 * DAY) });
    await closed(10);
    await ingestJobs([other, copy()]);
    expect(await jobRow(jobIds[0])).toMatchObject({ source: "greenhouse", url: own.url, closedAt: expect.any(Date) });
    await closed(60);
    const late = copy();
    expect(await ingestJobs([other, late])).toMatchObject({ inserted: 0, updatedIds: [jobIds[0]] });
    expect(await jobRow(jobIds[0])).toMatchObject({ source: "remotive", url: late.url, postedAt: late.postedAt, closedAt: null });
    expect(await ingestJobs([other, late])).toMatchObject({ inserted: 0, updatedIds: [] });
  });

  it("a board's name in other letters is the same board", async () => {
    const own = posting("casely");
    const { jobIds } = await ingestJobs([own]);
    expect(await ingestJobs([{ ...own, externalId: own.externalId.replace("casely", "Casely") }])).toMatchObject({ inserted: 0, updatedIds: [] });
    expect(await closeMissing("greenhouse", "Casely", [own.externalId.replace("casely", "CASELY")])).toBe(0);
    expect(await closeMissing("greenhouse", "Casely", ["gh:Casely:1"])).toBe(1);
    expect((await jobRow(jobIds[0])).closedAt).not.toBeNull();
  });

  it("pay that only a copy states is kept", async () => {
    const own = posting("payly");
    const copy = { ...own, source: "remotive", externalId: `remotive:${++n}`, url: `https://remotive.com/jobs/${n}`, salaryMin: 90_000, salaryMax: 120_000, currency: "USD", salaryPeriod: "year" as const };
    const { jobIds } = await ingestJobs([own, copy]);
    for (let i = 0; i < 2; i++) {
      expect(await ingestJobs([own, copy])).toMatchObject({ updatedIds: [] });
      expect(await jobRow(jobIds[0])).toMatchObject({ source: "greenhouse", salaryMin: 90_000, salaryPeriod: "year" });
    }
  });

  it("the monthly hiring thread: this month's post takes the place of last month's", async () => {
    const at = (month: number, o: Partial<RawJob> = {}) => posting("threadly", { source: "hn", externalId: `hn:${++n}`, url: `https://news.ycombinator.com/item?id=${n}`, postedAt: new Date(Date.now() - month * 30 * DAY), ...o });
    const { jobIds } = await ingestJobs([at(1, { description: words("We need you in San Francisco every day, and we pay $150k.") })]);
    const now = at(0);
    expect(await ingestJobs([now])).toMatchObject({ inserted: 0, updatedIds: jobIds });
    // A new thread starts every month, so that's no sign of a job nobody gets
    expect(await jobRow(jobIds[0])).toMatchObject({ description: WORK, url: now.url, postedAt: now.postedAt, repostCount: 0 });
  });

  it("reading one posting says nothing about the others", async () => {
    const user = await seeker();
    const [a, b] = [posting("singly", { description: words("Payments.") }), posting("singly", { description: words("Search.") })];
    const first = await ingestJobs([a]);
    const added = await addUserJobs(user.id, [b]);
    expect(added).toMatchObject({ inserted: 1 });
    expect(await jobRow(first.jobIds[0])).toMatchObject({ externalId: a.externalId, url: a.url, description: a.description, repostCount: 0 });
    expect(await jobRow(added.jobs[0].id)).toMatchObject({ externalId: b.externalId, addedByUserId: null });
  });

  it("a link to a posting is that posting, and nothing else", async () => {
    const [asha, omar] = [await seeker(), await seeker()];
    const [a, b] = [posting("linkly", { location: "Remote - US", remote: true }), posting("linkly", { location: "Remote - India", remote: true })];
    const add = async (u: TestUser, o: object) => (await u.agent.post("/api/jobs/import").send({ company: "Linkly", location: "Remote", description: "React", ...o }).expect(201)).body.jobs[0].id as string;
    // Before we know the company: hers alone, and it stays hers when we read the other posting
    const hers = await add(asha, { title: a.title, url: `${b.url}?gh_src=x` });
    const { jobIds } = await ingestJobs([a]);
    expect(jobIds).not.toContain(hers);
    expect((await jobRow(hers)).addedByUserId).toBe(asha.id);
    await ingestJobs([a, b]);
    expect(await jobRow(hers)).toMatchObject({ addedByUserId: null, externalId: b.externalId, location: "Remote - India" });
    // Once we do: whatever title he gives it
    expect(await add(omar, { title: "Developer", url: b.url })).toBe(hers);
    // A posting we haven't read isn't one of the two we have
    const other = await add(omar, { title: a.title, url: `https://boards.greenhouse.io/linkly/jobs/${++n}999` });
    expect([hers, ...jobIds]).not.toContain(other);
  });

  it("what somebody types in goes with one of several openings only when it's clear which", async () => {
    const user = await seeker();
    const add = async (o: object) => (await user.agent.post("/api/jobs/import").send({ title: "Full Stack Engineer", company: "Guessly", ...o }).expect(201)).body.jobs[0].id as string;
    const [us, india] = [posting("guessly", { location: "Remote - US", remote: true, description: words("Our US team.") }), posting("guessly", { location: "Remote - India", remote: true, description: words("Our India team.") })];
    const { jobIds } = await ingestJobs([us, india]);
    const own = await add({ url: "https://guessly.dev/careers", remote: true, description: "React" });
    expect(jobIds).not.toContain(own);
    expect(await jobRow(own)).toMatchObject({ addedByUserId: user.id, url: "https://guessly.dev/careers" });
    expect(await add({ url: "https://guessly.dev/careers#in", location: "Remote - India", remote: true })).toBe(jobIds[1]);
    // The same page again, whatever they call it this time
    const page = "https://www.linkedin.com/jobs/view/4242";
    const first = await add({ title: "Designer", url: page, source: "linkedin" });
    expect(await add({ title: "Product Designer", url: `${page}/?refId=1`, source: "linkedin" })).toBe(first);
    // Also when several come in at once, and when one of them is a job that we have
    const seen = (title: string, id: number, o: object = {}) => ({ title, company: "Guessly", url: `https://www.linkedin.com/jobs/view/${id}`, source: "linkedin", ...o });
    const send = async (...jobs: object[]) => (await user.agent.post("/api/jobs/import").send(jobs).expect(201)).body as { inserted: number; jobs: { id: string; title: string }[] };
    const some = await send(seen("UX Designer", 4242), seen("Recruiter", 5001), seen("HR Partner", 5001), seen(india.title, 5002, { location: "Remote - India", remote: true }));
    expect(some).toMatchObject({ inserted: 1 });
    expect(some.jobs.map((j) => j.title).sort()).toEqual(["Designer", india.title, "Recruiter"].sort());
    expect(await send(seen("Something else", 5002), seen("Talent Partner", 5001))).toMatchObject({ inserted: 0 });
  });

  it("what somebody typed in only makes way for that very job", async () => {
    const user = await seeker();
    const add = async (o: object) => (await user.agent.post("/api/jobs/import").send({ title: "Designer", company: "Stayly", location: "Pune", description: "Figma", ...o }).expect(201)).body.jobs[0].id as string;
    const [profile, thread] = ["https://www.ycombinator.com/companies/stayly", "https://news.ycombinator.com/item?id=77001"];
    const typed = [await add({ url: profile }), await add({ title: "Data Analyst", url: thread })];
    // "We're hiring" isn't a job, and one comment can be about several
    const hiring = posting("stayly", { source: "yc", externalId: "yc:77", url: profile, title: "Stayly is hiring", isHiringPost: true });
    const comment = posting("stayly", { source: "hn", externalId: "hn:77001", url: thread, title: "Backend Engineer" });
    for (const inserted of [2, 0]) expect(await ingestJobs([hiring, comment])).toMatchObject({ inserted, updatedIds: [] });
    expect((await Promise.all(typed.map(jobRow))).map((j) => [j.title, j.addedByUserId, j.closedAt])).toEqual([["Designer", user.id, null], ["Data Analyst", user.id, null]]);
  });

  it("a job of ours that closed last week is worth knowing about, one from last spring isn't", async () => {
    const own = posting("lately", { location: "Pune" });
    const { jobIds } = await ingestJobs([own]);
    const user = await seeker();
    const add = async (url: string) => (await user.agent.post("/api/jobs/import").send({ title: own.title, company: "Lately", location: "Pune", url, description: "React" }).expect(201)).body.jobs[0].id as string;
    const closed = (days: number) => db.update(schema.jobs).set({ closedAt: new Date(Date.now() - days * DAY) }).where(eq(schema.jobs.id, jobIds[0]));
    await closed(7);
    expect(await add("https://www.linkedin.com/jobs/view/88001")).toBe(jobIds[0]);
    await closed(200);
    const found = await add("https://www.linkedin.com/jobs/view/88002");
    expect(found).not.toBe(jobIds[0]);
    expect(await jobRow(found)).toMatchObject({ addedByUserId: user.id, closedAt: null });
    expect((await jobRow(jobIds[0])).closedAt).not.toBeNull();
  });

  it("takes a link of any length, and knows it again", async () => {
    const user = await seeker();
    const add = async (o: object) => (await user.agent.post("/api/jobs/import").send({ title: "Designer", company: "Longly", description: "Figma", ...o }).expect(201)).body.jobs[0].id as string;
    // Every "é" takes six characters in an address
    const url = `https://longly.dev/careers/${"é".repeat(1900)}`;
    const first = await add({ url });
    expect((await jobRow(first)).url).toHaveLength(27 + 1900 * 6);
    expect(await add({ url })).toBe(first);
    expect(await add({ url, title: "Data Analyst" })).not.toBe(first);
    // Three bytes, nine characters, for each of these
    expect((await jobRow(await add({ url: `https://longly.dev/careers/${"あ".repeat(1900)}`, title: "Interpreter" }))).url).toHaveLength(27 + 1900 * 9);
  });

  it("never says that it added a job it couldn't", async () => {
    const user = await seeker();
    const res = await user.agent.post("/api/jobs/import").send({ title: "\u200b\u200b", company: "Blankly", url: "https://blankly.dev/careers/1" });
    expect(res.status, JSON.stringify(res.body)).toBe(400);
    expect(res.body.error).toContain("needs a title");
  });

  it("a company is where most of its jobs are, not where the first one is", async () => {
    const at = (location: string, i: number) => posting("officely", { title: `Engineer ${i}`, location });
    await ingestJobs(["Singapore", "New York, NY", "Remote - Germany", "New York, NY; London, UK", "San Francisco, CA", "New York, NY", "Tokyo, Japan"].map(at));
    const { companyId } = (await jobsAt("Officely"))[0];
    expect(await companyRow(companyId)).toMatchObject({ location: "New York, NY", timezone: "America/New_York" });
    // What we already know about a company stays, until its jobs clearly say otherwise
    await ingestJobs(["Paris, France", "Berlin, Germany", "Berlin, Germany"].map((l, i) => at(l, i + 20)));
    expect(await companyRow(companyId)).toMatchObject({ location: "New York, NY", timezone: "America/New_York" });
    await db.update(schema.companies).set({ location: "Singapore", timezone: "Asia/Singapore" }).where(eq(schema.companies.id, companyId!));
    await ingestJobs(["Singapore", "New York, NY", "Boston, MA", "New York, NY", "San Francisco, CA"].map((l, i) => at(l, i + 40)));
    expect(await companyRow(companyId)).toMatchObject({ location: "New York, NY", timezone: "America/New_York" });
    // "Remote (Europe)" says when people there work, but not where the company is
    await ingestJobs([posting("nowherely", { location: "Remote (Europe)", remote: true })]);
    expect(await companyRow((await jobsAt("Nowherely"))[0].companyId)).toMatchObject({ location: null, timezone: "Europe/Berlin" });
  });
});

describe("searching the list", () => {
  it("finds every word as a word, the best place first, and campaigns pick their jobs the same way", async () => {
    const user = await seeker();
    const { jobIds } = await ingestJobs([
      posting("findly", { title: "Frontend Intern", description: `${WORK} Six months, with a stipend.` }),
      posting("findly", { title: "Internal Tools Engineer", description: `${WORK} You build internal tools.` }),
      posting("findly", { title: "Backend Engineer", location: "Bangalore", description: `${WORK} Our interns learn from you.` }),
      posting("findly", { title: "Engineer, Go-To-Market", description: "You sell with us. JavaScript helps." }),
    ]);
    await scoreJobsForUser(user.id, jobIds);
    await only(user, jobIds);
    const titles = async (q: string) => ((await user.agent.get(`/api/jobs?q=${encodeURIComponent(q)}`).expect(200)).body.items as { title: string }[]).map((j) => j.title);
    expect(await titles("react intern")).toEqual(["Frontend Intern", "Backend Engineer"]);
    expect(await titles("internship")).toEqual(["Frontend Intern", "Backend Engineer"]);
    // No job says "inter", but whoever types may not be done
    expect((await titles("inter")).sort()).toEqual(["Frontend Intern", "Internal Tools Engineer"]);
    expect(await titles("react inter")).toHaveLength(2);
    expect(await titles("findly internal")).toEqual(["Internal Tools Engineer"]);
    const engineers = await titles("engineer bengaluru react"); // one of them is in "Bangalore"
    expect([...engineers].sort()).toEqual(["Backend Engineer", "Frontend Intern", "Internal Tools Engineer"]);
    expect(engineers[2]).toBe("Frontend Intern"); // only its text speaks of engineers
    expect(await titles("java")).toEqual([]);
    expect(await titles("100% _")).toEqual([]);
    expect(await titles("findly zzyzx")).toEqual([]);
    expect(await titles("(((")).toEqual([]);
    const picked = async (query: string) => ((await user.agent.post("/api/campaigns/preview").send({ filters: { query, minScore: 0 } }).expect(200)).body.items as { job: { title: string } }[]).map((t) => t.job.title).sort();
    expect(await picked("intern")).toEqual(["Backend Engineer", "Frontend Intern"]);
    expect(await picked("intern, frontend")).toEqual(["Frontend Intern"]);
    expect(await picked("go")).toEqual([]);
    expect(await picked("%")).toEqual([]);
  });

  it("the company with exactly that name comes first", async () => {
    const user = await seeker();
    await ingestJobs([posting("arcq"), posting("arcquest", { company: "Arcq Uest" }), posting("search-arcq", { company: "Search Arcq" })]);
    const { items } = (await user.agent.get("/api/companies?q=arcq").expect(200)).body as { items: { name: string }[] };
    expect(items.map((c) => c.name)).toEqual(["Arcq", "Arcq Uest", "Search Arcq"]);
  });
});

describe("whose hiring page is it?", () => {
  /** The parts of the real pages that say so. */
  const ashby = (slug: string, name: string, site: string | null) =>
    web.page(`https://jobs.ashbyhq.com/${slug}`, `<title>Jobs</title><script>window.__appData = {"environment":"production","organization":{"organizationId":"0c0ad039","name":${JSON.stringify(name)},"publicWebsite":${JSON.stringify(site)},"customJobsPageUrl":null}};</script>`);
  const lever = (at: string, name: string, site: string) =>
    web.page(`https://${at}`, `<title>${name}</title><a class="posting-title" href="https://${at}/1"><h5>Home Page Designer</h5></a><div class="main-footer-text"><p><a href="${site}">${name} Home Page</a></p><a href="https://www.lever.co/job-seeker-support/">Job seeker support</a></div>`);
  const greenhouse = (slug: string, logo: string) =>
    web.page(`https://job-boards.greenhouse.io/${slug}`, `<a href="${logo}" target="_blank" rel="noreferrer" class="logo"><img src="logo.png"></a><a class="footer-logo-link" target="_blank" href="https://www.greenhouse.com" rel="noreferrer">Greenhouse</a>`);
  const JOB = "7c1d2e3f-2222-4333-8444-666666666666";
  const postings = (slug: string) => web.page(`https://api.lever.co/v0/postings/${slug}?mode=json`, [{ id: JOB, text: "Backend Engineer", hostedUrl: `https://jobs.lever.co/${slug}/${JOB}`, categories: { location: "Bengaluru" }, descriptionPlain: WORK }]);

  it("the page says how the company writes its name and where its website is", async () => {
    ashby("openqi", "OpenQI", "https://openqi.com/");
    ashby("wandy", 'Weights & "Biases"', "https://wandy.ai"); // the address on the board fits, the name doesn't
    ashby("quietco", "Quiet Co", null);
    ashby("shady", "Shady", "https://google.com");
    lever("jobs.lever.co/kredi", "KREDI", "https://www.kredi.club/");
    lever("jobs.eu.lever.co/nordlicht", "Nordlicht &amp; Co", "https://nordlicht.example.org/start");
    greenhouse("finch", "https://www.finch.dev/careers/");
    greenhouse("wren", "https://boards.greenhouse.io/wren");
    expect(await boardOwner("ashby", "openqi")).toEqual({ name: "OpenQI", domain: "openqi.com" });
    expect(await boardOwner("ashby", "wandy")).toEqual({ name: 'Weights & "Biases"', domain: "wandy.ai" });
    expect(await boardOwner("ashby", "quietco")).toEqual({ name: "Quiet Co", domain: null });
    expect(await boardOwner("ashby", "shady")).toEqual({ name: "Shady", domain: null }); // that's somebody else's
    expect(await boardOwner("lever", "kredi")).toEqual({ name: "KREDI", domain: "kredi.club" });
    expect(await boardOwner("lever", "nordlicht@eu")).toEqual({ name: "Nordlicht & Co", domain: null });
    expect(await boardOwner("greenhouse", "finch", "Finch")).toEqual({ name: null, domain: "finch.dev" });
    expect(await boardOwner("greenhouse", "wren", "Wren")).toEqual({ name: null, domain: null });
    expect(await boardOwner("lever", "nobody")).toEqual({ name: null, domain: null });
    expect(await boardOwner("workable", "wren")).toEqual({ name: null, domain: null });
  });

  it("a page that a user adds gets the company's own name, and people can be looked up there", async () => {
    const user = await seeker();
    lever("jobs.lever.co/kreditly", "KREDitly", "https://www.kreditly.club/");
    postings("kreditly");
    const add = async () => (await user.agent.post("/api/jobs/track-careers-page").send({ url: `https://jobs.lever.co/kreditly/${JOB}`, companyName: "kreditly" }).expect(200)).body;
    const { company } = await add();
    expect(company).toMatchObject({ name: "KREDitly", domain: "kreditly.club", website: "https://kreditly.club", timezone: "Asia/Kolkata", atsType: "lever", atsToken: "kreditly" });
    expect((await jobsAt("KREDitly")).map((j) => j.companyId)).toEqual([company.id]);
    web.asked = [];
    expect((await add()).company.id).toBe(company.id);
    expect(web.asked).toEqual(["https://api.lever.co/v0/postings/kreditly?mode=json"]); // it knows whose page it is
  });

  it("companies from the settings are found out about once", async () => {
    config.DISCOVERY_COMPANIES = "lever:setly";
    onTestFinished(() => void (config.DISCOVERY_COMPANIES = undefined));
    lever("jobs.lever.co/setly", "SETly", "https://setly.io");
    postings("setly");
    expect((await runDiscovery(["ats"])).report["lever:setly"]).toEqual({ ok: true, count: 1 });
    const [found] = await jobsAt("SETly");
    expect(await companyRow(found.companyId)).toMatchObject({ name: "SETly", domain: "setly.io", atsToken: "setly" });
    web.asked = [];
    await runDiscovery(["ats"]);
    expect(web.asked.filter((url) => url.includes("setly"))).toEqual(["https://api.lever.co/v0/postings/setly?mode=json"]);
  });

  it("refreshing the research finds the website later, unless it's another company's", async () => {
    const add = async (name: string, atsToken: string) => (await db.insert(schema.companies).values({ name, atsType: "ashby", atsToken }).returning())[0];
    const [late, taken] = [await add("Lately", "lately"), await add("Takenly", "takenly")];
    await db.insert(schema.companies).values({ name: "Takenly Group", domain: "takenly.com" });
    ashby("lately", "Lately", "https://lately.dev/");
    ashby("takenly", "Takenly", "https://takenly.com/");
    expect(await researchCompany(late.id)).toMatchObject({ domain: "lately.dev", website: "https://lately.dev" });
    expect(web.asked).toContain("https://lately.dev/"); // and reads it right away
    expect(await researchCompany(taken.id)).toMatchObject({ domain: null, website: null });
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

  it("asks the server the company is on, by the name it has there", async () => {
    const user = await seeker();
    const id = "7c1d2e3f-2222-4333-8444-555555555555";
    web.page(`https://api.lever.co/v0/postings/NordLicht/${id}`, { id });
    web.page(`https://api.eu.lever.co/v0/postings/nordlicht/${id}`, { id });
    web.page("https://boards-api.eu.greenhouse.io/v1/boards/nordlicht/jobs/5", { id: 5 });
    // A short link: nobody to ask, so the page itself has to say it
    web.page("https://apply.workable.com/j/81B46579FE", "<title>Engineer 4 - Nordlicht</title>");
    const links = [`https://jobs.lever.co/NordLicht/${id}/apply`, `https://jobs.eu.lever.co/nordlicht/${id}`, "https://job-boards.eu.greenhouse.io/nordlicht/jobs/5", "https://apply.workable.com/j/81B46579FE"];
    for (const [i, url] of links.entries()) {
      const { body } = await user.agent.post("/api/jobs/import").send({ title: `Engineer ${i + 1}`, company: "Nordlicht", url }).expect(201);
      expect(await recheckJob(await jobRow(body.jobs[0].id)), url).toBe("open");
    }
    // The company is called what it's called, wherever its page is
    web.page("https://api.eu.lever.co/v0/postings/polarhund?mode=json", [{ id, text: "Backend Engineer", hostedUrl: `https://jobs.eu.lever.co/polarhund/${id}`, categories: { location: "Oslo" }, descriptionPlain: WORK }]);
    const { body } = await user.agent.post("/api/jobs/track-careers-page").send({ url: "https://jobs.eu.lever.co/polarhund" }).expect(200);
    expect(body).toMatchObject({ company: { name: "Polarhund" }, imported: 1 });
    expect(await companyRow(body.company.id)).toMatchObject({ atsType: "lever", atsToken: "polarhund@eu" });
  });

  it("twenty jobs at one company are one question, and a posting that's only handed out by link counts as open", async () => {
    const all = Array.from({ length: 5 }, (_, i) => posting("askonce", { title: `Engineer ${i}` }));
    const { jobIds } = await ingestJobs(all);
    web.page("https://boards-api.greenhouse.io/v1/boards/askonce/jobs", { jobs: all.slice(1).map((j) => ({ id: Number(j.externalId.split(":")[2]) })) });
    web.asked = [];
    const states = [];
    for (const id of jobIds) states.push(await recheckJob(await jobRow(id)));
    expect(states).toEqual(["closed", "open", "open", "open", "open"]);
    // The list, and the one that isn't on it
    expect(web.asked).toEqual(["https://boards-api.greenhouse.io/v1/boards/askonce/jobs", `https://boards-api.greenhouse.io/v1/boards/askonce/jobs/${all[0].externalId.split(":")[2]}`]);

    const user = await seeker();
    const [shown, handed] = ["11111111-2222-4333-8444-555555555555", "99999999-2222-4333-8444-555555555555"];
    const ashby = (id: string, isListed: boolean) => ({ id, title: `Engineer ${id[0]}`, jobUrl: `https://jobs.ashbyhq.com/handly/${id}`, isListed, location: "Pune", descriptionPlain: WORK });
    web.page("https://api.ashbyhq.com/posting-api/job-board/handly?includeCompensation=true", { jobs: [ashby(shown, true), ashby(handed, false)] });
    const { body } = await user.agent.post("/api/jobs/import").send({ title: "Engineer 9", company: "Handly", url: `https://jobs.ashbyhq.com/handly/${handed}` }).expect(201);
    await user.agent.post("/api/jobs/track-careers-page").send({ url: "https://jobs.ashbyhq.com/handly" }).expect(200);
    await closeMissing("ashby", "handly", [`ashby:handly:${shown}`]);
    expect(await jobRow(body.jobs[0].id)).toMatchObject({ closedAt: null, addedByUserId: user.id });
    expect(await recheckJob(await jobRow(body.jobs[0].id))).toBe("open");
    expect((await jobsAt("Handly")).filter((j) => !j.addedByUserId).map((j) => j.title)).toEqual(["Engineer 1"]);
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

describe("the search for jobs", () => {
  /** As if no source had been read and no task had run. */
  const fromScratch = () => db.update(schema.platformSettings).set({ value: {} }).where(inArray(schema.platformSettings.key, ["read", "heartbeat"]));
  const REMOTIVE = "https://remotive.com/api/remote-jobs?limit=150";

  it("reads Remotive four times a day at most, whoever asks", async () => {
    await fromScratch();
    web.page(REMOTIVE, { jobs: [{ id: 990_001, url: "https://remotive.com/remote-jobs/software-dev/engineer-990001", title: "Remote Engineer", company_name: "Farfield", description: WORK, candidate_required_location: "Worldwide" }] });
    expect((await runDiscovery(["remotive"])).report).toEqual({ remotive: { ok: true, count: 1 } });
    expect((await runDiscovery(["remotive"])).report).toEqual({});
    expect(web.asked.filter((u) => u === REMOTIVE)).toHaveLength(1);
    await db.update(schema.platformSettings).set({ value: { remotive: new Date(Date.now() - 6 * HOUR).toISOString() } }).where(eq(schema.platformSettings.key, "read"));
    expect((await runDiscovery(["remotive"])).report).toEqual({ remotive: { ok: true, count: 1 } });
  });

  it("leaves out a source that the settings switch off, whoever asks", async () => {
    await fromScratch();
    config.DISCOVERY_SKIP = ["remotive"];
    onTestFinished(() => void (config.DISCOVERY_SKIP = []));
    web.page(REMOTIVE, { jobs: [{ id: 990_002, url: "https://remotive.com/remote-jobs/software-dev/engineer-990002", title: "Remote Engineer", company_name: "Farfield", description: WORK }] });
    expect(Object.keys((await runDiscovery(["remotive", "remoteok"])).report)).toEqual(["remoteok"]);
    expect((await runDiscovery()).report).not.toHaveProperty("remotive");
    expect(web.asked).not.toContain(REMOTIVE);
  });

  it("says which sources gave no answer: down, moved, or suddenly empty", async () => {
    web.page("https://remoteok.com/api", [{ legal: "Please link back" }]);
    web.page("https://yc-oss.github.io/api/companies/hiring.json", []);
    web.page("https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=5", { hits: [{ objectID: "1", title: "Ask HN: Freelancer? Seeking freelancer?" }] });
    web.page("https://techcrunch.com/category/venture/feed/", `<rss><channel><item><title>Orbitly raises $5M seed round</title><link>https://techcrunch.com/orbitly</link></item></channel></rss>`);
    web.page("https://inc42.com/buzz/feed/", "<rss><channel><title>Inc42</title></channel></rss>");
    const { failed, report, funding } = await runDiscovery(["remoteok", "yc", "hn", "x", "funding"]);
    expect(failed).toEqual(["hn", "inc42.com", "news.crunchbase.com", "remoteok", "yc"]);
    expect(report.x).toEqual({ ok: true, count: 0 }); // there's no key for it
    expect(report["techcrunch.com"]).toEqual({ ok: true, count: 1 });
    expect(funding).toBe(1);
  });

  it("a new server looks for jobs right away, and two people asking at once start one search", async () => {
    await fromScratch();
    expect(await searchIsDue()).toBe(true);
    const [one, two] = await Promise.all([searchEverywhere(), searchEverywhere()]);
    expect(one).toBe(two);
    await runTask("discovery");
    expect(await searchIsDue()).toBe(false);
    expect(await searchIsDue(after(new Date(), 7 * HOUR))).toBe(true);
    const [notes] = await db.select().from(schema.platformSettings).where(eq(schema.platformSettings.key, "heartbeat"));
    expect((notes.value as Record<string, { ok: boolean; note?: string }>).discovery).toMatchObject({ ok: true, note: expect.stringMatching(/^No answer from .*greenhouse:/) });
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

  it("a remote job that only names offices elsewhere stays on the list, with a note to check first", async () => {
    const user = await seeker({ workCountries: ["IN"] });
    const { jobIds } = await ingestJobs([posting("lanternly", { location: "Remote; New York, NY; Austin, TX", remote: true, workMode: "remote" })]);
    await scoreJobsForUser(user.id, jobIds);
    const at = async () => (await user.agent.get(`/api/jobs/${jobIds[0]}`)).body.match;
    expect(await at()).toMatchObject({ eligible: true, headsUp: "Remote, but they only name places in the US. Check that they hire in India." });
    expect((await listed(user, jobIds))[0].match.headsUp).toContain("Check that they hire in India");
    ai.answer = (task) => (task === "match" ? { score: 70, reasons: ["Your React work fits"], concerns: ["No on-call experience"] } : null);
    const { concerns } = (await user.agent.post(`/api/jobs/${jobIds[0]}/ai-match`)).body;
    expect(concerns).toEqual([expect.stringContaining("only name places in the US"), "No on-call experience"]);
    // Somebody who can work there has nothing to check
    await user.agent.put("/api/profile").send({ preferences: { workCountries: ["IN", "US"], cities: ["Bengaluru"], workModes: [] } });
    expect(await at()).toMatchObject({ eligible: true, headsUp: null });
  });

  it("the filter by source also finds a job that we show with a link from elsewhere", async () => {
    const user = await seeker();
    const own = posting("twicethere");
    const { jobIds } = await ingestJobs([own]);
    await ingestJobs([{ ...own, source: "remoteok", externalId: "remoteok:twicethere", url: "https://remoteok.com/remote-jobs/twicethere" }]);
    await scoreJobsForUser(user.id, jobIds);
    const by = async (source: string) => (await listed(user, jobIds, `/api/jobs?source=${source}`)).length;
    expect([await by("greenhouse"), await by("remoteok"), await by("lever")]).toEqual([1, 1, 0]);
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

  it("what speaks against a job is never shown as a plus, with or without the AI", async () => {
    const user = await seeker();
    const { jobIds } = await ingestJobs([posting("proscons", { title: "Head of Tax", location: "Remote (USA)", description: `${WORK} You know Rust. 12+ years of experience.` })]);
    await scoreJobsForUser(user.id, jobIds);
    const against = ["Only open to people in the US", "Not one of the roles you're looking for", "They ask for 12+ years of experience"];
    const { match } = (await user.agent.get(`/api/jobs/${jobIds[0]}`)).body;
    expect(match.reasons).toEqual(expect.arrayContaining(match.concerns));
    expect(match.concerns).toEqual(expect.arrayContaining(against));
    const ask = async () => (await user.agent.post(`/api/jobs/${jobIds[0]}/ai-match`)).body as { source: string; reasons: string[]; concerns: string[] };
    ai.answer = () => null;
    const ours = await ask();
    expect(ours).toMatchObject({ source: "fallback", concerns: expect.arrayContaining([...against, "No Rust experience listed"]) });
    expect(ours.reasons).toEqual([expect.stringMatching(/^Matches your /)]);
    expect(new Set(ours.concerns).size).toBe(ours.concerns.length);
    // The AI's reasons take the place of ours, but its praise doesn't hide what we know
    ai.answer = (task) => (task === "match" ? { score: 40, reasons: ["Your React work fits"], concerns: ["No tax work"] } : null);
    expect(await ask()).toMatchObject({ source: "ai", concerns: ["Only open to people in the US", "No tax work"] });
    const after = (await user.agent.get(`/api/jobs/${jobIds[0]}`)).body.match;
    expect(after.reasons).toEqual(["Your React work fits", ...after.concerns]);
    expect(after.concerns).toEqual(match.concerns);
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
