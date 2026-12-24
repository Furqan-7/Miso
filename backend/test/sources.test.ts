import { describe, expect, it, onTestFinished } from "vitest";
import { config } from "../src/config";
import { parseHnComment } from "../src/ingest/hackerNews";
import { parsePayPeriod, parseSalary } from "../src/ingest/pay";
import { configuredBoards, detectAts, fetchAts, parseAshby, parseFundingRss, parseFundingTitle, parseGreenhouse, parseLever, parseRemoteOk, parseRemotive, parseWorkable, parseXPosts, parseYc } from "../src/ingest/sources";
import { stripHtml } from "../src/lib/http";

describe("pay as postings write it", () => {
  const pay = (text: string) => {
    const p = parseSalary(text);
    return [p.min, p.max, p.currency, p.period];
  };
  it.each<[string, number | null, number | null, string | null, string | null]>([
    ["$120k – $150k", 120_000, 150_000, "USD", null],
    ["$100-120k", 100_000, 120_000, "USD", null],
    ["$195–250K + stock options", 195_000, 250_000, "USD", null],
    ["$35,3k- $52k", 35_300, 52_000, "USD", null],
    ["$90,000 - $150,000 USD", 90_000, 150_000, "USD", null],
    ["$14 - $20/hour", 14, 20, "USD", "hour"],
    ["$50-$75 /hour", 50, 75, "USD", "hour"],
    ["$3.5k–$5k/month", 3_500, 5_000, "USD", "month"],
    ["1,250.50 USD per month", 1_250.5, 1_250.5, "USD", "month"],
    ["₹6,00,000 - ₹9,00,000", 600_000, 900_000, "INR", null],
    ["₹6 LPA - ₹9 LPA", 600_000, 900_000, "INR", "year"],
    ["₹12–22 LPA", 1_200_000, 2_200_000, "INR", "year"],
    ["12-18 LPA", 1_200_000, 1_800_000, "INR", "year"],
    ["₹1.2 Cr", 12_000_000, 12_000_000, "INR", null],
    ["Rs. 40,000/month", 40_000, 40_000, "INR", "month"],
    ["CA$161K – CA$272K", 161_000, 272_000, "CAD", null],
    ["$100K–$120K CAD base + 10–20% performance pay", 100_000, 120_000, "CAD", null],
    ["S$8,000 - S$12,000 per month", 8_000, 12_000, "SGD", "month"],
    ["£2,500-£3,000/month", 2_500, 3_000, "GBP", "month"],
    ["€90.000 - €110.000", 90_000, 110_000, "EUR", null],
    ["90k € to 105k €", 90_000, 105_000, "EUR", null],
    ["¥10M to ¥14M per year", 10_000_000, 14_000_000, "JPY", "year"],
    ["CHF 120'000", 120_000, 120_000, "CHF", null],
  ])("%s", (text, ...expected) => expect(pay(text)).toEqual(expected));

  it("keeps an open end open", () => {
    expect(pay("up to $300k + equity")).toEqual([null, 300_000, "USD", null]);
    expect(pay("from €60k")).toEqual([60_000, null, "EUR", null]);
    expect(pay("$150k+ and equity")).toEqual([150_000, null, "USD", null]);
  });
  it("takes the sure pay before what's possible with commission", () => {
    expect(pay("$180k-$250k base + bonus, OTE up to $300k").slice(0, 2)).toEqual([180_000, 250_000]);
    expect(pay("OTE $25k - $35k").slice(0, 2)).toEqual([25_000, 35_000]);
  });
  it("joins ranges of the same kind and leaves out the others", () => {
    expect(pay("Senior $175k-$190k, Junior $130k-$145k")).toEqual([130_000, 190_000, "USD", null]);
    expect(pay("$185K–$215K (SF/NY), CA$170K–$240K (Toronto)")).toEqual([185_000, 215_000, "USD", null]);
    expect(pay("$76k-98k / $22-27/h")).toEqual([76_000, 98_000, "USD", null]);
  });
  it.each(["competitive", "", "401k", "$5M raised", "Series B ($40M)", "10k-50k users", "€10k signing bonus", "$1,000 referral bonus", "24/7", "2020 - 2025", "0.5% - 2% equity", "3-5 years"])("%s isn't pay", (text) => {
    expect(pay(text)).toEqual([null, null, null, null]);
  });
  it("drops a period that can't be right", () => {
    expect(pay("$60K – $70K. This role will be paid hourly")).toEqual([60_000, 70_000, "USD", null]);
  });
  it.each([["1 YEAR", "year"], ["1 HOUR", "hour"], ["per-year-salary", "year"], ["per-hour-wage", "hour"], ["p.a.", "year"], ["₹50,000 pm", null], ["pm", "month"], ["a week", "week"], ["one-time", null]])("period: %s", (text, period) => {
    expect(parsePayPeriod(text)).toBe(period);
  });
});

describe("company boards", () => {
  const gh = (o: object) => parseGreenhouse("acme-labs", { jobs: [{ id: 1, title: "Frontend Engineer", absolute_url: "https://boards.greenhouse.io/acme/jobs/1", content: "&lt;p&gt;We use React and TypeScript&lt;/p&gt;", ...o }] })[0];
  it("greenhouse", () => {
    expect(gh({ company_name: "Acme", location: { name: "Remote - US" } })).toMatchObject({ source: "greenhouse", title: "Frontend Engineer", company: "Acme", remote: true, workMode: "remote", description: "We use React and TypeScript" });
    expect(gh({}).company).toBe("Acme Labs");
  });
  it("greenhouse: the office fills in for a place that isn't one", () => {
    const at = (name: string, ...offices: string[]) => gh({ location: { name }, offices: offices.map((o) => ({ name: o })) }).location;
    expect(at("N/A", "Canada Locations")).toBe("Canada");
    expect(at("LOCATION", "India")).toBe("India");
    expect(at("Remote", "India")).toBe("Remote (office: India)");
    expect(at("Remote, Global", "India")).toBe("Remote, Global");
    expect(at("Berlin, Germany", "Europe")).toBe("Berlin, Germany");
    expect(at("Remote", "Platform team")).toBe("Remote"); // some companies file jobs under teams
  });

  const lever = (o: object) => parseLever("acme-labs", [{ id: "x", text: "Software Engineer Intern", hostedUrl: "https://jobs.lever.co/acme/x", ...o }])[0];
  it("lever", () => {
    const j = lever({ categories: { location: "San Francisco", commitment: "Intern" }, descriptionPlain: "Build APIs", lists: [{ text: "Requirements", content: "<li>Python</li>" }], createdAt: 1730000000000 });
    expect(j).toMatchObject({ company: "Acme Labs", employmentType: "internship", location: "San Francisco" });
    expect(j.description).toContain("Python");
  });
  it("lever: every place, the country, and the work mode it gives", () => {
    expect(lever({ categories: { location: "Noida, Uttar Pradesh", allLocations: ["Noida, Uttar Pradesh", "Mumbai, Maharashtra"] }, workplaceType: "hybrid" })).toMatchObject({ location: "Noida, Uttar Pradesh; Mumbai, Maharashtra", workMode: "hybrid", remote: false });
    expect(lever({ categories: { location: "multiple" }, country: "IN", workplaceType: "onsite" })).toMatchObject({ location: "India", workMode: "onsite" });
    expect(lever({ categories: { location: "Kolhapur" }, country: "IN", workplaceType: "unspecified" })).toMatchObject({ location: "Kolhapur, India", workMode: null });
    expect(lever({ salaryRange: { min: 40, max: 55, currency: "USD", interval: "per-hour-wage" } })).toMatchObject({ salaryMin: 40, salaryPeriod: "hour" });
  });

  const ashby = (o: object) => parseAshby("acme", { jobs: [{ id: "1", title: "Product Engineer", jobUrl: "https://jobs.ashbyhq.com/acme/1", employmentType: "FullTime", ...o }] })[0];
  it("ashby: a hybrid job isn't remote, although its isRemote says so", () => {
    expect(ashby({ location: "New York", workplaceType: "Hybrid", isRemote: true })).toMatchObject({ remote: false, workMode: "hybrid" });
    expect(ashby({ location: "New York", workplaceType: "OnSite", isRemote: false })).toMatchObject({ remote: false, workMode: "onsite" });
    expect(ashby({ location: "North America", workplaceType: "Remote" })).toMatchObject({ remote: true, workMode: "remote" });
    expect(ashby({ isRemote: true })).toMatchObject({ remote: true });
  });
  it("ashby: every place counts, and one remote place makes it remote", () => {
    expect(ashby({ location: "New York", secondaryLocations: [{ location: "Remote (US)" }], workplaceType: "Hybrid", isRemote: true })).toMatchObject({ location: "New York; Remote (US)", remote: true });
    expect(ashby({ location: "New York", secondaryLocations: [{ location: "Toronto" }, { location: "New York" }] }).location).toBe("New York; Toronto");
  });
  it("ashby: pay from its own figures, else from the text", () => {
    expect(ashby({ compensation: { compensationTierSummary: "$150K – $200K" } })).toMatchObject({ salaryMin: 150_000, salaryMax: 200_000, currency: "USD", employmentType: "full_time" });
    const equity = { compensationType: "EquityCashValue", interval: "1 YEAR", minValue: null, maxValue: null };
    expect(ashby({ compensation: { compensationTierSummary: "CA$90K – CA$100K • Offers Equity", summaryComponents: [equity, { compensationType: "Salary", interval: "1 YEAR", currencyCode: "CAD", minValue: 90_000, maxValue: 100_000 }] } })).toMatchObject({ salaryMin: 90_000, currency: "CAD", salaryPeriod: "year" });
    expect(ashby({ compensation: { compensationTierSummary: "Offers Equity", summaryComponents: [equity] } })).toMatchObject({ salaryMin: null, salaryMax: null });
  });
  it("ashby: leaves out postings the company doesn't list", () => {
    expect(parseAshby("acme", { jobs: [{ id: "1", title: "A", jobUrl: "https://jobs.ashbyhq.com/acme/1", isListed: false }, { id: "2", title: "B", jobUrl: "https://jobs.ashbyhq.com/acme/2", isListed: true }] }).map((j) => j.title)).toEqual(["B"]);
  });

  it("workable", () => {
    const job = { title: "Backend Dev", shortcode: "AB12", city: "Berlin", country: "Germany", telecommuting: false, description: "<p>Go and Postgres</p>" };
    expect(parseWorkable("acme", { name: "Acme Ltd", jobs: [job] })[0]).toMatchObject({ company: "Acme Ltd", location: "Berlin, Germany", remote: false, url: "https://apply.workable.com/acme/j/AB12/" });
    expect(parseWorkable("acme", { jobs: [{ ...job, telecommuting: true, locations: [{ city: "Berlin", country: "Germany" }, { city: "", country: "Spain" }] }] })[0]).toMatchObject({ company: "Acme", location: "Berlin, Germany; Spain", remote: true });
  });

  it("finds the board behind a careers page", () => {
    expect(detectAts("https://boards.greenhouse.io/stripe/jobs/123")).toEqual({ type: "greenhouse", token: "stripe" });
    expect(detectAts("https://jobs.lever.co/netflix")).toEqual({ type: "lever", token: "netflix" });
    expect(detectAts("https://jobs.ashbyhq.com/Linear")).toEqual({ type: "ashby", token: "linear" });
    expect(detectAts("https://example.com/careers")).toBeNull();
    // Forms and boards shown inside a company's own site
    for (const url of ["https://boards.greenhouse.io/embed/job_app?for=acme&token=123", "https://job-boards.greenhouse.io/embed/job_app?token=123&for=acme", "https://boards.greenhouse.io/embed/job_board/js?for=acme", 'href="https://boards.greenhouse.io/embed/job_board?b=x&amp;for=acme"']) expect(detectAts(url), url).toEqual({ type: "greenhouse", token: "acme" });
    expect(detectAts("https://boards.greenhouse.io/embed/job_app?token=123")).toBeNull();
    expect(detectAts("https://job-boards.greenhouse.io/embedded/jobs/1")).toEqual({ type: "greenhouse", token: "embedded" });
    // Lever tells "AcmeFund" from "acmefund", and European companies are on servers of their own
    expect(detectAts("https://jobs.lever.co/AcmeFund/0a1b")).toEqual({ type: "lever", token: "AcmeFund" });
    expect(detectAts("https://jobs.eu.lever.co/acme/0a1b")).toEqual({ type: "lever", token: "acme@eu" });
    expect(detectAts("https://job-boards.eu.greenhouse.io/Acme/jobs/1")).toEqual({ type: "greenhouse", token: "acme@eu" });
    expect(parseLever("acme@eu", [{ id: "1", text: "Dev", hostedUrl: "https://jobs.eu.lever.co/acme/1" }])[0]).toMatchObject({ company: "Acme", externalId: "lever:acme@eu:1" });
    // Workable's short links don't say whose posting it is
    expect(detectAts("https://apply.workable.com/Acme/j/81B46579FE/")).toEqual({ type: "workable", token: "acme" });
    expect(detectAts("https://apply.workable.com/j/81B46579FE")).toBeNull();
    // As people write them
    expect(detectAts("Apply at https://jobs.lever.co/acme.io.")).toEqual({ type: "lever", token: "acme.io" });
    expect(detectAts("https://jobs.ashbyhq.com/Caf%C3%A9%20Co/1")).toEqual({ type: "ashby", token: "café co" });
    expect(detectAts("https://jobs.ashbyhq.com/100%")).toEqual({ type: "ashby", token: "100%" });
  });
  it("reads each default board once", () => {
    const boards = configuredBoards().map((b) => `${b.type}:${b.token}`);
    expect(new Set(boards).size).toBe(boards.length);
  });
  it("reads the companies in the settings the way their pages are read", async () => {
    config.DISCOVERY_COMPANIES = "Greenhouse:Stripe, lever:AcmeFund,lever: acme@eu , hirewell:acme";
    onTestFinished(() => void (config.DISCOVERY_COMPANIES = undefined));
    const boards = configuredBoards();
    expect(boards).toEqual([{ type: "greenhouse", token: "stripe" }, { type: "lever", token: "AcmeFund" }, { type: "lever", token: "acme@eu" }, { type: "hirewell", token: "acme" }]);
    // A typo isn't a company without openings
    await expect(fetchAts(boards[3].type, boards[3].token)).rejects.toThrow('"hirewell" is no hiring system we can read');
  });
});

describe("remote job sites", () => {
  it("remotive", () => {
    const job = { id: 5, url: "https://remotive.com/5", title: "T", company_name: "C", job_type: "internship" };
    expect(parseRemotive({ jobs: [{ ...job, salary: "$40k - $50k", candidate_required_location: "Europe" }] })[0]).toMatchObject({ employmentType: "internship", salaryMin: 40_000, location: "Remote (Europe)", remote: true });
    expect(parseRemotive({ jobs: [{ ...job, salary: "$14 - $20/hour" }] })[0]).toMatchObject({ salaryMin: 14, salaryMax: 20, salaryPeriod: "hour", location: "Remote" });
  });

  const ok = (o: object) => parseRemoteOk([{ legal: "notice" }, { id: "9", position: "Dev", company: "Co", tags: ["react"], ...o }])[0];
  it("remote ok", () => {
    expect(parseRemoteOk([{ legal: "notice" }, { id: "9", position: "Dev", company: "Co" }])).toHaveLength(1);
    expect(ok({ location: "All Locations" }).location).toBe("Worldwide");
    expect(ok({ location: "" }).location).toBe("Remote");
    expect(ok({ salary_max: 90_000 })).toMatchObject({ salaryMin: null, salaryMax: 90_000, currency: "USD", salaryPeriod: "year" });
  });
  it("remote ok: repairs letters that were read the wrong way", () => {
    const garbled = (s: string) => Buffer.from(s, "utf8").toString("latin1");
    const j = ok({ position: garbled("Senior Dev – Payments"), company: garbled("Café Zoë"), description: `<p>${garbled("What you’ll do — build the team’s API")}</p><p>${garbled("It’s 2–3 years")}</p>` });
    expect(j).toMatchObject({ title: "Senior Dev – Payments", company: "Café Zoë", description: "What you’ll do — build the team’s API\nIt’s 2–3 years" });
    expect(ok({ company: "Café Zoë", description: "naïve façade" })).toMatchObject({ company: "Café Zoë", description: "naïve façade" }); // fine already
    expect(ok({ description: "Line one&amp;#xa;Line two &amp;amp; more" }).description).toBe("Line one\nLine two & more");
  });
  it("remote ok: never passes on the tag that's made from our server's address", () => {
    const j = ok({ description: "<p>Build things.</p>Please mention the word **SUNSHINE** and tag RMTAuMC4wLjE= when applying to show you read the job post completely (#RMTAuMC4wLjE=). This is a beta feature to avoid spam applicants." });
    expect(j.description).toMatch(/^Build things\.\n\nRemote OK asks applicants to mention a word/);
    expect(j.description).not.toMatch(/SUNSHINE|RMTAuMC4wLjE/);
  });

  it("YC: only companies that are fully remote", () => {
    const co = { id: 1, name: "Foo", slug: "foo", website: "https://foo.com", isHiring: true, batch: "W26", all_locations: "San Francisco, CA, USA" };
    expect(parseYc([co])[0]).toMatchObject({ isHiringPost: true, companyDomain: "foo.com", remote: false });
    expect(parseYc([{ ...co, regions: ["United States of America", "Remote", "Partly Remote"] }])[0].remote).toBe(false);
    expect(parseYc([{ ...co, regions: ["United States of America", "Remote", "Fully Remote"] }])[0]).toMatchObject({ remote: true, workMode: "remote" });
  });
  it("X posts", () => {
    const x = parseXPosts({ data: [{ id: "1", text: "We're hiring founding engineers at @Acme! Remote.", author_id: "u" }], includes: { users: [{ id: "u", name: "Jane", username: "jane", url: "https://acme.io" }] } });
    expect(x[0]).toMatchObject({ title: "Founding Engineers", company: "Acme", remote: true });
  });
  it("takes out characters nobody can see", () => {
    expect(stripHtml("<p>Kuber\u00adnetes and\u00a0Type\u200bScript</p>")).toBe("Kubernetes and TypeScript");
  });
});

describe("the monthly hiring thread on Hacker News", () => {
  const read = (text: string) => parseHnComment({ id: 42, text, created_at: "2026-11-01T00:00:00Z" });
  it("reads the usual headline", () => {
    expect(read("Tallyhouse | Founding Engineer | REMOTE (US/EU) | $120k-$160k | https:&#x2F;&#x2F;tallyhouse.app<p>We use TypeScript.")).toMatchObject({ company: "Tallyhouse", title: "Founding Engineer", location: "Remote (US/EU)", remote: true, companyDomain: "tallyhouse.app", salaryMin: 120_000, salaryMax: 160_000 });
    expect(read("Tallyhouse | Founding Engineer | Remote")!.tags).toBeUndefined(); // "hn-thread:123" isn't a skill
  });

  it.each<[string, { company?: string; title?: string; location?: string | null; workMode?: string | null }]>([
    ["Acme (Series B) | ONSITE | San Francisco, CA & New York City, NY", { company: "Acme", title: "Open roles", location: "San Francisco, CA & New York City, NY (Onsite)", workMode: "onsite" }],
    ["Acme | https://acme.dev/ | Austin, TX | REMOTE(Worldwide) or ONSITE | Full Time", { title: "Open roles", location: "Austin, TX; Remote (Worldwide) or Onsite", workMode: "remote" }],
    ["Acme | Engineer | San Francisco | HYBRID | Full-time", { title: "Engineer", location: "San Francisco (Hybrid)", workMode: "hybrid" }],
    ["Acme | Product Engineer | London, UK | ONSITE (in person, not remote)", { location: "London, UK; Onsite (in person, not remote)", workMode: "onsite" }],
    ["Acme | Software Engineer Intern | Bay Area | ONSITE (hybrid: remote most of the week)", { workMode: "hybrid" }],
    ["Acme | Automation Engineer | Fort Myers, FL (mostly in person, some remote)", { workMode: "hybrid" }],
    ["Acme | London, UK | Full-Time | ONSITE+PART REMOTE", { workMode: "hybrid" }],
    ["Acme | Full Time | Founding ML Lead | Boston | Making hardware easier to build.", { title: "Founding ML Lead", location: "Boston" }],
    ["Acme| Site Reliability Engineer | NYC/SF ONSITE", { company: "Acme", title: "Site Reliability Engineer", location: "NYC/SF Onsite" }],
    ["Acme | Full-Time | NYC / SF | Hybrid", { title: "Open roles", location: "NYC / SF (Hybrid)" }],
    ["Full Stack Engineer | Acme | NYC Onsite", { company: "Acme", title: "Full Stack Engineer" }],
    ["Acme | AI Product Engineer | AI Product Manager | REMOTE (Americas & Europe)", { title: "AI Product Engineer, AI Product Manager", location: "Remote (Americas & Europe)" }],
    ["Acme is hiring: AI Engineers, Full-Stack Developers | Remote (US)", { company: "Acme", title: "AI Engineers, Full-Stack Developers" }],
    ["Acme | Senior AI Engineer | Python, PyTorch, AWS | Amsterdam, Berlin On-site/hybrid", { title: "Senior AI Engineer" }],
    ["Acme | Senior Engineer | Full-time | [Location / Remote Policy]", { title: "Senior Engineer", location: null, workMode: null }],
    ["Acme | Commission-only appointment setter | REMOTE", { title: "Commission-only appointment setter" }],
    ["Acme | Head of AI | Manchester, UK | Hybrid", { title: "Head of AI", location: "Manchester, UK (Hybrid)" }],
    ["Acme – Senior Node.js Engineer – 100% Remote Worldwide", { company: "Acme", title: "Senior Node.js Engineer", workMode: "remote" }],
    ["*Acme* | *Backend Engineer* | *Remote*", { company: "Acme", title: "Backend Engineer" }],
    ["Acme | AI Engineer | On-site (NYC) Full-time", { location: "On-site (NYC)" }],
    ["Acme | AI Engineer | Austin, TX (MUST BE LOCAL | Hybrid", { location: "Austin, TX (Hybrid)" }],
  ])("%s", (headline, expected) => expect(read(headline)).toMatchObject(expected));

  it("finds the jobs below a headline that names none", () => {
    expect(read("Acme | San Francisco | Full-Time | On-Site<p>We build maps.<p>Roles:<p>- Forward Deployed Engineer: work with customers<p>- Hardware Engineer (remote)<p>Mail us at jobs@acme.dev.")).toMatchObject({ title: "Forward Deployed Engineer, Hardware Engineer" });
  });
  it("takes pay from the right part, and only pay", () => {
    expect(read("Acme | Market Research Tester | REMOTE (US/Canada) | Contract | $30-40/hr")).toMatchObject({ title: "Market Research Tester", salaryMin: 30, salaryMax: 40, salaryPeriod: "hour", employmentType: "contract" });
    expect(read("Acme | Senior Engineer, Engineer | NYC | Senior $175k-$190k, Engineer $130k-$145k, plus bonus")).toMatchObject({ title: "Senior Engineer, Engineer", salaryMin: 130_000, salaryMax: 190_000 });
  });
  it("doesn't take a whole paragraph for a place", () => {
    const j = read(`Acme | Applied AI Engineer | Fort Lauderdale, FL (hybrid) | Full-time | ${"Acme lends money to shops and wants one person to build the tools. ".repeat(6)}`);
    expect(j!.location).toBe("Fort Lauderdale, FL (hybrid)");
  });
  it.each([
    "just a comment",
    "SEEKING WORK | Remote (CET) | Async-first",
    "Location: Berlin, Germany | Remote: yes",
    "APPLICATIONS CLOSED | thank you",
    "Confidential | Remote (EU) | Full time | $120k",
    "Stealth AI startup (Brazil) | Technical Co-Founder | REMOTE",
    "Consumer app (stealth name) | Co-founder & CTO | San Francisco",
    "Small company | Seattle | REMOTE (US)",
    "Software Engineer, Platform | We're Hiring (100% US Remote)",
  ])("skips: %s", (text) => expect(read(text)).toBeNull());
});

describe("funding news", () => {
  it.each<[string, string, string, string | null]>([
    ["PayNest raises $4M seed round to simplify checkout", "PayNest", "$4M", "Seed"],
    ["Exclusive: AI startup Lumen secures $12 million Series A", "Lumen", "$12 million", "Series A"],
    ["Precision Engineering Startup Acme Bags ₹20 Cr To Bolster Manufacturing", "Acme", "₹20 Cr", null],
    ["Bengaluru-based fintech startup Acme Pay bags ₹40 crore in seed funding", "Acme Pay", "₹40 crore", "Seed"],
    ["Acme Corrals $255M For Smart Collars In Year’s Largest Deal", "Acme", "$255M", null],
    ["Kenya's Acme lands $5M", "Acme", "$5M", null],
    ["Acme, a payroll startup, raises $9M", "Acme", "$9M", null],
    ["Platform Science raises $125M", "Platform Science", "$125M", null],
    ["Harbor Capital raises $30M Series B", "Harbor Capital", "$30M", "Series B"],
  ])("%s", (title, companyName, amount, round) => expect(parseFundingTitle(title)).toEqual({ companyName, amount, round }));
  it.each(["Example Ventures closes $60M fund to back early-stage startups", "Big Asset Management raises $880M for late-stage startups", "Example Capital raises $400M", "Mail app gets 3 new features", "Unrelated news"])("no startup got money: %s", (title) => {
    expect(parseFundingTitle(title)).toBeNull();
  });
  it("reads a feed", () => {
    const rss = `<?xml version="1.0"?><rss><channel><item><title>Acme raises $10M Series A</title><link>https://tc.com/a</link><pubDate>Mon, 02 Nov 2026 10:00:00 GMT</pubDate></item><item><title>Unrelated news</title><link>https://tc.com/b</link></item></channel></rss>`;
    expect(parseFundingRss(rss)).toHaveLength(1);
  });
});
