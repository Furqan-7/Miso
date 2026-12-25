import { and, eq, sql } from "drizzle-orm";
import { localParts } from "shared";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, pool, schema } from "db";
import { application, approved, colleague, connect, DAY, HOUR, job, message, MINUTE, newUser, NO_GAP, notices, person, quiet, type TestUser } from "./helpers";
import { makePdf } from "./pdf";

/** Set to answer for the AI. Null = the AI is off, as in every other test. */
const ai = vi.hoisted(() => ({ answer: null as null | ((task: string, prompt: string) => unknown) }));
vi.mock("../src/lib/http", async (orig) => ({ ...(await orig<object>()), httpFetch: (await import("./mailServer")).fakeFetch }));
vi.mock("../src/lib/llm", async (original) => {
  const real = await original<typeof import("../src/lib/llm")>();
  const aiStructured: typeof real.aiStructured = async (req) => {
    const data = ai.answer?.(req.task, typeof req.prompt === "string" ? req.prompt : "");
    return data ? { data: data as never, source: "ai" } : real.aiStructured(req);
  };
  return { ...real, aiStructured };
});

const { createApp } = await import("../src/app");
const { replyScores } = await import("../src/services/jobCard");
const { loadEmailContext } = await import("../src/services/writer");
const { dispatchDue } = await import("../src/services/dispatch");
const { jobAt } = await import("../src/services/applyKit");
const { linkedPage } = await import("../src/services/proof");
const { pdfToText } = await import("../src/services/resume");
const { resumePdf } = await import("../src/services/resumePdf");
const { scoreJobsForUser } = await import("../src/ingest");
const { signSession } = await import("../src/lib/auth");
const app = createApp();

beforeEach(async () => {
  await quiet();
  ai.answer = null;
});
afterAll(() => pool.end());

const EXPERIENCE = [
  { company: "Razorpay", title: "Software Engineer Intern", start: "Jan 2025", end: "Jun 2025", description: "Helped fix bugs in the settlement reports. Built 3 dashboards in React and TypeScript. Reduced API latency by 30% with Redis caching.", technologies: ["React", "Redis"] },
];
const PROJECTS = [
  { name: "ChatDocs", description: "RAG chatbot that answers questions over PDFs.", technologies: ["Python", "LangChain"] },
  { name: "ShopSmart", description: "Storefront with payments, used by 1,200 shoppers.", technologies: ["Next.js", "PostgreSQL"], url: "https://shopsmart.example.com" },
];
/** Somebody with a full profile. */
async function candidate(o: { name?: string } = {}): Promise<TestUser> {
  const user = await newUser(app, { name: o.name ?? "Asha Verma" });
  const res = await user.agent.put("/api/profile").send({
    phone: "+91 98765 43210",
    headline: "Full stack developer",
    summary: "I build web apps with React and Node.js.",
    skills: ["Python", "React", "TypeScript", "Next.js", "Redis", "PostgreSQL"],
    projects: PROJECTS,
    experience: EXPERIENCE,
    education: [{ institution: "NIT Trichy", degree: "B.Tech", field: "Computer Science", start: "2021", end: "2025", grade: "CGPA: 8.7/10" }],
    links: { github: "https://github.com/ashav", linkedin: "https://www.linkedin.com/in/asha-verma", portfolio: "https://asha.dev" },
    targetRoles: ["fullstack", "frontend"],
    preferences: { cities: ["Bengaluru"], workModes: [] },
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return user;
}
const LINKEDIN = (rows: string[]) => `Notes:\n"When exporting your connection data, you may notice that some of the email addresses are missing."\n\nFirst Name,Last Name,URL,Email Address,Company,Position,Connected On\n${rows.join("\n")}\n`;
const importCsv = (user: TestUser, csv: string, source = "linkedin") => user.agent.post("/api/network/import").field("source", source).attach("file", Buffer.from(csv), "Connections.csv");
const jobOf = async (id: string) => (await db.select().from(schema.jobs).where(eq(schema.jobs.id, id)))[0];

describe("warm introductions", () => {
  it("shows where somebody you know works, to you and nobody else", async () => {
    const [user, stranger] = [await candidate(), await candidate()];
    const { company } = await person({ company: { name: "Paperkite Software Pvt Ltd" } });
    const opening = await job(company.id, company.name, { title: "Frontend Engineer", description: "React, Next.js and TypeScript" });
    for (const u of [user, stranger]) await scoreJobsForUser(u.id, [opening.id]);
    const res = await importCsv(user, LINKEDIN(['Meera,Nair,https://www.linkedin.com/in/meera-nair,,Paperkite,Engineering Manager,12 Mar 2024', 'Kabir,Shah,https://www.linkedin.com/in/kabir,,"Paperkite, Inc.",Accountant,1 Jan 2023', "Zoya,Khan,https://www.linkedin.com/in/zoya,,Paperkite Foods,Chef,1 Jan 2023", "No,Company,https://www.linkedin.com/in/none,,,,1 Jan 2023"]));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ imported: 3, total: 3, warm: [{ companyId: company.id, jobs: 1, people: 2 }] });

    const seen = (await user.agent.get(`/api/jobs/${opening.id}`)).body;
    expect(seen.connections.map((c: { name: string }) => c.name)).toEqual(["Meera Nair", "Kabir Shah"]); // closest to hiring first
    const list = (await user.agent.get("/api/jobs?q=Paperkite")).body.items;
    expect(list[0]).toMatchObject({ id: opening.id, youKnow: 2 });
    expect((await stranger.agent.get(`/api/jobs/${opening.id}`)).body.connections).toEqual([]);
    expect((await stranger.agent.get(`/api/companies/${company.id}`)).body.connections).toEqual([]);
    expect((await stranger.agent.get("/api/jobs?q=Paperkite")).body.items[0].youKnow).toBe(0);
  });

  it("somebody who changed jobs moves along instead of standing there twice", async () => {
    const user = await candidate();
    const before = LINKEDIN(["Meera,Nair,https://www.linkedin.com/in/meera-nair,,Oldco,Engineer,12 Mar 2024", "Ravi,Rao,https://www.linkedin.com/in/ravi,,Oldco,Engineer,12 Mar 2024"]);
    await importCsv(user, before);
    await importCsv(user, before);
    const res = await importCsv(user, LINKEDIN(["Meera,Nair,https://www.linkedin.com/in/meera-nair,,Newco,CTO,12 Mar 2024", "Ravi,Rao,https://www.linkedin.com/in/ravi,,Oldco,Lead Engineer,12 Mar 2024"]));
    expect(res.body.total).toBe(2);
    const rows = await db.select().from(schema.connections).where(eq(schema.connections.userId, user.id));
    expect(rows.map((c) => [c.name, c.company, c.position]).sort()).toEqual([["Meera Nair", "Newco", "CTO"], ["Ravi Rao", "Oldco", "Lead Engineer"]]);
  });

  it("reads a college's alumni sheet, and says what's wrong with any other file", async () => {
    const user = await candidate();
    const ok = await importCsv(user, "\uFEFFStudent Name,Batch,Current Company,Designation\r\nIshaan Gupta,2019,Zomato,SDE 2\r\n", "alumni");
    expect(ok.body).toMatchObject({ imported: 1 });
    const wrong = await importCsv(user, "Date,Amount\n2024-01-01,100\n");
    expect(wrong.status).toBe(400);
    expect(wrong.body.error).toMatch(/name and a company column/);
    expect((await user.agent.post("/api/network/import").field("source", "linkedin")).status).toBe(400);
    expect((await user.agent.post("/api/network/people").send({ name: "Tara Sen", company: "Zomato", position: "HR" })).status).toBe(201);
    expect((await user.agent.get("/api/network")).body.total).toBe(2);
    expect((await user.agent.delete("/api/network?source=alumni")).body).toEqual({ removed: 1 });
    expect((await user.agent.get("/api/network")).body.total).toBe(1);
  });

  it("drafts the ask, reminds, and names the person in an email only once they said yes", async () => {
    const user = await candidate();
    const riya = await person({ company: { name: "Lumen Labs" } });
    const other = await colleague(riya.companyId, { name: "Arjun Das", email: `arjun@${riya.company.domain}` });
    const opening = await job(riya.companyId, riya.company.name, { title: "Frontend Engineer" });
    await importCsv(user, LINKEDIN(["Meera,Nair,https://www.linkedin.com/in/meera-nair,,Lumen Labs,Designer,12 Mar 2024"]));
    const [meera] = (await user.agent.get(`/api/companies/${riya.companyId}`)).body.connections;
    const res = await user.agent.post("/api/network/intros").send({ companyId: riya.companyId, connectionId: meera.id, jobId: opening.id, contactId: riya.id });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const { intro } = res.body;
    expect(intro).toMatchObject({ connectorName: "Meera Nair", status: "draft" });
    expect(intro.text).toMatch(/^Hi Meera,/);
    for (const part of ["Lumen Labs", "Frontend Engineer", "Riya Kapoor", "you work there", "Asha Verma", opening.url]) expect(intro.text).toContain(part);
    // Miso itself writes to nobody the user knows
    expect(await db.select().from(schema.messages).where(eq(schema.messages.userId, user.id))).toEqual([]);

    const set = (status: string) => user.agent.patch(`/api/network/intros/${intro.id}`).send({ status });
    const named = async (contactId: string) => (await loadEmailContext(user.id, contactId, { tone: "casual" })).intro;
    await set("asked");
    await set("asked");
    const reminders = (await user.agent.get("/api/crm/reminders")).body.items as { text: string; dueAt: string }[];
    expect(reminders.filter((r) => r.text.includes("Meera Nair"))).toHaveLength(1);
    expect(await named(riya.id)).toBeUndefined();
    await set("agreed");
    const left = (await user.agent.get("/api/crm/reminders")).body.items as { text: string }[];
    expect(left.filter((r) => r.text.includes("Meera Nair"))).toEqual([]); // she answered: no need to ask
    expect(await named(riya.id)).toBe("Meera Nair");
    expect(await named(other.id)).toBeUndefined(); // she agreed to introduce Riya, nobody else
    const draft = (await user.agent.post("/api/outreach/drafts").send({ contactId: riya.id, jobId: opening.id })).body.message;
    expect(draft.body).toContain("Meera Nair suggested I write to you");
    await connect(user);
    const waiting = await user.agent.get(`/api/outreach/messages/${draft.id}`);
    expect(waiting.body.issues).toEqual([]);
    // She changed her mind after it was approved: it's held, and her name doesn't go out
    const ok = await user.agent.post(`/api/outreach/messages/${draft.id}/approve`).send({ sendNow: true });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    await set("declined");
    const result = await dispatchDue(new Date(Date.now() + 6 * MINUTE), NO_GAP);
    expect(result).toMatchObject({ sent: 0, held: 1 });
    expect(await message(draft.id)).toMatchObject({ status: "held", holdReasons: [expect.objectContaining({ code: "unsupported_claim" })] });
    // A request can be forgotten altogether, and then nobody may be named either
    await set("agreed");
    expect((await user.agent.delete(`/api/network/intros/${intro.id}`)).status).toBe(200);
    expect(await named(riya.id)).toBeUndefined();
    expect((await user.agent.get(`/api/companies/${riya.companyId}`)).body.intros).toEqual([]);
  });

  it("a friend's name typed in works too; somebody else's list doesn't", async () => {
    const [user, stranger] = [await candidate(), await candidate()];
    const { companyId, company } = await person();
    const res = await user.agent.post("/api/network/intros").send({ companyId, name: "Kabir Shah" });
    expect(res.body.intro.text).toContain(`${company.name}, and I thought of you because you know people there`);
    await importCsv(stranger, LINKEDIN([`Meera,Nair,https://www.linkedin.com/in/m,,${company.name},Designer,12 Mar 2024`]));
    const [meera] = await db.select().from(schema.connections).where(eq(schema.connections.userId, stranger.id));
    expect((await user.agent.post("/api/network/intros").send({ companyId, connectionId: meera.id })).status).toBe(404);
    expect((await user.agent.post("/api/network/intros").send({ companyId })).status).toBe(400);
  });
});

describe("apply and write to the hiring manager together", () => {
  it("has everything for the form and the email in one place", async () => {
    const user = await candidate();
    await connect(user);
    const cto = await person({ emailStatus: "unknown", emailConfidence: 60, emailSource: "guess" });
    const recruiter = await colleague(cto.companyId, { name: "Neha Rao", title: "Talent Partner", role: "recruiter", email: `neha@${cto.company.domain}` });
    const opening = await job(cto.companyId, cto.company.name, { source: "greenhouse", externalId: "gh:kitco:123", url: "https://boards.greenhouse.io/kitco/jobs/123" });
    const kit = (await user.agent.get(`/api/jobs/${opening.id}/kit`)).body;
    expect(kit).toMatchObject({ onCompanyBoard: true, application: null, tailored: null, coverLetter: null, message: null, contact: { id: recruiter.id }, ghost: { level: "real" } });
    expect(kit.fields).toMatchObject({ fullName: "Asha Verma", firstName: "Asha", lastName: "Verma", email: user.email, phone: "+91 98765 43210", github: "https://github.com/ashav", portfolio: "https://asha.dev/", school: "NIT Trichy", degree: "B.Tech in Computer Science", currentCompany: "" });

    const letter = await user.agent.post(`/api/jobs/${opening.id}/cover-letter`);
    expect(letter.status).toBe(201);
    expect(letter.body.coverLetter.text).toContain(opening.title);
    await approved(user, recruiter, { jobId: opening.id, sendNow: false });
    const later = (await user.agent.get(`/api/jobs/${opening.id}/kit`)).body;
    expect(later).toMatchObject({ coverLetter: { text: letter.body.coverLetter.text }, message: { status: "scheduled", toEmail: recruiter.email }, application: { appliedAt: null } });
  });

  it("names today's employer only when the resume says it's today's", async () => {
    const user = await candidate();
    const { company } = await person();
    const opening = await job(company.id, company.name);
    const currentCompany = async (dates: { start?: string; end?: string }) => {
      await user.agent.put("/api/profile").send({ experience: [{ ...EXPERIENCE[0], start: undefined, end: undefined, ...dates }] }).expect(200);
      return (await user.agent.get(`/api/jobs/${opening.id}/kit`)).body.fields.currentCompany;
    };
    expect(await currentCompany({})).toBe("");
    expect(await currentCompany({ start: "Jan 2025", end: "Jun 2025" })).toBe("");
    expect(await currentCompany({ start: "Jan 2025" })).toBe("Razorpay");
    expect(await currentCompany({ start: "Jan 2025", end: "Present" })).toBe("Razorpay");
  });

  it("the email mentions the application only after the user says it was sent", async () => {
    const user = await candidate();
    await connect(user);
    const riya = await person();
    const opening = await job(riya.companyId, riya.company.name);
    const write = async () => {
      const { body } = await user.agent.post("/api/outreach/drafts").send({ contactId: riya.id, jobId: opening.id });
      const fresh = await user.agent.post(`/api/outreach/messages/${body.message.id}/regenerate`).send({});
      return fresh.body.message as { id: string; body: string };
    };
    const before = await write();
    expect(before.body).not.toMatch(/appli(?:ed|cation)/i);
    // Typing it in yourself isn't enough either
    const claim = await user.agent.post(`/api/outreach/messages/${before.id}/approve`).send({ body: before.body.replace("\n\n", "\n\nI applied through your careers page this morning.\n\n") });
    expect(claim.status).toBe(409);
    expect(claim.body.details.needsConfirmation[0]).toMatchObject({ code: "unsupported_claim" });

    const said = await user.agent.post(`/api/jobs/${opening.id}/applied`).send({});
    expect(said.body.application.appliedAt).not.toBeNull();
    expect((await write()).body).toContain("sent my application through the form");
    const [match] = await db.select().from(schema.jobMatches).where(and(eq(schema.jobMatches.userId, user.id), eq(schema.jobMatches.jobId, opening.id)));
    expect(match.status).toBe("applied");
    await user.agent.post(`/api/jobs/${opening.id}/applied`).send({ applied: false });
    expect((await application(said.body.application.id)).appliedAt).toBeNull();
    expect((await write()).body).not.toMatch(/sent my application/);
  });

  it("the same day means the same day: approved now, out at the next good hour", async () => {
    const user = await candidate();
    await connect(user);
    const riya = await person();
    const opening = await job(riya.companyId, riya.company.name);
    await user.agent.post(`/api/jobs/${opening.id}/applied`).send({});
    const m = await approved(user, riya, { jobId: opening.id, sendNow: false });
    const at = localParts("Asia/Kolkata", m.scheduledAt!);
    expect(at.weekday).toBeGreaterThan(0);
    expect(at.weekday).toBeLessThan(6);
    expect(at.hour).toBeGreaterThanOrEqual(9);
    expect(at.hour).toBeLessThan(17);
    expect(m.scheduledAt!.getTime() - Date.now()).toBeLessThan(4 * DAY); // a weekend at most
  });

  it("finds the job behind any address of its page", async () => {
    const user = await newUser(app);
    const { company } = await person();
    const own = await job(company.id, company.name, { source: "greenhouse", externalId: "gh:findme:987", url: "https://boards.greenhouse.io/findme/jobs/987", sources: [{ source: "greenhouse", url: "https://boards.greenhouse.io/findme/jobs/987" }] });
    const page = await job(company.id, company.name, { url: "https://careers.findme.dev/jobs/12?ref=x", sources: [{ source: "manual", url: "https://careers.findme.dev/jobs/12?ref=x" }] });
    for (const url of ["https://job-boards.greenhouse.io/findme/jobs/987?gh_src=abc#app", "https://boards.greenhouse.io/findme/jobs/987/"]) expect((await jobAt(user.id, url))?.id, url).toBe(own.id);
    for (const url of ["https://careers.findme.dev/jobs/12", "https://careers.findme.dev/jobs/12/apply?x=1", "https://careers.findme.dev/jobs/12?ref=x#top"]) expect((await jobAt(user.id, url))?.id, url).toBe(page.id);
    for (const url of ["https://careers.findme.dev/jobs/1", "https://careers.findme.dev/jobs/123", "https://boards.greenhouse.io/other/jobs/987"]) expect(await jobAt(user.id, url), url).toBeNull();
    // The form in a frame on the company's own site, and the page around it
    for (const url of ["https://boards.greenhouse.io/embed/job_app?for=findme&token=987", "https://job-boards.greenhouse.io/embed/job_app?token=987&for=findme", "https://boards.greenhouse.io/embed/job_app?token=987", "https://findme.dev/careers?gh_jid=987&gh_src=x"]) expect((await jobAt(user.id, url))?.id, url).toBe(own.id);
    const id = "5a5e5f6a-1111-4222-8333-944445555666";
    const framed = await job(company.id, company.name, { source: "ashby", externalId: `ashby:findme:${id}`, url: `https://jobs.ashbyhq.com/findme/${id}` });
    expect((await jobAt(user.id, `https://findme.dev/careers?ashby_jid=${id}`))?.id).toBe(framed.id);
    // Workable's own share button gives a short link that leaves out the company
    const short = await job(company.id, company.name, { source: "workable", externalId: "workable:findme:81B46579FE", url: "https://apply.workable.com/findme/j/81B46579FE/" });
    for (const url of ["https://apply.workable.com/j/81B46579FE", "https://apply.workable.com/findme/j/81B46579FE/apply/"]) expect((await jobAt(user.id, url))?.id, url).toBe(short.id);
    expect(await jobAt(user.id, "https://apply.workable.com/somebody/j/81B46579FE/")).toBeNull();
  });

  it("tells postings apart that share one address", async () => {
    const user = await newUser(app);
    const { company } = await person();
    const saved = (url: string) => job(company.id, company.name, { url, externalId: `extension:${url}`, sources: [{ source: "extension", url }] });
    const [five, six, seen, plain] = [await saved("https://many.dev/careers?job=5"), await saved("https://many.dev/careers?job=6&utm_source=x"), await saved("https://www.linkedin.com/jobs/view/4001"), await saved("https://one.dev/openings/designer")];
    const at = async (url: string) => (await jobAt(user.id, url))?.id ?? null;
    expect(await at("https://many.dev/careers?ref=a&job=5")).toBe(five.id);
    expect(await at("https://many.dev/careers?job=6")).toBe(six.id);
    expect(await at("https://www.linkedin.com/jobs/search/?currentJobId=4001&keywords=react")).toBe(seen.id);
    expect(await at("https://in.linkedin.com/jobs/view/frontend-engineer-at-many-4001/")).toBe(seen.id);
    expect(await at("https://one.dev/openings/designer/apply?utm_medium=mail&lang=en")).toBe(plain.id);
    // The page that lists them all is none of them, and neither is one we never saw
    for (const url of ["https://many.dev/careers", "https://many.dev/careers?job=7", "https://www.linkedin.com/jobs/search/?currentJobId=4002", "https://one.dev/openings/designer?job_id=9", "https://one.dev/openings/design%"]) expect(await at(url), url).toBeNull();
  });
});

describe("the resume, tailored to one job", () => {
  const target = async () => {
    const { company } = await person();
    return job(company.id, company.name, { title: "Frontend Engineer", description: "You will build React dashboards with TypeScript and Next.js. Kafka is a plus." });
  };

  it("moves and rewords, refuses anything new, and every change can be taken back", async () => {
    const user = await candidate();
    const opening = await target();
    ai.answer = (task) =>
      task === "tailor"
        ? {
            lines: [
              { id: "e0.1", text: "Built 3 React dashboards in TypeScript.", why: "They build React dashboards" },
              { id: "e0.2", text: "Reduced API latency by 60% with Redis and Kafka.", why: "Kafka is a plus" },
              { id: "e0.0", text: "Led the settlement reports team.", why: "Shows leadership" },
              { id: "p9.9", text: "Not a line of this resume", why: "" },
            ],
          }
        : null;
    const res = await user.agent.post(`/api/jobs/${opening.id}/resume`);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.refused).toBe(2);
    const { content } = res.body.resume;
    const texts = content.experience[0].lines.map((l: { text: string }) => l.text);
    expect(texts).toEqual(["Built 3 React dashboards in TypeScript.", "Helped fix bugs in the settlement reports.", "Reduced API latency by 30% with Redis caching."]);
    expect(content.projects[0].name).toBe("ShopSmart");
    expect(content.missing).toContain("Kafka");
    expect(JSON.stringify([content.skills, content.experience, content.projects])).not.toMatch(/Kafka|60%|Led /);
    const reworded = content.changes.find((c: { kind: string }) => c.kind === "reworded");
    expect(reworded).toMatchObject({ id: "e0.1", before: "Built 3 dashboards in React and TypeScript.", after: "Built 3 React dashboards in TypeScript.", why: "They build React dashboards" });

    const back = (await user.agent.patch(`/api/jobs/${opening.id}/resume`).send({ undo: ["e0.1"] })).body.resume;
    expect(JSON.stringify(back.content)).not.toContain("3 React dashboards");
    expect(back.content.changes.some((c: { kind: string }) => c.kind === "reworded")).toBe(false);
  });

  it("makes a PDF whose text a machine can read, and goes on to a second page", async () => {
    const user = await candidate({ name: "Zoë Łukasz Đặng" });
    const many = Array.from({ length: 14 }, (_, i) => ({ name: `Project ${i + 1}`, description: `Built part ${i + 1} of a storefront with payments. Wrote tests for it. Moved it to new servers without losing an order.`, technologies: ["React", "PostgreSQL"] }));
    await user.agent.put("/api/profile").send({ projects: [...PROJECTS, ...many] });
    const opening = await target();
    expect((await user.agent.get(`/api/jobs/${opening.id}/resume.pdf`)).status).toBe(404);
    await user.agent.post(`/api/jobs/${opening.id}/resume`);
    const pdf = await user.agent.get(`/api/jobs/${opening.id}/resume.pdf`).buffer(true).parse((res, done) => {
      const parts: Buffer[] = [];
      res.on("data", (d: Buffer) => parts.push(d));
      res.on("end", () => done(null, Buffer.concat(parts)));
    });
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    const file = pdf.body as Buffer;
    expect(file.subarray(0, 5).toString()).toBe("%PDF-");
    expect(file.toString("latin1").match(/\/Type \/Page\b/g)!.length).toBeGreaterThan(1);
    const text = (await pdfToText(file)).replace(/\s+/g, " ");
    for (const part of ["Zoë Łukasz Đặng", "Full stack developer", user.email, "EXPERIENCE", "Software Engineer Intern, Razorpay", "Reduced API latency by 30% with Redis caching.", "ShopSmart", "Project 14", "B.Tech in Computer Science, NIT Trichy", "CGPA: 8.7/10"]) expect(text).toContain(part);
    expect(text).not.toContain("Kafka");
  });

  it("refuses to print boxes instead of letters", async () => {
    const content = { headline: "", summary: null, skills: ["React"], experience: [], projects: [], education: [], changes: [], missing: [] };
    await expect(resumePdf(content, { name: "आशा वर्मा", email: "a@b.co", links: {} })).rejects.toMatchObject({ status: 422 });
    await expect(resumePdf({ ...content, headline: "Engineer 🚀 at\u0007 work" }, { name: "Asha", email: "a@b.co", links: {} })).resolves.toBeInstanceOf(Buffer);
  });

  it("goes with the application while it's current; after the profile changed, the user's own file does", async () => {
    const user = await candidate();
    const opening = await target();
    const file = makePdf(["Asha Verma", "My own resume"]);
    await user.agent.post("/api/profile/resume").attach("file", file, "asha.pdf");
    const ext = `Bearer ${await signSession(user.id, 1, "extension")}`;
    const kit = async () => (await request(app).get("/api/extension/kit").query({ url: opening.url }).set("authorization", ext)).body;
    expect((await kit()).resume).toEqual({ name: "Asha_Verma_Resume.pdf", tailored: false });
    await user.agent.post(`/api/jobs/${opening.id}/resume`);
    expect((await kit()).resume).toEqual({ name: "Asha_Verma_Resume.pdf", tailored: true });
    await new Promise((ok) => setTimeout(ok, 5));
    await user.agent.put("/api/profile").send({ headline: "Frontend developer" });
    expect((await user.agent.get(`/api/jobs/${opening.id}/resume`)).body.resume.stale).toBe(true);
    expect((await kit()).resume.tailored).toBe(false);
    await user.agent.post(`/api/jobs/${opening.id}/resume`);
    expect((await user.agent.get(`/api/jobs/${opening.id}/resume`)).body.resume).toMatchObject({ stale: false, content: { headline: "Frontend developer" } });
  });

  it("without the AI it still sorts, costs nothing, and an empty profile is told what to do", async () => {
    const user = await candidate();
    const opening = await target();
    const res = await user.agent.post(`/api/jobs/${opening.id}/resume`);
    expect(res.body.resume.source).toBe("fallback");
    const used = (await user.agent.get("/api/billing")).body;
    expect(JSON.stringify(used.usage ?? used)).toMatch(/"ai_drafts":0|"ai_drafts":\{"used":0/);
    const empty = await newUser(app);
    await empty.agent.put("/api/profile").send({ projects: [], experience: [] });
    expect((await empty.agent.post(`/api/jobs/${opening.id}/resume`)).body.error).toMatch(/Add your resume first/);
  });
});

describe("is this job real?", () => {
  it("shows its reasons on the job page and a verdict in the list", async () => {
    const user = await candidate();
    const { company } = await person({ company: { recentNews: [] } });
    const fresh = await job(company.id, company.name, { source: "greenhouse", externalId: "gh:ghostco:1", salaryMin: 900_000, currency: "INR", postedAt: new Date(Date.now() - 2 * DAY), title: "Frontend Engineer, Growth" });
    const stale = await job(company.id, company.name, { title: "Frontend Engineer, Talent Pool", description: "We are always looking for great React and TypeScript people. Join our talent community.", postedAt: new Date(Date.now() - 200 * DAY), repostCount: 3 });
    const check = async (id: string) => (await user.agent.get(`/api/jobs/${id}`)).body.ghost;
    expect(await check(fresh.id)).toMatchObject({ level: "real", signals: expect.arrayContaining([{ label: "Posted 2 days ago", good: true }, { label: "Still on their hiring page (checked today)", good: true }, { label: "States the pay", good: true }]) });
    const bad = await check(stale.id);
    expect(bad.level).toBe("ghost");
    expect(bad.signals.map((s: { label: string }) => s.label)).toEqual(expect.arrayContaining(["Posted 7 months ago", "Posted again 3 times since we first saw it", "Reads like a standing ad for future openings"]));
    await scoreJobsForUser(user.id, [fresh.id, stale.id]);
    const list = (await user.agent.get(`/api/jobs?q=${encodeURIComponent(company.name)}`)).body.items as { id: string; ghost: { level: string } }[];
    expect(Object.fromEntries(list.map((j) => [j.id, j.ghost.level]))).toEqual({ [fresh.id]: "real", [stale.id]: "ghost" });
  });

  it("layoffs at the company count against it", async () => {
    const user = await candidate();
    const { company } = await person({ company: { name: "Brightloom", recentNews: [{ title: "Brightloom lays off 200 employees", url: "https://news.example.com/1", date: new Date(Date.now() - 10 * DAY).toISOString() }] } });
    const opening = await job(company.id, company.name);
    const { ghost, company: card } = (await user.agent.get(`/api/jobs/${opening.id}`)).body;
    expect(ghost.signals).toContainEqual({ label: "Recent news: Brightloom lays off 200 employees", good: false });
    expect((await user.agent.get(`/api/companies/${card.id}`)).body.warning).toMatchObject({ title: "Brightloom lays off 200 employees" });
  });
});

describe("how often a company replies", () => {
  /** `answers[i]` = after how many days person i answered; null = never. Sent `ago` days ago. */
  async function history(companyId: string, senders: number, answers: (number | null)[], ago = 30) {
    const users = await Promise.all(Array.from({ length: senders }, () => newUser(app)));
    for (const [i, days] of answers.entries()) {
      const user = users[i % senders];
      const c = await colleague(companyId, { name: `Person ${i} ${companyId.slice(0, 4)}`, email: `p${i}.${companyId.slice(0, 8)}@example.org` });
      const [a] = await db.insert(schema.applications).values({ userId: user.id, companyId, contactId: c.id, roleTitle: `r${i}` }).returning();
      const sentAt = new Date(Date.now() - ago * DAY);
      const base = { userId: user.id, applicationId: a.id, contactId: c.id, toEmail: c.email!, subject: "Hi", body: "Hi", status: "sent" as const };
      await db.insert(schema.messages).values([{ ...base, kind: "cold", sentAt, trackingId: `h1-${companyId}-${i}` }, { ...base, kind: "followup", step: 1, sentAt: new Date(sentAt.getTime() + 3 * DAY), trackingId: `h2-${companyId}-${i}` }]);
      if (days !== null) await db.insert(schema.replies).values({ userId: user.id, applicationId: a.id, fromEmail: c.email!, subject: "Re: Hi", body: "Sure", category: "interested", receivedAt: new Date(sentAt.getTime() + days * DAY), providerMessageId: `r-${companyId}-${i}` });
    }
    return users;
  }
  const score = async (companyId: string) => (await replyScores([companyId])).get(companyId)!;

  it("speaks up only when there's a crowd to hide in", async () => {
    const [few, two, crowd] = [await person(), await person(), await person()];
    await history(few.companyId, 3, [1, null, null, null, null, null, null, null, null]);
    await history(two.companyId, 2, Array<number | null>(12).fill(null));
    expect(await score(few.companyId)).toEqual({ known: false, text: "Not enough emails yet to say how often they reply." });
    expect((await score(two.companyId)).known).toBe(false);
    const [user] = await history(crowd.companyId, 4, [1.5, 1, 1.8, ...Array<null>(9).fill(null)]);
    expect(await score(crowd.companyId)).toEqual({ known: true, rate: 0.25, text: "Replies to 1 in 4, usually within 2 days." });
    const opening = await job(crowd.companyId, crowd.company.name);
    expect((await user.agent.get(`/api/jobs/${opening.id}`)).body.replyScore.text).toBe("Replies to 1 in 4, usually within 2 days.");
  });

  it("doesn't count a machine's answer, or an email that hasn't had two weeks", async () => {
    const [away, recent] = [await person(), await person()];
    await history(away.companyId, 3, [1, 1, ...Array<null>(8).fill(null)]);
    await db.update(schema.replies).set({ category: "out_of_office" }).where(sql`${schema.replies.providerMessageId} like ${`r-${away.companyId}-%`}`);
    expect(await score(away.companyId)).toMatchObject({ known: true, rate: 0, text: "No replies to the last 10+ emails." });
    await history(recent.companyId, 3, Array<number | null>(12).fill(null), 5);
    expect((await score(recent.companyId)).known).toBe(false);
  });
});

describe("a job goes by the name people would say", () => {
  const HIRING = { title: "Engineering roles (hiring)", description: "We make billing software with React." };
  const LISTED = { title: "Senior Frontend Engineers (m/w/d) - Berlin [R14418]", description: "You know React and TypeScript." };

  it("in emails, whether or not the post names a job", async () => {
    const user = await candidate();
    const write = async (post: object) => {
      const riya = await person();
      const { id } = await job(riya.companyId, riya.company.name, post);
      const res = await user.agent.post("/api/outreach/drafts").send({ contactId: riya.id, jobId: id });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return { ...res.body.message, company: riya.company.name } as { subject: string; body: string; evidence: { status: string }[]; company: string };
    };
    const open = await write(HIRING);
    expect(open.body).toContain(`I saw that ${open.company} is hiring`);
    expect(open.body).toContain("considered for an internship or junior role");
    expect(`${open.subject} ${open.body}`).not.toMatch(/roles|\(hiring\)/);
    const named = await write(LISTED);
    expect(named.body).toContain(`I saw the Senior Frontend Engineer opening at ${named.company}`);
    expect(`${named.subject} ${named.body}`).not.toMatch(/m\/w\/d|Berlin|R14418|Engineers/);
    for (const m of [open, named]) expect(m.evidence.filter((e) => e.status === "not_found")).toEqual([]);
  });

  it("the AI is told what to call it", async () => {
    const user = await candidate();
    await user.agent.put("/api/profile").send({ experienceLevel: "experienced" }).expect(200);
    const prompts: string[] = [];
    ai.answer = (_task, prompt) => (prompts.push(prompt), null);
    const riya = await person();
    for (const post of [HIRING, LISTED]) {
      const { id } = await job(riya.companyId, riya.company.name, post);
      expect((await user.agent.post("/api/outreach/generate").send({ kind: "cover_letter", contactId: riya.id, jobId: id })).status).toBe(201);
    }
    expect(prompts[0]).toContain('"sayItAs":null');
    expect(prompts[0]).toContain("The sender is looking for an engineering role.");
    expect(prompts[1]).toContain('"sayItAs":"Senior Frontend Engineer"');
    expect(prompts[1]).not.toContain("The sender is looking for");
  });

  it("on the public profile and on the page for a company", async () => {
    const user = await candidate();
    await user.agent.put("/api/profile").send({ publicVisible: true });
    const slug = (await user.agent.get("/api/auth/me")).body.user.publicSlug;
    const { companyId, company } = await person();
    const [open, named] = [await job(companyId, company.name, HIRING), await job(companyId, company.name, LISTED)];
    const shown = async (id: string) => (await request(app).get(`/api/public/${slug}?for=${id}`)).body.tailoredFor;
    expect(await shown(open.id)).toBe(company.name);
    expect(await shown(named.id)).toBe(`Senior Frontend Engineer at ${company.name}`);
    const page = async (jobId: string) => (await user.agent.post("/api/proof").send({ companyId, jobId })).body.page.content.noticed;
    expect(await page(open.id)).toBe("You're hiring, and your post mentions React.");
    expect(await page(named.id)).toBe("Your Senior Frontend Engineer post asks for React and TypeScript.");
  });
});

describe("a page made for one company", () => {
  const IDEA = { headline: "Faster refunds for Tidewater", noticed: "Your site says you sell payment software for clinics.", idea: "You could show patients where their refund is. I could build a small status page with React and Svelte. 85% of patients ask about it. It would save your support team questions.", steps: ["List the refund states", "Build the page", "Cut tickets by 40%"] };

  it("is written from their site, private until published, and linked in the email while it's live", async () => {
    const user = await candidate();
    await connect(user);
    const riya = await person({ company: { name: "Tidewater", product: "Payment software for clinics" } });
    ai.answer = (task) => (task === "proof_page" ? IDEA : null);
    const res = await user.agent.post("/api/proof").send({ companyId: riya.companyId });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const { page } = res.body;
    // Invented numbers are out; a tool the user would like to use may stay in an idea
    expect(page.content.idea).toBe("You could show patients where their refund is. I could build a small status page with React and Svelte. It would save your support team questions.");
    expect(page.content.steps).toEqual(["List the refund states", "Build the page"]);
    expect(page.url).toMatch(/\/for\/tidewater-/);

    const visitor = () => request(app).get(`/api/public/proof/${page.slug}`);
    const draft = async () => (await user.agent.post("/api/outreach/drafts").send({ contactId: riya.id })).body.message;
    expect((await visitor()).status).toBe(404);
    expect((await draft()).body).not.toContain("/for/");

    const live = await user.agent.patch(`/api/proof/${page.id}`).send({ published: true, showProject: false });
    expect(live.body).toMatchObject({ page: { published: true }, sentWith: 0 });
    const seen = (await visitor()).body;
    expect(seen).toMatchObject({ company: "Tidewater", content: { headline: IDEA.headline }, person: { name: "Asha Verma", links: { github: "https://github.com/ashav" } } });
    expect(seen.content.project).toBeUndefined();
    expect(JSON.stringify(seen)).not.toContain(user.email);
    expect((await user.agent.get(`/api/companies/${riya.companyId}`)).body.proof).toMatchObject({ id: page.id, views: 1 });

    const again = await user.agent.post(`/api/outreach/messages/${(await draft()).id}/regenerate`).send({});
    expect(again.body.message.body).toContain(page.url);
    const ok = await user.agent.post(`/api/outreach/messages/${again.body.message.id}/approve`).send({});
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    // A new draft can't replace a page somebody may be reading
    expect((await user.agent.post("/api/proof").send({ companyId: riya.companyId })).status).toBe(409);

    await db.update(schema.messages).set({ status: "sent", sentAt: new Date(), proofSlug: linkedPage(again.body.message.body), body: "" }).where(eq(schema.messages.id, again.body.message.id));
    expect((await user.agent.patch(`/api/proof/${page.id}`).send({ published: false })).body.sentWith).toBe(1);
    expect((await visitor()).status).toBe(404);
  });

  it("asks for what it needs first, and never publishes an empty page", async () => {
    const user = await candidate();
    const { companyId } = await person();
    const post = (body: object) => user.agent.post("/api/proof").send({ companyId, ...body });
    expect((await post({ kind: "fix" })).body.error).toMatch(/what you found/);
    expect((await post({ kind: "demo", notes: "A demo" })).body.error).toMatch(/link to your demo/);
    expect((await post({ kind: "demo", demoUrl: "javascript:alert(1)" })).status).toBe(400);
    const { page, source } = (await post({ kind: "demo", demoUrl: "demo.asha.dev/tidewater", notes: "It shows refunds." })).body;
    expect(source).toBe("fallback");
    expect(page.content.demoUrl).toBe("https://demo.asha.dev/tidewater");
    const patch = (body: object) => user.agent.patch(`/api/proof/${page.id}`).send(body);
    expect((await patch({ published: true })).body.error).toMatch(/Write the idea/);
    expect((await patch({ idea: "A page where patients see what happened to their refund, without calling anybody.", published: true, demoUrl: "" })).body.error).toMatch(/link to your demo/);
    expect((await patch({ idea: "A page where patients see what happened to their refund, without calling anybody.", published: true })).body.page.published).toBe(true);
    expect((await patch({ idea: "" })).status).toBe(400); // live pages stay filled in
    expect((await user.agent.delete(`/api/proof/${page.id}`)).body).toEqual({ sentWith: 0 });
    expect((await request(app).get(`/api/public/proof/${page.slug}`)).status).toBe(404);
  });
});

describe("what was true when it was written has to be true when it leaves", () => {
  const send = () => dispatchDue(new Date(Date.now() + 6 * MINUTE), NO_GAP);
  /** Approved, with "Send now". */
  async function ready(o: { sentence?: string; confirm?: string[] } = {}) {
    const user = await candidate();
    await connect(user);
    const riya = await person();
    const opening = await job(riya.companyId, riya.company.name);
    const { message: draft } = (await user.agent.post("/api/outreach/drafts").send({ contactId: riya.id, jobId: opening.id })).body;
    const body = o.sentence ? draft.body.replace("\n\n", `\n\n${o.sentence}\n\n`) : draft.body;
    const ok = await user.agent.post(`/api/outreach/messages/${draft.id}/approve`).send({ body, sendNow: true, confirm: o.confirm });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    return { user, riya, opening, id: draft.id as string };
  }

  it("a number corrected on the resume", async () => {
    const { user, id } = await ready({ sentence: "I reduced API latency by 30% with Redis caching at Razorpay." });
    await user.agent.put("/api/profile").send({ experience: [{ ...EXPERIENCE[0], description: EXPERIENCE[0].description.replace("30%", "20%") }] });
    expect(await send()).toMatchObject({ sent: 0, held: 1 });
    expect((await message(id)).holdReasons).toEqual([expect.objectContaining({ code: "unsupported_claim", message: expect.stringContaining('"30%"') })]);
    // Opening it shows which sentence, and correcting that sentence is enough
    const { message: m, issues } = (await user.agent.get(`/api/outreach/messages/${id}`)).body;
    expect(issues.map((i: { code: string }) => i.code)).toEqual(["unsupported_claim"]);
    expect(m.evidence.filter((e: { status: string }) => e.status === "not_found").map((e: { sentence: string }) => e.sentence)).toEqual(["I reduced API latency by 30% with Redis caching at Razorpay."]);
    expect((await user.agent.post(`/api/outreach/messages/${id}/approve`).send({ body: m.body.replace("30%", "20%"), sendNow: true })).status).toBe(200);
    expect(await send()).toMatchObject({ sent: 1, held: 0 });
  });

  it("\"send anyway\" covers what the user saw, not what stopped being true afterwards", async () => {
    const kept = await ready({ sentence: "I also speak at the Zanzibar meetup.", confirm: ["unsupported_claim"] });
    expect(await send()).toMatchObject({ sent: 1, held: 0 });
    expect((await message(kept.id)).status).toBe("sent");
    const { user, id } = await ready({ sentence: "I also speak at the Zanzibar meetup. I reduced API latency by 30% with Redis caching at Razorpay.", confirm: ["unsupported_claim"] });
    await user.agent.put("/api/profile").send({ experience: [] });
    expect(await send()).toMatchObject({ sent: 0, held: 1 });
    const [reason] = (await message(id)).holdReasons;
    expect(reason.message).toContain("30%");
    expect(reason.message).not.toContain("Zanzibar");
  });

  it("a page that was taken down", async () => {
    const user = await candidate();
    await connect(user);
    const riya = await person();
    const { page } = (await user.agent.post("/api/proof").send({ companyId: riya.companyId })).body;
    await user.agent.patch(`/api/proof/${page.id}`).send({ idea: "A page where customers see the state of their order without writing to support.", published: true });
    const m = await approved(user, riya);
    expect(m.body).toContain(page.url);
    await user.agent.patch(`/api/proof/${page.id}`).send({ published: false });
    expect(await send()).toMatchObject({ sent: 0, held: 1 });
    expect((await message(m.id)).holdReasons.map((h) => h.code)).toContain("unknown_link");
  });

  it("a job that turned out to be at another company with the same name", async () => {
    const { user, opening, id } = await ready();
    const other = await person();
    await db.update(schema.jobs).set({ companyId: other.companyId }).where(eq(schema.jobs.id, opening.id));
    expect(await send()).toMatchObject({ sent: 0, held: 1 });
    expect((await message(id)).holdReasons.map((h) => h.code)).toContain("wrong_company");
    expect((await user.agent.get(`/api/outreach/messages/${id}`)).status).toBe(200);
    const fresh = (await user.agent.post(`/api/outreach/messages/${id}/regenerate`).send({})).body.message;
    expect(fresh.body).not.toContain(opening.title);
  });

  it("their news and posts stay a source after they scrolled off our list", async () => {
    const user = await candidate();
    await connect(user);
    const riya = await person({ company: { recentNews: [{ title: "Lumenly raises $12M Series A for its storefront product", url: "https://news.example.com/2", date: new Date().toISOString() }], name: "Lumenly", product: "storefront builder" } });
    const { message: draft } = (await user.agent.post("/api/outreach/drafts").send({ contactId: riya.id })).body;
    const body = draft.body.replace("\n\n", "\n\nCongrats on raising a $12M Series A.\n\n");
    expect((await user.agent.post(`/api/outreach/messages/${draft.id}/approve`).send({ body, sendNow: true })).status).toBe(200);
    await db.update(schema.companies).set({ recentNews: [] }).where(eq(schema.companies.id, riya.companyId));
    expect(await send()).toMatchObject({ sent: 1, held: 0 });
  });
});

describe("the Chrome extension", () => {
  const extension = async (user: TestUser) => {
    const token = `Bearer ${await signSession(user.id, 1, "extension")}`;
    return {
      get: (path: string, query: object = {}) => request(app).get(`/api/extension/${path}`).query(query).set("authorization", token),
      post: (path: string, body: object) => request(app).post(`/api/extension/${path}`).set("authorization", token).send(body),
    };
  };

  it("one click on a job page: company, job, the right person and one draft, however often it's clicked", async () => {
    const user = await candidate();
    const ext = await extension(user);
    const riya = await person({ company: { name: "Clickwell", domain: "clickwell.dev" } });
    const page = { url: "https://clickwell.dev/careers/frontend-engineer", title: "Frontend Engineer | Clickwell", text: "Frontend Engineer. You will build our web app with React and TypeScript.", job: { title: "Frontend Engineer", company: "Clickwell", location: "Bengaluru", description: "You will build our web app with React and TypeScript." } };
    const first = await ext.post("capture", page);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body).toMatchObject({ company: { id: riya.companyId }, target: { id: riya.id }, draft: { status: "pending_approval" }, note: null });
    expect(first.body.appUrl).toContain(`/outreach?message=${first.body.draft.id}`);
    expect(await jobOf(first.body.jobId)).toMatchObject({ title: "Frontend Engineer", source: "extension", companyId: riya.companyId });
    const second = await ext.post("capture", page);
    expect(second.body).toMatchObject({ jobId: first.body.jobId, draft: { id: first.body.draft.id } });

    // The same page's form: the answers and which file goes in
    const kit = (await ext.get("kit", { url: `${page.url}/apply?utm=1` })).body;
    expect(kit).toMatchObject({ job: { id: first.body.jobId }, appliedAt: null, resume: null, fields: { firstName: "Asha" }, message: { id: first.body.draft.id } });
    await ext.post("applied", { jobId: first.body.jobId });
    expect((await ext.get("kit", { url: page.url })).body.appliedAt).not.toBeNull();
    // Any other form still gets the answers
    expect((await ext.get("kit", { url: "https://forms.example.com/1" })).body).toMatchObject({ job: null, fields: { email: user.email } });
  });

  it("a LinkedIn profile adds the person for this user only, and a page about nobody says so", async () => {
    const [user, stranger] = [await candidate(), await candidate()];
    const ext = await extension(user);
    const { company, companyId } = await person({ company: { emailPattern: "{first}", emailPatternConfidence: 0.9 } });
    const res = await ext.post("capture", { url: "https://www.linkedin.com/in/neha-rao/?x=1", person: { name: "Neha Rao, PMP", title: "Head of Engineering", company: company.name } });
    expect(res.body).toMatchObject({ company: { id: companyId }, target: { name: "Neha Rao", linkedinUrl: "https://www.linkedin.com/in/neha-rao/", email: `neha@${company.domain}` } });
    expect((await stranger.agent.get(`/api/companies/${companyId}`)).body.contacts.map((c: { name: string }) => c.name)).toEqual(["Riya Kapoor"]);
    const nobody = await ext.post("capture", { url: "https://www.linkedin.com/feed/", title: "Feed" });
    expect(nobody.status).toBe(400);
    expect(nobody.body.error).toMatch(/can't tell which company/);
  });
});

describe("what the user hears about", () => {
  it("an introduction reminder arrives when it's due", async () => {
    const user = await candidate();
    const { companyId } = await person();
    const { intro } = (await user.agent.post("/api/network/intros").send({ companyId, name: "Kabir Shah" })).body;
    await user.agent.patch(`/api/network/intros/${intro.id}`).send({ status: "asked" });
    const { runTask } = await import("../src/tasks");
    await db.update(schema.reminders).set({ dueAt: new Date(Date.now() - HOUR) }).where(eq(schema.reminders.userId, user.id));
    await runTask("reminders");
    expect((await notices(user)).map((x) => `${x.title} ${x.body}`).join("\n")).toContain("Did Kabir Shah answer about the introduction?");
  });
});

describe("the tracker", () => {
  const log = async (user: TestUser, body: object) => (await user.agent.post("/api/crm/applications").send(body).expect(201)).body.application as typeof schema.applications.$inferSelect;

  it("keeps the link the user typed, and says they applied only when they did", async () => {
    const user = await newUser(app);
    const events = async (id: string) => ((await user.agent.get(`/api/crm/applications/${id}`)).body.events as { type: string; payload: { url?: string } }[]).map((e) => `${e.type} ${e.payload.url ?? ""}`.trim());
    const found = await log(user, { company: "Notion", roleTitle: "Designer", url: "notion.so/careers/7", stage: "found" });
    expect(found).toMatchObject({ stage: "found", appliedAt: null });
    expect((await events(found.id)).sort()).toEqual(["created", "job_link https://notion.so/careers/7"]);
    const applied = await log(user, { company: "Notion", roleTitle: "Engineer", url: "https://notion.so/careers/8" });
    expect(applied).toMatchObject({ stage: "emailed", appliedAt: expect.any(String) });
    expect(await events(applied.id)).toContain("manual_apply https://notion.so/careers/8");
  });

  it("logging a company again moves its card on and stops what's waiting, but never drags it back", async () => {
    const user = await newUser(app, { plan: "pro" });
    await connect(user);
    const { company, ...contact } = await person();
    const waiting = await approved(user, contact);
    const again = { company: company.name, website: company.domain };
    expect(await log(user, { ...again, stage: "interview" })).toMatchObject({ id: waiting.applicationId, stage: "interview" });
    expect((await message(waiting.id)).status).toBe("cancelled");
    expect(await log(user, again)).toMatchObject({ id: waiting.applicationId, stage: "interview" });
  });

  it("takes a link without https, and refuses what isn't a link", async () => {
    const user = await candidate();
    const add = (url: string) => user.agent.post("/api/jobs/import").send({ title: "Frontend Engineer", company: "Linkless", url, description: "React" });
    await add("linkless.dev/jobs/1").expect(201);
    const { items } = (await user.agent.get("/api/jobs?q=Linkless")).body;
    expect(items.map((j: { url: string }) => j.url)).toEqual(["https://linkless.dev/jobs/1"]);
    for (const bad of ["", "my notes", "javascript:alert(1)"]) {
      const res = await add(bad);
      expect(res.status, bad).toBe(400);
      expect(res.body.error, bad).toContain("Enter a web address");
    }
  });

  it("says which box is wrong, and why", async () => {
    const user = await newUser(app);
    const said = async (body: object) => (await user.agent.post("/api/crm/applications").send({ company: "Notion", ...body }).expect(400)).body.error;
    expect(await said({ note: "x".repeat(5001) })).toBe("The note is too long, 5,000 characters at most");
    expect(await said({ company: " " })).toBe("The company is missing");
    expect(await said({ url: "my notes" })).toContain("Enter the job's web address");
    expect((await user.agent.put("/api/profile").send({ weeklyGoal: 900 }).expect(400)).body.error).toBe("The weekly goal can't be more than 500");
  });

  it("the dashboard counts the matches the list shows, and no others", async () => {
    const user = await newUser(app);
    const { company } = await person();
    const match = async (o: Partial<typeof schema.jobMatches.$inferInsert>, j: Partial<typeof schema.jobs.$inferInsert> = {}) =>
      db.insert(schema.jobMatches).values({ userId: user.id, jobId: (await job(company.id, company.name, j)).id, score: 80, ...o });
    await match({});
    await match({ status: "saved" });
    await match({ status: "dismissed" });
    await match({ eligible: false });
    await match({ score: 49 });
    await match({}, { closedAt: new Date() });
    await match({}, { scamScore: 70 });
    expect((await user.agent.get("/api/dashboard")).body.overview.matches.value).toBe(2);
    expect((await user.agent.get("/api/jobs?minScore=50")).body.items).toHaveLength(2);
  });
});
