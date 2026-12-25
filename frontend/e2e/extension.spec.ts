import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { ashby, embedded, greenhouse, jsonLd, lever, workable } from "./forms";

// Runs what the extension runs inside a page (extract.js and fill.js) against sample pages.
// No servers needed: each page is served from a route handler.
const source = (file: string) => readFileSync(new URL(`../../extension/${file}`, import.meta.url), "utf8").replace(/export (async )?function/, "$1function");

async function visit(page: Page, url: string, html: string) {
  await page.route("**/*", (route) => (route.request().isNavigationRequest() ? route.fulfill({ contentType: "text/html; charset=utf-8", body: html }) : route.abort()));
  await page.goto(url);
}
type Read = { kind: string; url: string; formUrl?: string; companyWebsite?: string; text?: string; job?: Record<string, string>; person?: Record<string, string> };
async function read(page: Page, url: string, html: string): Promise<Read> {
  await visit(page, url, html);
  return page.evaluate(`${source("extract.js")}\nextractPage()`);
}

test.describe("reading a page", () => {
  test("a job posting on a company's own site", async ({ page }) => {
    const r = await read(page, "https://acme.com/careers/frontend-engineer", `<html><head><title>Frontend Engineer at Acme</title><meta property="og:site_name" content="Acme Careers"></head><body><main><h1>Frontend Engineer</h1><p>React and TypeScript</p><a>Apply now</a></main></body></html>`);
    expect(r).toMatchObject({ kind: "job", job: { title: "Frontend Engineer", company: "Acme" } });
    expect(r.job?.description).toContain("React and TypeScript");
  });

  test("what the site tells search engines comes before guesses", async ({ page }) => {
    const posting = { title: "R&amp;D Engineer", hiringOrganization: { "@type": "Organization", name: "PayNest", sameAs: "https://paynest.io" }, jobLocationType: "TELECOMMUTE", jobLocation: { address: { addressLocality: "Pune", addressCountry: "IN" } }, description: "&lt;p&gt;Build &lt;b&gt;ledgers&lt;/b&gt;&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Node.js&lt;/li&gt;&lt;li&gt;SQL&lt;/li&gt;&lt;/ul&gt;" };
    const r = await read(page, "https://talentboard.dev/x/9", `<html><head><title>TalentBoard</title>${jsonLd(posting)}</head><body><h1>Great jobs</h1></body></html>`);
    expect(r).toMatchObject({ kind: "job", companyWebsite: "https://paynest.io", job: { title: "R&D Engineer", company: "PayNest", location: "Remote, Pune, IN", description: "Build ledgers\nNode.js\nSQL" } });
  });

  test("a page that lists jobs isn't a job", async ({ page }) => {
    for (const [url, body] of [
      ["https://acme.com/careers", `<h1>Careers at Acme</h1><a>Apply</a>`],
      ["https://acme.com/careers/open-roles", `<h1>Open roles</h1><a>Apply</a><a>Apply</a>`],
      ["https://acme.com/careers/engineering", `<h1>Engineering</h1><p>12 teams</p>`],
      ["https://acme.com/jobs/all", `${jsonLd({ title: "One" })}${jsonLd({ title: "Two" })}<h1>Apply to one of these</h1>`],
    ])
      expect(await read(page, url, `<html><body>${body}</body></html>`), url).toMatchObject({ kind: "company", companyWebsite: "https://acme.com" });
  });

  test("the forms of the hiring systems, without guessing the company", async ({ page }) => {
    for (const [url, html, title] of [
      ["https://job-boards.greenhouse.io/paperkite/jobs/4012", greenhouse, "Frontend Engineer"],
      ["https://jobs.lever.co/paperkite/6d2f7f0c-1111-4222-8333-944445555666/apply", lever, "Backend Engineer"],
      ["https://jobs.ashbyhq.com/paperkite/6d2f7f0c-1111-4222-8333-944445555666/application", ashby, "Data Engineer"],
      ["https://apply.workable.com/paperkite/j/AB12CD34EF/apply/", workable, "Product Engineer"],
    ]) {
      const r = await read(page, url, html);
      expect(r, url).toMatchObject({ kind: "job", job: { title } });
      expect(r.job?.company, url).toBeUndefined(); // the address says whose board it is
    }
  });

  test("a form in a frame keeps its own address", async ({ page }) => {
    const r = await read(page, "https://paperkite.dev/careers?gh_jid=4012", embedded);
    expect(r).toMatchObject({ kind: "job", formUrl: "https://job-boards.greenhouse.io/embed/job_app?for=paperkite&token=4012", job: { company: "Paperkite" } });
    expect(r.job?.title).toBeUndefined(); // "Join us" isn't one
  });

  test("a LinkedIn profile, and a job open next to a list", async ({ page }) => {
    const profile = await read(page, "https://www.linkedin.com/in/riya-kapoor/", `<html><body><h1>Riya Kapoor</h1><div class="text-body-medium">Co-founder & CEO at PayNest | ex-Google</div><p>private notes</p></body></html>`);
    expect(profile).toMatchObject({ kind: "profile", person: { name: "Riya Kapoor", title: "Co-founder & CEO", company: "PayNest" } });
    expect(JSON.stringify(profile)).not.toContain("private notes");
    const top = "job-details-jobs-unified-top-card__";
    const job = await read(page, "https://www.linkedin.com/jobs/search/?currentJobId=4001&keywords=react", `<html><body><div class="${top}job-title"><h1>React Developer</h1></div><div class="${top}company-name"><a>PayNest</a></div><div id="job-details">Build things</div></body></html>`);
    expect(job).toMatchObject({ kind: "job", url: "https://www.linkedin.com/jobs/view/4001", job: { title: "React Developer", company: "PayNest", description: "Build things" } });
  });

  test("anything else is a company's site", async ({ page }) => {
    expect(await read(page, "https://paynest.io/pricing", `<html><head><title>PayNest: checkout</title><link rel="canonical" href="/pricing"></head><body><p>Hello</p></body></html>`)).toMatchObject({ kind: "company", companyWebsite: "https://paynest.io" });
  });
});

const fields = {
  fullName: "Asha Verma", firstName: "Asha", lastName: "Verma", email: "asha@example.com", phone: "+91 98765 43210",
  linkedin: "https://www.linkedin.com/in/asha-verma", github: "https://github.com/ashav", portfolio: "https://asha.dev",
  currentCompany: "Razorpay", currentTitle: "Engineer", school: "NIT Trichy", degree: "B.Tech", yearsExperience: "2",
};
const resume = { name: "Asha_Verma_Resume.pdf", base64: Buffer.from("%PDF-1.4 resume").toString("base64") };
type Filled = { found: boolean; filled: number; resume: string; left: string[] };
async function fill(page: Page, html: string, o: object = {}, url = "https://form.test/apply"): Promise<Filled> {
  await visit(page, url, html);
  return page.evaluate(`${source("fill.js")}\nfillForm(${JSON.stringify({ fields, resume, coverLetter: "Dear team,\nhello.", ...o })})`);
}
/** What's in every box, by id or name, leaving out the empty ones. */
const answers = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll<HTMLInputElement>("input, textarea")].flatMap((el): [string, string][] => {
        const value = el.type === "file" ? (el.files?.[0]?.name ?? "") : ["radio", "checkbox"].includes(el.type) ? (el.checked ? "ticked" : "") : el.value;
        return value ? [[el.dataset.ui ?? (el.id || el.name || "unnamed"), value]] : [];
      }),
    ),
  );

test.describe("filling in a form", () => {
  test("Greenhouse: what we're sure about, and nothing else", async ({ page }) => {
    const r = await fill(page, greenhouse);
    await page.waitForTimeout(120); // the page puts back whatever it wasn't told about
    expect(await answers(page)).toEqual({ first_name: "Asha", last_name: "Verma", email: fields.email, phone: fields.phone, resume: resume.name, question_101: fields.linkedin, question_102: fields.portfolio });
    expect(r).toMatchObject({ found: true, filled: 6, resume: "attached" });
    expect(r.left).toEqual(["Country", "What are your salary expectations", "Will you need visa sponsorship"]);
  });

  test("Lever: every link in its own box, and the user's own questions are left", async ({ page }) => {
    const r = await fill(page, lever);
    expect(await answers(page)).toEqual({ "resume-upload-input": resume.name, name: "Asha Verma", email: fields.email, phone: fields.phone, org: "Razorpay", "urls[LinkedIn]": fields.linkedin, "urls[GitHub]": fields.github, "urls[Portfolio]": fields.portfolio, "cards[9f][field2]": "2" });
    expect(r.left).toEqual([
      "Are you legally authorized to work in India", "Tell us about your experience working in a remote or async environment", "Current Compensation (Yearly)", "Notice Period (In days)", "Language Skill(s) (Check all that apply)",
      "Please select the option that best describes your gender", "How did you get to know about this role", "Yes, Paperkite can contact me about future jobs",
    ]);
  });

  test("Ashby: the real resume box, not the one that only reads it, and not somebody else's name", async ({ page }) => {
    const r = await fill(page, ashby);
    await page.waitForTimeout(120);
    expect(await answers(page)).toEqual({ _systemfield_name: "Asha Verma", _systemfield_email: fields.email, _systemfield_resume: resume.name, "ab317b70-8cd9-49f7-9d90-25dc8837a521": fields.phone, "cb317b70-8cd9-49f7-9d90-25dc8837a523": fields.linkedin, cover: "Dear team,\nhello." });
    expect(r).toMatchObject({ filled: 5, resume: "attached", left: ["Will you be able to work from our Pune office at least three days a week, in…"] });
    // They answer with a button, and the box behind it stays unticked for "No"
    await page.evaluate(() => document.querySelector("[data-option=no]")!.setAttribute("aria-pressed", "true"));
    expect(await page.evaluate(`${source("fill.js")}\nfillForm(${JSON.stringify({ fields, resume })})`)).toMatchObject({ left: [] });
  });

  test("Workable", async ({ page }) => {
    const r = await fill(page, workable, { coverLetter: "" });
    expect(await answers(page)).toEqual({ firstname: "Asha", lastname: "Verma", email: fields.email, phone: fields.phone, resume: resume.name, CA_1: fields.github });
    expect(r.left).toEqual(["Address"]);
  });

  test("what the user typed or attached stays, and a blank is better than a guess", async ({ page }) => {
    const form = `<form><label>Full name<input name="a" value="Asha V."></label><label>Email<input name="b"></label><label>Confirm email<input name="c"></label><label>Years of experience<input name="d"></label><label>Years of experience with React<input name="e"></label><label>School<input name="f" maxlength="5"></label><label>GitHub<input name="g"></label><label>Resume<input name="h" type="file" accept=".docx"></label></form>`;
    const r = await fill(page, form, { fields: { ...fields, yearsExperience: "0", github: "" } });
    expect(await answers(page)).toEqual({ a: "Asha V.", b: fields.email, c: fields.email });
    expect(r).toMatchObject({ filled: 2, resume: "none" });
    // A second click changes nothing, and doesn't attach the file twice
    await fill(page, lever);
    await page.locator("[name=name]").fill("Asha R. Verma");
    const again = (await page.evaluate(`${source("fill.js")}\nfillForm(${JSON.stringify({ fields, resume })})`)) as Filled;
    expect(again).toMatchObject({ filled: 0, resume: "already" });
    expect(await answers(page)).toMatchObject({ name: "Asha R. Verma" });
  });

  test("a newsletter box, a sign-in and a contact form are not applications", async ({ page }) => {
    for (const html of [
      `<form><input type="email" name="email" placeholder="Email"><button>Subscribe</button></form><input type="search" name="q">`,
      `<form><label>Email<input name="email"></label><label>Password<input type="password"></label></form>`,
      `<form><label>Name<input name="name"></label><label>Email<input name="email"></label><label>Company<input></label><label>Phone<input name="phone"></label><label>Message<textarea></textarea></label><button>Talk to sales</button></form>`,
    ])
      expect(await fill(page, html, {}, "https://form.test/contact"), html).toEqual({ found: false });
  });

  test("a page that swaps its boxes, traps, a chosen list, and an upload that only reads the file", async ({ page }) => {
    const box = (name: string, label: string) => `<label>${label}<input name="${name}"></label>`;
    await visit(page, "https://form.test/apply", `<form><label>Upload your resume to save time<input type="file"></label><div id="d">${box("first_name", "First name")}${box("email", "Email")}</div>
      <div style="opacity:0">${box("last_name", "Last name")}</div>
      <div class="select__control"><div class="select__single-value">India</div><input class="select__input" role="combobox" aria-label="Country" aria-required="true"></div>
      <label>Resume<input name="resume" type="file"></label></form>
      <script>addEventListener("input", () => { if (window.done) return; window.done = true; setTimeout(() => { const d = document.getElementById("d"); d.innerHTML = d.innerHTML; }, 50); }, true);</script>`);
    // The first word from us makes the page draw new, empty boxes
    const r = (await page.evaluate(`${source("fill.js")}\nfillForm(${JSON.stringify({ fields })})`)) as Filled;
    expect(await answers(page)).toEqual({ first_name: "Asha", email: fields.email });
    expect(r).toMatchObject({ filled: 2, resume: "none", left: [] });
    await page.evaluate(`${source("fill.js")}\nfillForm(${JSON.stringify({ fields, resume })})`);
    expect(await answers(page)).toMatchObject({ resume: resume.name });
    expect(await answers(page)).not.toHaveProperty("unnamed");
  });

  test("only looking changes nothing", async ({ page }) => {
    expect(await fill(page, greenhouse, { dry: true })).toMatchObject({ found: true, resume: true });
    expect(await answers(page)).toEqual({});
  });
});
