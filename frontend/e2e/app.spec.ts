import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const SHOTS = process.env.E2E_SCREENSHOTS; // optional folder for screenshots
const PASSWORD = "supersecret1";
const RESUME = "Kiran Rao\nFrontend Developer\nkiran@example.com\n\nSKILLS\nTypeScript, React, Next.js, Tailwind CSS, Node.js, PostgreSQL\n\nPROJECTS\nPayLite | Next.js, Stripe\n• Checkout page builder for small shops\n";

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

/** Signs in through the form once and reuses the session after that: signing in is limited to a few tries. */
let demoCookies: Awaited<ReturnType<BrowserContext["cookies"]>> | undefined;
async function loginDemo(page: Page) {
  if (demoCookies) {
    await page.context().addCookies(demoCookies);
    await page.goto("/dashboard");
    return;
  }
  await page.goto("/auth/signin");
  await signIn(page, "demo@jobpilot.dev", "demo12345");
  await page.waitForURL("**/dashboard");
  demoCookies = await page.context().cookies();
}

async function api<T = Record<string, unknown>>(page: Page, method: "get" | "post" | "put", path: string, data?: unknown): Promise<T> {
  const res = await page.request[method](`/backend${path}`, data === undefined ? undefined : { data });
  expect(res.ok(), `${method} ${path} → ${res.status()} ${await res.text()}`).toBe(true);
  return res.json();
}

/** A new account with a resume and, unless told otherwise, a test mailbox, signed in and past the questions at the start. */
async function newUser(page: Page, { mailbox = true } = {}) {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  await api(page, "post", "/auth/signup", { name: "Kiran Rao", email, password: PASSWORD, timezone: "Asia/Kolkata" });
  await api(page, "post", "/profile/resume", { text: RESUME });
  await api(page, "post", "/profile/complete-onboarding", {});
  if (mailbox) await api(page, "post", "/mailboxes/dev", { email });
  return email;
}

/** Opens a job by its title and gives back its id. */
async function openJob(page: Page, title: string) {
  await page.goto("/jobs");
  await page.getByRole("link", { name: title }).first().click();
  await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  return page.url().split("/").pop()!;
}

/** Without an AI key every draft is backup text, so Miso asks before one leaves. */
async function sendNow(page: Page) {
  await page.getByRole("button", { name: "Send now" }).click();
  const doubts = page.getByRole("dialog", { name: "Check this before it goes out" });
  const sent = page.getByText("leaves in five minutes");
  await expect(doubts.or(sent).first()).toBeVisible();
  if (await doubts.isVisible()) await doubts.getByRole("button", { name: "Send anyway" }).click();
  await expect(sent).toBeVisible();
}

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("landing page explains the product", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Email the person hiring/ })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("link", { name: "Miso on GitHub" })).toHaveAttribute("href", "https://github.com/Furqan-7/Miso");
  await expect(page.getByText(/^Online/).first()).toBeVisible();
  await shot(page, "01-landing");
  await page.getByRole("link", { name: /^On your laptop/ }).first().click();
  await expect(page.getByRole("heading", { name: /Miso on your laptop/ })).toBeVisible();
  for (const system of ["Windows", "Mac", "Linux"]) await expect(page.getByRole("region", { name: system })).toBeVisible();
});

test("every answer fits on its card, also on a phone", async ({ browser }) => {
  for (const width of [360, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    await page.goto("/#faq");
    const cut = await page.locator("#faq button > div:last-child").evaluateAll((backs) =>
      (backs as HTMLElement[]).filter((b) => b.offsetHeight > 200).flatMap((b) => {
        const text = b.querySelector("p")!;
        return text.offsetTop + text.offsetHeight > b.clientHeight - 16 ? [text.textContent] : [];
      }),
    );
    expect(cut, `${width} pixels wide`).toEqual([]);
    await page.close();
  }
});

test("new user onboards from resume text to a scored feed", async ({ page }) => {
  await page.goto("/auth/signup");
  await page.getByLabel("Full name").fill("Kiran Rao");
  await page.getByLabel("Email").fill(`e2e-${Date.now()}@example.com`);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/onboarding");

  await page.getByText("Or paste resume text").click();
  await page.getByPlaceholder("Paste your resume…").fill(RESUME);
  await page.getByRole("button", { name: "Parse text" }).click();
  await expect(page.getByText("PayLite", { exact: true })).toBeVisible();
  await shot(page, "02-onboarding-resume");
  await page.getByRole("button", { name: "Continue" }).click(); // → links
  await page.getByRole("button", { name: "Continue" }).click(); // → experience
  await page.getByRole("button", { name: "frontend" }).click();
  await page.getByRole("button", { name: "Internship" }).click();
  await page.getByRole("button", { name: "Continue" }).click(); // → preferences
  await page.getByRole("button", { name: "remote" }).click();
  await shot(page, "03-onboarding-prefs");
  await page.getByRole("button", { name: "Continue" }).click(); // → voice
  await page.getByRole("button", { name: "Continue" }).click(); // → their email
  await expect(page.getByRole("heading", { name: "Connect your email" })).toBeVisible();
  await shot(page, "03b-onboarding-email");
  await page.getByRole("button", { name: "Later" }).click();
  await page.waitForURL("**/dashboard");
  await expect(page.getByRole("heading", { name: /Good to see you, Kiran/ })).toBeVisible();
  await expect(page.getByText("Frontend Engineering Intern").first()).toBeVisible();
  await shot(page, "04-dashboard-new-user");
});

test("a new account gets three steps, and the numbers only once an email is on its way", async ({ page }) => {
  await newUser(page, { mailbox: false });
  await page.goto("/dashboard");
  const now = page.getByRole("main").locator('[aria-current="step"]');
  await expect(now).toContainText("Connect your email");
  await expect(page.getByText("Emails sent")).toBeHidden();
  await now.getByRole("button", { name: "Use a test mailbox" }).click();
  await expect(now).toContainText("Pick a job");
  await expect(page.getByRole("link", { name: "Connect your email" })).toBeHidden();
  await now.getByRole("link", { name: "Find a job to email" }).click();
  await page.waitForURL("**/jobs");

  await openJob(page, "Full-stack Engineer");
  await expect(now).toContainText("Resume");
  // They can go ahead and write first
  await page.getByRole("button", { name: "Write the email" }).click();
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue(/Sam/);
  await page.goto("/dashboard");
  await expect(now).toContainText("Approve your first email");
  await now.getByRole("link", { name: "Read the draft" }).click();
  await sendNow(page);
  await page.goto("/dashboard");
  await expect(page.getByText("Emails sent")).toBeVisible();
  await expect(page.getByText("Three steps to your first email")).toBeHidden();
});

test("connecting Gmail from the first steps ends on Home, and in Settings it stays there", async ({ page }) => {
  await newUser(page, { mailbox: false });
  // Google itself isn't here: its page sends the browser straight back with a ticket, as the real one does
  const mailbox = { id: "m1", email: "kiran@gmail.com", provider: "gmail", status: "active" };
  await page.route("**/backend/mailboxes", (r) => r.fulfill({ json: { items: [], oauth: { google: true, microsoft: true, dev: false } } }));
  await page.route("**/backend/mailboxes/oauth/google/start", (r) => r.fulfill({ json: { url: "/settings?connect=a-ticket-from-google" } }));
  await page.route("**/backend/mailboxes/oauth/finish", (r) => r.fulfill({ json: { account: mailbox } }));

  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Connect Gmail" }).click();
  await expect(page.getByText("kiran@gmail.com is connected")).toBeVisible();
  await page.waitForURL("**/dashboard");

  await page.goto("/settings?tab=mailboxes");
  await page.getByRole("button", { name: "Connect Gmail" }).click();
  await expect(page.getByText("kiran@gmail.com is connected")).toBeVisible();
  await expect(page).toHaveURL(/\/settings\?tab=mailboxes$/);
});

test("the menu: five pages, and the rest under More", async ({ page }) => {
  await loginDemo(page);
  const menu = page.getByRole("complementary", { name: "Workspace" });
  for (const name of ["Home", "Jobs", "Emails", "Inbox", "Tracker"]) await expect(menu.getByRole("link", { name: new RegExp(`^${name}`) })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Analytics" })).toBeHidden();
  await menu.getByRole("button", { name: "More" }).click();
  await menu.getByRole("link", { name: "Analytics" }).click();
  await expect(page.getByRole("heading", { name: "Analytics", exact: true })).toBeVisible();
  // Straight to a page that's under More: it's open there
  await page.goto("/deliverability");
  await expect(menu.getByRole("link", { name: "Deliverability" })).toBeVisible();
});

test("signing in brings you back to the page you wanted, and never to another site", async ({ page, baseURL }) => {
  const email = await newUser(page);
  const out = async () => {
    await page.goto("about:blank"); // a page that's still loading would send us to sign in by itself
    await page.context().clearCookies();
  };

  await out();
  await page.goto("/tracker");
  await page.waitForURL("**/auth/signin?next=**");
  await signIn(page, email, PASSWORD);
  await page.waitForURL("**/tracker");

  for (const next of ["//evil.example", "/\\evil.example", "/.//evil.example", "https://evil.example"]) {
    await out();
    await page.goto(`/auth/signin?next=${encodeURIComponent(next)}`);
    await signIn(page, email, PASSWORD);
    await expect(page.getByRole("link", { name: "Tracker" }).first()).toBeVisible();
    expect(new URL(page.url()).origin, next).toBe(new URL(baseURL!).origin);
  }
});

test("every page tells the browser not to trust strangers", async ({ request }) => {
  for (const path of ["/", "/auth/signin", "/dashboard"]) {
    const h = (await request.get(path)).headers();
    expect(h["content-security-policy"], path).toContain("frame-ancestors 'none'");
    expect(h["x-frame-options"], path).toBe("DENY");
    expect(h["x-content-type-options"], path).toBe("nosniff");
    expect(h["referrer-policy"], path).toBeTruthy();
  }
});

test("an email from a job: drafted, checked, sent, and taken back", async ({ page }) => {
  await newUser(page);
  await page.goto("/dashboard");
  await page.getByRole("link", { name: "Jobs", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Jobs" })).toBeVisible();
  await shot(page, "06-jobs");
  await openJob(page, "Full-stack Engineer");
  await expect(page.getByText("Sam Lee").first()).toBeVisible();
  await shot(page, "07-job-detail");

  await page.getByRole("button", { name: "Write", exact: true }).first().click();
  await page.getByRole("button", { name: "Draft email" }).click();
  const body = page.getByLabel("Email", { exact: true });
  await expect(body).toHaveValue(/Sam/);
  await expect(page.getByText(/Spam risk:/)).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Checks" }).getByText("Address checked")).toBeVisible();
  await expect(page.getByText("Where each claim comes from")).toBeVisible();
  await shot(page, "08-draft");

  // Something left to fill in: it stays here, whatever button you press
  const text = await body.inputValue();
  await body.fill(`${text}\n\nPS: see [link to project]`);
  await page.getByRole("button", { name: "Send now" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "[link to project]" })).toBeVisible();
  await expect(page.getByText("leaves in five minutes")).toBeHidden();

  await body.fill(text);
  await sendNow(page);
  await page.goto("/outreach");
  await page.getByRole("tab", { name: /Scheduled/ }).click();
  await page.getByRole("button", { name: /Sam Lee/ }).first().click();
  await page.getByRole("button", { name: "Undo approval" }).click();
  await expect(page.getByText(/Taken back/)).toBeVisible();
  await page.getByRole("tab", { name: /Needs approval/ }).click();
  await expect(page.getByText("Sam Lee").first()).toBeVisible();
  const { items } = await api<{ items: { status: string }[] }>(page, "get", "/outreach/messages");
  expect(items.filter((m) => m.status === "scheduled")).toHaveLength(0);
  await shot(page, "09-outreach");
});

test("one job, start to finish: real or ghost, tailored resume, applied, then the email that says so", async ({ page }) => {
  await newUser(page);
  await openJob(page, "Frontend Engineering Intern");
  await expect(page.getByText(/Looks real|Can't tell|May be a ghost job/).first()).toBeVisible();
  await expect(page.getByText("Do they answer cold emails?")).toBeVisible();

  await page.getByRole("button", { name: "Tailor it to this job" }).click();
  const resume = page.getByRole("dialog");
  await expect(resume.getByText("Nothing is added.")).toBeVisible();
  await shot(page, "10-tailored-resume");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "See the changes" })).toBeVisible();

  await page.getByRole("button", { name: "I applied" }).click();
  await expect(page.getByText(/You applied on/)).toBeVisible();
  await page.getByRole("button", { name: "Write the email" }).click();
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue(/sent my application/);
  await shot(page, "11-apply-and-email");
});

test("a warm introduction through somebody from your LinkedIn file", async ({ page }) => {
  await newUser(page);
  await page.goto("/network");
  await page.getByLabel("Connections file").setInputFiles({
    name: "Connections.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("First Name,Last Name,URL,Email Address,Company,Position,Connected On\nMeera,Iyer,https://www.linkedin.com/in/meera-iyer,,PayNest,Product Designer,12 Mar 2025\n"),
  });
  await expect(page.getByText(/Imported 1 person/)).toBeVisible();
  const job = await openJob(page, "Frontend Engineering Intern");
  await expect(page.getByText("Meera Iyer").first()).toBeVisible();
  await page.getByRole("button", { name: "Ask for an introduction" }).first().click();
  const message = page.getByLabel("Message to Meera Iyer");
  await expect(message).toHaveValue(/PayNest/);
  await shot(page, "12-introduction");
  // Edited, then sent by hand: we keep the words that were really used
  await message.fill("Hi Meera, could you introduce me to the team that hires interns at PayNest?");
  await page.getByRole("button", { name: "I sent it" }).click();
  await expect(page.getByText("What did they say?")).toBeVisible();
  const { intros } = await api<{ intros: { status: string; text: string }[] }>(page, "get", `/jobs/${job}`);
  expect(intros).toMatchObject([{ status: "asked", text: "Hi Meera, could you introduce me to the team that hires interns at PayNest?" }]);
});

test("a page made for one company: private, then live, then gone", async ({ page, browser }) => {
  await newUser(page);
  await page.goto("/jobs");
  await page.getByRole("link", { name: "PayNest" }).first().click();
  await expect(page.getByRole("heading", { name: "PayNest", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Write a first draft" }).click();
  await page.getByLabel("Your idea").fill("Checkout drops people on slow phones. I'd load the card form first and everything else after it.");
  await expect(page.getByText("Only you can see it")).toBeVisible();
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("button", { name: "Take it down" })).toBeVisible();
  await shot(page, "13-company-page");
  const url = await page.locator('a[href*="/for/"]').first().getAttribute("href");

  const stranger = await browser.newPage();
  const path = new URL(url!, page.url()).pathname;
  await stranger.goto(new URL(path, page.url()).href);
  await expect(stranger.getByText("Checkout drops people on slow phones")).toBeVisible();
  await shot(stranger, "14-company-page-public");
  await page.getByRole("button", { name: "Take it down" }).click();
  await expect(page.getByText("Only you can see it")).toBeVisible();
  expect((await stranger.goto(new URL(path, page.url()).href))!.status()).toBe(404);
  await stranger.close();
});

test("company research card, tracker, inbox, analytics, deliverability, settings", async ({ page }) => {
  await loginDemo(page);
  await shot(page, "05-dashboard");
  await page.goto("/jobs");
  await page.getByRole("link", { name: "PayNest" }).first().click();
  await expect(page.getByRole("heading", { name: "PayNest", exact: true })).toBeVisible();
  await expect(page.getByText("Riya Kapoor").first()).toBeVisible();
  await shot(page, "15-company");

  // LinkedIn note: ≤300 chars, copied by the user
  await page.getByRole("button", { name: "Write", exact: true }).first().click();
  await page.getByRole("button", { name: "LinkedIn note" }).click();
  await expect(page.getByText(/\/ 300/)).toBeVisible();

  await page.goto("/tracker");
  await expect(page.getByRole("region", { name: "Emailed" })).toBeVisible();
  await shot(page, "16-tracker");

  for (const [path, heading, name] of [
    ["/inbox", "Inbox", "17-inbox"],
    ["/outreach", "Emails", "18-outreach"],
    ["/campaigns", "Campaigns", "19-campaigns"],
    ["/campaigns/new", "New campaign", "20-campaign-new"],
    ["/network", "People you know", "21-network"],
    ["/analytics", "Analytics", "22-analytics"],
    ["/deliverability", "Deliverability", "23-deliverability"],
    ["/settings", "Settings", "24-settings"],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    await shot(page, name);
  }
});

test("inbox: answering somebody leaves five minutes to change your mind", async ({ page }) => {
  await loginDemo(page);
  await page.goto("/inbox");
  await page.getByRole("button", { name: /Maya Chen/ }).first().click();
  // A run that was cut short may have left its answer waiting
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await expect(undo.or(page.getByLabel("Your reply"))).toBeVisible();
  if (await undo.isVisible()) await undo.click();
  const answer = page.getByLabel("Your reply");
  await expect(answer).toHaveValue(/Hi Maya/);
  // Looking something up in another conversation doesn't cost what was typed
  await answer.fill("Hi Maya, Tuesday at 4 works for me.");
  await page.getByRole("button", { name: /Jon Park/ }).first().click();
  await expect(answer).not.toHaveValue(/Maya/);
  await page.getByRole("button", { name: /Maya Chen/ }).first().click();
  await expect(answer).toHaveValue("Hi Maya, Tuesday at 4 works for me.");
  await page.getByRole("button", { name: "Start again from our suggestion" }).click();
  await expect(answer).toHaveValue(/Hi Maya/);
  await expect(answer).not.toHaveValue(/Tuesday at 4/);
  await page.getByRole("button", { name: "Send reply" }).click();
  await expect(page.getByText("Your answer leaves in five minutes")).toBeVisible();
  await expect(page.getByLabel("Your reply")).toBeHidden();
  await page.getByRole("region", { name: /Notifications/ }).getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText(/Taken back/).first()).toBeVisible();
  await expect(page.getByLabel("Your reply")).toHaveValue(/Hi Maya/);
});

test("the switch that stops everything", async ({ page }) => {
  await newUser(page);
  // It shows up with the first email that could be stopped
  await openJob(page, "Full-stack Engineer");
  await page.getByRole("button", { name: "Write the email" }).click();
  await sendNow(page);
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Live", exact: true }).click();
  await expect.poll(async () => (await api<{ user: { sendingPaused: boolean } }>(page, "get", "/auth/me")).user.sendingPaused).toBe(true);
  await page.goto("/outreach");
  await expect(page.getByText("You paused all sending")).toBeVisible();
});

test("public profile page renders without signing in", async ({ page }) => {
  await page.goto("/p/asha-verma");
  await expect(page.getByRole("heading", { name: "Asha Verma" })).toBeVisible();
  await expect(page.getByText("ShopSmart")).toBeVisible();
  await shot(page, "25-public-profile");
});

test("phone layout: no horizontal scroll, menu opens", async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
  for (const path of ["/", "/download", "/privacy", "/terms", "/auth/signup", "/p/asha-verma"]) {
    await page.goto(path);
    expect(await sideways(page), path).toBeLessThanOrEqual(0);
  }
  await loginDemo(page);
  for (const path of ["/jobs", "/outreach", "/inbox", "/tracker", "/campaigns", "/network", "/analytics", "/deliverability", "/settings", "/dashboard"]) {
    await page.goto(path);
    await expect(page.locator("main h1, main h2").first(), path).toBeVisible();
    expect(await sideways(page), path).toBeLessThanOrEqual(0);
  }
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(page.getByRole("link", { name: "Tracker" })).toBeVisible();
  await shot(page, "26-mobile-menu");
  await page.close();
});

test("an email you're editing is still there after you closed it", async ({ page }) => {
  await newUser(page);
  await openJob(page, "Full-stack Engineer");
  await page.getByRole("button", { name: "Write", exact: true }).first().click();
  await page.getByRole("button", { name: "Draft email" }).click();
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue(/Sam/);
  await page.getByRole("link", { name: /^Emails/ }).first().click();
  await expect(page.getByRole("heading", { name: "Emails", exact: true })).toBeVisible();
  const row = page.getByRole("button", { name: /Sam Lee/ }).first();
  await row.click();
  const subject = page.getByLabel("Subject", { exact: true });
  await expect(subject).not.toHaveValue("");
  await subject.fill("Checkout ideas for Lumen");
  await row.click();
  await expect(subject).toBeHidden();
  await expect(row).toContainText("Changes not saved");
  await row.click();
  await expect(subject).toHaveValue("Checkout ideas for Lumen");
  // Saved and closed, the row says the new subject too
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  // "Approve all" means the text as it was typed, also in a row that's closed by now
  const { items } = await api<{ items: { id: string; title: string }[] }>(page, "get", "/jobs");
  const other = items.find((j) => j.title === "AI Engineer (LLM applications)")!;
  const { contacts } = await api<{ contacts: { id: string }[] }>(page, "get", `/jobs/${other.id}`);
  await api(page, "post", "/outreach/drafts", { contactId: contacts[0].id, jobId: other.id });
  await row.click();
  await expect(row).toContainText("Checkout ideas for Lumen");
  await expect(row).not.toContainText("Changes not saved");
  await row.click();
  await subject.fill("Second thoughts for Lumen");
  await row.click();
  await page.getByRole("button", { name: /^Approve all/ }).click();
  await expect.poll(async () => (await api<{ items: { subject: string }[] }>(page, "get", "/outreach/messages")).items.map((m) => m.subject)).toContain("Second thoughts for Lumen");
});

test("a refusal without words still says that something went wrong", async ({ page }) => {
  await loginDemo(page);
  await page.goto("/jobs");
  await page.getByRole("button", { name: "Add a job" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Job title").fill("Engineer");
  await dialog.getByLabel("Company").fill("Lumen");
  await dialog.getByLabel("Link").fill("not a link");
  await dialog.getByRole("button", { name: "Add job" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Enter a web address");
  await page.route("**/backend/jobs/import", (route) => route.fulfill({ status: 403, contentType: "text/html", body: "" }));
  await dialog.getByRole("button", { name: "Add job" }).click();
  await expect(dialog.getByRole("alert")).toContainText("That didn't work (error 403)");
});

test("tracker: a card can be dragged, and Interview builds the prep pack", async ({ page }) => {
  await loginDemo(page);
  const company = `E2E Corp ${Date.now()}`;
  await page.goto("/tracker");
  await page.getByRole("button", { name: "Add to Found" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Company", { exact: true }).fill(company);
  await form.getByLabel("Role").fill("Frontend Intern");
  await form.getByLabel("Job link").fill("jobs.example.com/frontend-intern");
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("Added to your tracker")).toBeVisible();
  const card = page.getByRole("article").filter({ hasText: company });
  // Dropped near the top of the column: if the page had to scroll first, another card would be under the mouse
  await card.dragTo(page.getByRole("region", { name: "Emailed" }), { targetPosition: { x: 60, y: 60 } });
  await expect(page.getByRole("region", { name: "Emailed" }).getByRole("article").filter({ hasText: company })).toBeVisible();
  // Card menu → Move to → Interview (shadcn DropdownMenu submenu)
  await page.getByRole("button", { name: `Actions for ${company}` }).click();
  await page.getByRole("menuitem", { name: "Move to" }).click();
  await page.getByRole("menuitemradio", { name: "Interview" }).click();
  await expect(page.getByText("Interview prep pack is ready")).toBeVisible();
  await page.getByRole("region", { name: "Interview" }).getByRole("link", { name: new RegExp(company) }).click();
  await expect(page.getByRole("link", { name: "Job posting" })).toHaveAttribute("href", "https://jobs.example.com/frontend-intern");
  await page.getByRole("tab", { name: "Interview prep" }).click();
  await expect(page.getByText("Likely questions")).toBeVisible();
  await expect(page.getByText("Negotiation")).toBeVisible();
  await shot(page, "27-prep-pack");
});

test("trial: campaign builder explains bulk campaigns need Pro", async ({ page }) => {
  await loginDemo(page);
  await page.goto("/campaigns/new");
  await expect(page.getByText(/Bulk campaigns come with Pro/)).toBeVisible();
  await expect(page.getByRole("radio", { name: "Autopilot" })).toBeDisabled();
});

test("deliverability: run SPF/DKIM/DMARC checks", async ({ page }) => {
  await loginDemo(page);
  await page.goto("/deliverability");
  await page.getByRole("button", { name: "Run checks" }).click();
  await expect(page.getByText("DNS records checked")).toBeVisible();
  await expect(page.getByText("Inbox health")).toBeVisible();
  await shot(page, "28-deliverability-checked");
});

test("uploading a PDF resume keeps you signed in and what you were typing (pdf.js base64 regression)", async ({ page }) => {
  const { makePdf } = await import("../../backend/test/pdf");
  await newUser(page);
  await page.goto("/settings");
  await page.getByLabel("Headline").fill("Payments engineer who likes small teams");
  // Neither another tab, nor loading the page again, nor an upload costs what was typed
  await page.getByRole("tab", { name: "Job search" }).click();
  await expect(page.getByLabel("Times that suit you")).toBeVisible();
  await page.getByRole("tab", { name: "Profile" }).click();
  await expect(page.getByLabel("Headline")).toHaveValue("Payments engineer who likes small teams");
  await page.reload();
  await expect(page.getByLabel("Headline")).toHaveValue("Payments engineer who likes small teams");
  await expect(page.getByText("Changes not saved")).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({ name: "resume.pdf", mimeType: "application/pdf", buffer: makePdf(["Kiran Rao", "SKILLS", "TypeScript, Next.js, PostgreSQL, Redis"]) });
  await expect(page.getByText(/We read \d+ skills?/)).toBeVisible();
  await expect(page.getByLabel("Headline")).toHaveValue("Payments engineer who likes small teams");
  await expect(page.getByText("Changes not saved")).toBeHidden();
  expect((await api<{ profile: { headline: string; skills: string[] } }>(page, "get", "/profile")).profile).toMatchObject({ headline: "Payments engineer who likes small teams", skills: expect.arrayContaining(["Redis"]) });
  await page.goto("/jobs");
  await expect(page.getByRole("heading", { name: "Jobs" })).toBeVisible();
  const me = await page.request.get("/backend/auth/me");
  expect(me.status()).toBe(200);
});

test("closing an account ends it for good", async ({ page }) => {
  const email = await newUser(page);
  await page.goto("/settings?tab=account");
  await page.getByRole("button", { name: "Delete my account" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/^Type/).fill(email);
  await dialog.getByLabel("Your password").fill(PASSWORD);
  await dialog.getByRole("button", { name: "Delete everything" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  expect((await page.request.get("/backend/auth/me")).status()).toBe(401);
  expect((await page.request.post("/backend/auth/login", { data: { email, password: PASSWORD } })).status()).toBe(401);
});
