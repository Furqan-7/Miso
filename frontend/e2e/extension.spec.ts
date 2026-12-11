import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Runs the extension's real in-page extractor (extension/extract.js) against sample pages.
// No servers needed: each page is served from a route handler.
const fnSource = readFileSync(new URL("../../extension/extract.js", import.meta.url), "utf8").replace("export function", "function");

async function extract(page: Page, url: string, html: string) {
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto(url);
  return page.evaluate(`${fnSource}\nextractPage()`) as Promise<Record<string, unknown> & { job?: Record<string, string>; person?: Record<string, string> }>;
}

test("extension: reads a Greenhouse-style job posting", async ({ page }) => {
  const r = await extract(page, "https://boards.greenhouse.io/acme/jobs/1", `<html><head><title>Frontend Engineer at Acme</title><meta property="og:site_name" content="Acme"></head><body><main><h1>Frontend Engineer</h1><p>React and TypeScript</p></main></body></html>`);
  expect(r.kind).toBe("job");
  expect(r.job).toMatchObject({ title: "Frontend Engineer", company: "Acme" });
});

test("extension: reads a LinkedIn profile", async ({ page }) => {
  const r = await extract(page, "https://www.linkedin.com/in/riya-kapoor/", `<html><body><h1>Riya Kapoor</h1><div class="text-body-medium">Co-founder & CEO at PayNest</div></body></html>`);
  expect(r.kind).toBe("profile");
  expect(r.person).toMatchObject({ name: "Riya Kapoor", title: "Co-founder & CEO", company: "PayNest" });
});

test("extension: falls back to a company site", async ({ page }) => {
  const r = await extract(page, "https://paynest.io/", `<html><head><title>PayNest: checkout</title></head><body><p>Hello</p></body></html>`);
  expect(r).toMatchObject({ kind: "company", companyWebsite: "https://paynest.io" });
});

// ---------------------------------------------------------------- application form autofill (extension/autofill.js)
const autofillSource = readFileSync(new URL("../../extension/autofill.js", import.meta.url), "utf8").replace("export function", "function");
const AUTOFILL_DATA = {
  fields: { firstName: "Asha", lastName: "Verma", fullName: "Asha Verma", email: "asha@example.com", phone: "+91 98765 43210", linkedin: "https://linkedin.com/in/asha", github: "https://github.com/asha", portfolio: "https://asha.dev", location: "Bangalore", currentCompany: "Acme", currentTitle: "Intern", school: "NIT Trichy", degree: "B.Tech", discipline: "Computer Science", graduationYear: "2026", yearsExperience: "1" },
  resume: { fileName: "asha-resume.pdf", base64: Buffer.from("%PDF-1.4 test").toString("base64") },
  answers: [{ label: "Why do you want to work at Acme?", answer: "Because I built ShopSmart and love payments." }],
};

async function autofill(page: Page, url: string, html: string, data: unknown = AUTOFILL_DATA) {
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto(url);
  return page.evaluate(`${autofillSource}\nautofillPage(${JSON.stringify(data)})`) as Promise<{ platform: string; filled: { field: string; label: string }[]; needsYou: { label: string; reason: string }[]; questions: { label: string }[]; resumeAttached: boolean; submitted: boolean }>;
}

test("extension autofill: fills a Greenhouse application without submitting", async ({ page }) => {
  let submitted = false;
  await page.exposeFunction("markSubmitted", () => (submitted = true)).catch(() => undefined);
  const html = `<html><body><form id="application_form" onsubmit="window.markSubmitted && window.markSubmitted(); return false;">
    <div class="field"><label for="first_name">First Name *</label><input id="first_name" name="job_application[first_name]" type="text"></div>
    <div class="field"><label for="last_name">Last Name *</label><input id="last_name" name="job_application[last_name]" type="text"></div>
    <div class="field"><label for="email">Email *</label><input id="email" name="job_application[email]" type="text"></div>
    <div class="field"><label for="phone">Phone</label><input id="phone" name="job_application[phone]" type="tel"></div>
    <div class="field"><label for="resume">Resume/CV</label><input id="resume" type="file" accept=".pdf"></div>
    <div class="field"><label for="q1">LinkedIn Profile</label><input id="q1" type="text"></div>
    <div class="field"><label for="q2">Website</label><input id="q2" type="text" value="https://mine.example"></div>
    <div class="field"><label for="q3">Why do you want to work at Acme?</label><textarea id="q3"></textarea></div>
    <div class="field"><label for="q4">Describe a hard bug you fixed</label><textarea id="q4"></textarea></div>
    <div class="field"><label for="q5">Will you now or in the future require visa sponsorship?</label><select id="q5"><option value="">--</option><option>Yes</option><option>No</option></select></div>
    <div class="field"><label for="q6">Expected salary</label><input id="q6" type="text"></div>
    <div class="field"><label for="school">School</label><select id="school"><option value="">Select</option><option value="11">IIT Bombay</option><option value="12">NIT Trichy</option></select></div>
    <input type="submit" value="Submit Application">
  </form></body></html>`;
  const r = await autofill(page, "https://boards.greenhouse.io/acme/jobs/123", html);
  expect(r.platform).toBe("greenhouse");
  expect(await page.inputValue("#first_name")).toBe("Asha");
  expect(await page.inputValue("#last_name")).toBe("Verma");
  expect(await page.inputValue("#email")).toBe("asha@example.com");
  expect(await page.inputValue("#phone")).toBe("+91 98765 43210");
  expect(await page.inputValue("#q1")).toBe("https://linkedin.com/in/asha");
  expect(await page.inputValue("#q2")).toBe("https://mine.example"); // never overwrites
  expect(await page.inputValue("#q3")).toBe("Because I built ShopSmart and love payments.");
  expect(await page.inputValue("#q4")).toBe("");
  expect(await page.inputValue("#q5")).toBe(""); // visa: left for the user
  expect(await page.inputValue("#q6")).toBe(""); // salary: left for the user
  expect(await page.inputValue("#school")).toBe("12");
  expect(r.resumeAttached).toBe(true);
  expect(await page.evaluate(() => (document.querySelector("#resume") as HTMLInputElement).files?.[0]?.name)).toBe("asha-resume.pdf");
  expect(r.questions.map((q) => q.label)).toEqual(["Describe a hard bug you fixed"]);
  expect(r.needsYou.map((n) => n.label)).toEqual(expect.arrayContaining(["Will you now or in the future require visa sponsorship?", "Expected salary"]));
  expect(r.submitted).toBe(false);
  expect(submitted).toBe(false);
});

test("extension autofill: fills a Lever application and notices React-style listeners", async ({ page }) => {
  const html = `<html><body><form>
    <ul>
      <li class="application-question"><div class="application-label">Full name</div><div class="application-field"><input name="name" type="text"></div></li>
      <li class="application-question"><div class="application-label">Email</div><div class="application-field"><input name="email" type="email"></div></li>
      <li class="application-question"><div class="application-label">Current company</div><div class="application-field"><input name="org" type="text"></div></li>
      <li class="application-question"><div class="application-label">GitHub URL</div><div class="application-field"><input name="urls[GitHub]" type="text"></div></li>
      <li class="application-question"><div class="application-label">Gender</div><div class="application-field"><input name="eeo[gender]" type="text"></div></li>
    </ul>
  </form>
  <script>
    window.events = [];
    document.querySelector('input[name="name"]').addEventListener('input', (e) => window.events.push(e.target.value));
  </script></body></html>`;
  const r = await autofill(page, "https://jobs.lever.co/acme/abc/apply", html, { ...AUTOFILL_DATA, resume: null });
  expect(r.platform).toBe("lever");
  expect(await page.inputValue('input[name="name"]')).toBe("Asha Verma");
  expect(await page.inputValue('input[name="email"]')).toBe("asha@example.com");
  expect(await page.inputValue('input[name="org"]')).toBe("Acme");
  expect(await page.inputValue('input[name="urls[GitHub]"]')).toBe("https://github.com/asha");
  expect(await page.inputValue('input[name="eeo[gender]"]')).toBe("");
  expect(await page.evaluate(() => (window as unknown as { events: string[] }).events)).toEqual(["Asha Verma"]);
});
