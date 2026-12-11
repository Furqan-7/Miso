import { describe, expect, it } from "vitest";
import { parseBamboo, parsePersonio, parseRecruitee, parseSmartRecruiters, parseTeamtailor, parseWorkday, parseWorkdayToken } from "../src/ingest/ats";
import { adzunaCountryFor, parseAdzuna, parseArbeitnow, parseHimalayas, parseJobicy, parseJooble, parseMuse, parseSerpGoogleJobs } from "../src/ingest/apis";
import { boardInPage, careersLinks, parseRobots, robotsAllows } from "../src/ingest/careers";
import { atsBoardUrl, detectAts } from "../src/ingest/sources";

describe("ATS detection", () => {
  it.each([
    ["https://boards.greenhouse.io/vercel/jobs/123", { type: "greenhouse", token: "vercel" }],
    ["https://boards.greenhouse.io/embed/job_board/js?for=acme", { type: "greenhouse", token: "acme" }],
    ["https://job-boards.eu.greenhouse.io/acme", { type: "greenhouse", token: "acme" }],
    ["https://jobs.lever.co/plaid/abc", { type: "lever", token: "plaid" }],
    ["https://jobs.ashbyhq.com/Linear%20App", { type: "ashby", token: "linear app" }],
    ["https://apply.workable.com/acme/j/ABC/", { type: "workable", token: "acme" }],
    ["https://jobs.smartrecruiters.com/Visa/744000012345", { type: "smartrecruiters", token: "Visa" }],
    ["https://careers.smartrecruiters.com/BoschGroup", { type: "smartrecruiters", token: "BoschGroup" }],
    ["https://acme.recruitee.com/o/backend-engineer", { type: "recruitee", token: "acme" }],
    ["https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/123", { type: "workday", token: "nvidia.wd5/NVIDIAExternalCareerSite" }],
    ["https://Acme.WD1.myworkdayjobs.com/External", { type: "workday", token: "acme.wd1/External" }],
    ["https://acme.bamboohr.com/careers/42", { type: "bamboohr", token: "acme" }],
    ["https://acme.jobs.personio.de/job/1", { type: "personio", token: "acme" }],
    ["https://acme.jobs.personio.com/", { type: "personio", token: "acme" }],
    ["https://acme.teamtailor.com/jobs/1-dev", { type: "teamtailor", token: "acme" }],
  ])("%s", (url, expected) => {
    expect(detectAts(url)).toEqual(expected);
  });

  it("ignores the ATS vendors' own sites and unrelated pages", () => {
    for (const url of ["https://www.recruitee.com/pricing", "https://www.bamboohr.com/", "https://www.teamtailor.com/en/", "https://jobs.smartrecruiters.com/", "https://example.com/careers", "https://www.myworkdayjobs.com/wday/"]) {
      expect(detectAts(url), url).toBeNull();
    }
  });

  it("builds public board links", () => {
    expect(atsBoardUrl("workday", "nvidia.wd5/NVIDIAExternalCareerSite")).toBe("https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite");
    expect(atsBoardUrl("recruitee", "acme")).toBe("https://acme.recruitee.com/");
    expect(parseWorkdayToken("nvidia.wd5/NVIDIAExternalCareerSite")).toEqual({ tenant: "nvidia", host: "nvidia.wd5.myworkdayjobs.com", site: "NVIDIAExternalCareerSite" });
    expect(parseWorkdayToken("nope")).toBeNull();
  });
});

describe("ATS feed parsers", () => {
  it("SmartRecruiters", () => {
    const [j] = parseSmartRecruiters("Visa", [
      { id: "7440001", name: "Software Engineer Intern", company: { name: "Visa" }, releasedDate: "2026-11-01T10:00:00.000Z", location: { city: "Bengaluru", country: "in", remote: false }, typeOfEmployment: { label: "Intern" }, jobAd: { sections: { jobDescription: { text: "<p>Build <b>React</b> apps</p>" }, qualifications: { text: "<ul><li>TypeScript</li></ul>" } } } },
    ]);
    expect(j).toMatchObject({ source: "smartrecruiters", externalId: "sr:Visa:7440001", url: "https://jobs.smartrecruiters.com/Visa/7440001", company: "Visa", location: "Bengaluru, in", remote: false, employmentType: "internship" });
    expect(j.description).toContain("Build React apps");
    expect(j.description).toContain("TypeScript");
    expect(j.postedAt?.toISOString()).toBe("2026-11-01T10:00:00.000Z");
  });

  it("Recruitee", () => {
    const [j] = parseRecruitee("acme", { offers: [{ id: 9, slug: "be", title: "Backend Engineer", description: "<p>Node.js</p>", requirements: "<p>Postgres</p>", city: "Berlin", country: "Germany", remote: true, careers_url: "https://acme.recruitee.com/o/be", published_at: "2026-11-02 08:00:00 UTC", employment_type_code: "fulltime", salary: { min: "60000", max: "80000", currency: "EUR" } }] });
    expect(j).toMatchObject({ externalId: "rc:acme:9", url: "https://acme.recruitee.com/o/be", location: "Berlin, Germany", remote: true, salaryMin: 60000, salaryMax: 80000, currency: "EUR" });
    expect(j.description).toMatch(/Node\.js[\s\S]*Postgres/);
  });

  it("Workday", () => {
    const [j] = parseWorkday("nvidia.wd5/NVIDIAExternalCareerSite", "NVIDIA", [
      { listing: { title: "Deep Learning Intern", externalPath: "/job/US-CA-Santa-Clara/Intern_JR1", locationsText: "US, CA, Santa Clara" }, detail: { jobPostingInfo: { jobDescription: "<p>CUDA and PyTorch</p>", timeType: "Full time", externalUrl: "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/US-CA-Santa-Clara/Intern_JR1" } } },
      { listing: { title: "SRE", externalPath: "/job/Remote/SRE_JR2", locationsText: "Remote" }, detail: null },
    ]);
    expect(j).toMatchObject({ source: "workday", company: "NVIDIA", location: "US, CA, Santa Clara", employmentType: "internship" });
    expect(j.description).toContain("CUDA and PyTorch");
  });

  it("BambooHR", () => {
    const [j] = parseBamboo("acme", [{ listing: { id: "42", jobOpeningName: "Frontend Developer", departmentLabel: "Engineering", employmentStatusLabel: "Full-Time", atsLocation: { city: "Pune", state: "MH", country: "India" }, locationType: "2" }, description: "<p>React</p>" }]);
    expect(j).toMatchObject({ url: "https://acme.bamboohr.com/careers/42", location: "Pune, MH, India", remote: false, employmentType: "full_time", tags: ["Engineering"], description: "React" });
  });

  it("Personio XML", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><workzag-jobs><position><id>1234</id><subcompany>Acme GmbH</subcompany><office>Munich</office><department>Engineering</department><name>Working Student Software</name><jobDescriptions><jobDescription><name>Your tasks</name><value><![CDATA[<ul><li>Python</li></ul>]]></value></jobDescription></jobDescriptions><employmentType>permanent</employmentType><schedule>part-time</schedule><createdAt>2026-10-30T09:00:00+00:00</createdAt></position></workzag-jobs>`;
    const [j] = parsePersonio("acme", xml);
    expect(j).toMatchObject({ externalId: "ps:acme:1234", url: "https://acme.jobs.personio.de/job/1234", company: "Acme GmbH", location: "Munich", tags: ["Engineering"] });
    expect(j.description).toContain("Python");
    expect(parsePersonio("x", "<workzag-jobs></workzag-jobs>")).toEqual([]);
  });

  it("Teamtailor RSS", () => {
    const xml = `<rss xmlns:tt="https://teamtailor.com/locations"><channel><item><title>Data Engineer</title><link>https://acme.teamtailor.com/jobs/1-data-engineer</link><guid>abc</guid><pubDate>Mon, 02 Nov 2026 10:00:00 +0000</pubDate><description>&lt;p&gt;Airflow&lt;/p&gt;</description><remoteStatus>fully</remoteStatus><tt:locations><tt:location><tt:city>Stockholm</tt:city><tt:country>Sweden</tt:country></tt:location></tt:locations></item></channel></rss>`;
    const [j] = parseTeamtailor("acme", xml);
    expect(j).toMatchObject({ title: "Data Engineer", url: "https://acme.teamtailor.com/jobs/1-data-engineer", location: "Stockholm, Sweden", remote: true });
    expect(j.description).toContain("Airflow");
  });
});

describe("job API parsers", () => {
  it("Arbeitnow", () => {
    const [j] = parseArbeitnow({ data: [{ slug: "dev-1", company_name: "Acme", title: "React Developer", description: "<p>React</p>", remote: true, url: "https://www.arbeitnow.com/jobs/dev-1", tags: ["react"], job_types: ["full time"], location: "Berlin", created_at: 1793000000 }] });
    expect(j).toMatchObject({ source: "arbeitnow", remote: true, employmentType: "full_time", tags: ["react"] });
    expect(j.postedAt?.getTime()).toBe(1793000000 * 1000);
  });

  it("Himalayas", () => {
    const [j] = parseHimalayas({ jobs: [{ title: "Backend Engineer", companyName: "Acme", companySlug: "acme", employmentType: "Full Time", minSalary: 90000, maxSalary: 120000, currency: "USD", locationRestrictions: ["India"], categories: ["Engineering"], description: "<p>Go</p>", pubDate: 1793000000, applicationLink: "https://himalayas.app/companies/acme/jobs/backend", guid: "https://himalayas.app/companies/acme/jobs/backend" }] });
    expect(j).toMatchObject({ remote: true, location: "Remote (India)", salaryMin: 90000, currency: "USD", employmentType: "full_time" });
  });

  it("Jobicy", () => {
    const [j] = parseJobicy({ jobs: [{ id: 5, url: "https://jobicy.com/jobs/5", jobTitle: "DevOps &amp; SRE", companyName: "Acme", jobIndustry: ["DevOps &amp; Sysadmin"], jobType: ["full-time"], jobGeo: "Anywhere", jobDescription: "<p>Kubernetes</p>", pubDate: "2026-11-01 10:00:00", annualSalaryMin: "50000", annualSalaryMax: "70000", salaryCurrency: "USD" }] });
    expect(j).toMatchObject({ title: "DevOps & SRE", tags: ["DevOps & Sysadmin"], salaryMin: 50000, salaryMax: 70000, remote: true });
  });

  it("The Muse", () => {
    const [j] = parseMuse({ results: [{ id: 77, name: "Data Analyst", contents: "<p>SQL</p>", publication_date: "2026-11-01T00:00:00Z", locations: [{ name: "New York, NY" }, { name: "Flexible / Remote" }], levels: [{ name: "Entry Level" }], categories: [{ name: "Data and Analytics" }], company: { name: "Acme" }, refs: { landing_page: "https://www.themuse.com/jobs/acme/data-analyst" } }] });
    expect(j).toMatchObject({ company: "Acme", location: "New York, NY / Flexible / Remote", remote: true, tags: ["Data and Analytics", "Entry Level"] });
  });

  it("Adzuna", () => {
    const [j] = parseAdzuna("in", { results: [{ id: 1, title: "<strong>Python</strong> Developer", description: "Django ...", redirect_url: "https://www.adzuna.in/land/ad/1", created: "2026-11-01T00:00:00Z", company: { display_name: "Acme" }, location: { display_name: "Bengaluru, Karnataka" }, salary_min: 600000, salary_max: 900000, contract_time: "full_time" }] });
    expect(j).toMatchObject({ title: "Python Developer", company: "Acme", currency: "INR", salaryMin: 600000, employmentType: "full_time" });
    expect(adzunaCountryFor("Bangalore", ["in", "us", "gb"])).toBe("in");
    expect(adzunaCountryFor("London", ["in", "us", "gb"])).toBe("gb");
    expect(adzunaCountryFor("Berlin", ["in", "us", "gb"])).toBeNull();
    expect(adzunaCountryFor(null, ["in", "us"])).toBe("in");
  });

  it("Jooble", () => {
    const [j] = parseJooble({ jobs: [{ id: 99, title: "Java Developer", location: "Pune", snippet: "&nbsp;Spring Boot", link: "https://jooble.org/desc/99", company: "Acme", type: "Full-time", updated: "2026-11-01T00:00:00" }] });
    expect(j).toMatchObject({ externalId: "jb:99", company: "Acme", employmentType: "full_time", description: "Spring Boot" });
  });

  it("Google Jobs prefers the company's own apply link", () => {
    const [j] = parseSerpGoogleJobs({ jobs_results: [{ title: "SDE 1", company_name: "Acme", location: "Hyderabad", description: "Java", job_id: "abc", apply_options: [{ title: "LinkedIn", link: "https://www.linkedin.com/jobs/view/1" }, { title: "Acme Careers", link: "https://careers.acme.com/1" }], detected_extensions: { schedule_type: "Full-time" } }] });
    expect(j).toMatchObject({ url: "https://careers.acme.com/1", externalId: "gj:abc", employmentType: "full_time" });
  });
});

describe("careers page discovery helpers", () => {
  it("reads robots.txt rules for our bot, else *", () => {
    const txt = "User-agent: *\nDisallow: /admin\nDisallow:\n\nUser-agent: JobPilotBot\nUser-agent: OtherBot\nDisallow: /careers/internal\n";
    const rules = parseRobots(txt);
    expect(rules).toEqual(["/careers/internal"]);
    expect(robotsAllows(rules, "/careers")).toBe(true);
    expect(robotsAllows(rules, "/careers/internal/x")).toBe(false);
    expect(parseRobots("User-agent: *\nDisallow: /\n")).toEqual(["/"]);
    expect(robotsAllows(["/"], "/careers")).toBe(false);
    expect(robotsAllows(parseRobots("User-agent: *\nDisallow:\n"), "/anything")).toBe(true);
  });

  it("finds careers links on the same site, best first", () => {
    const html = `<nav><a href="/about">About</a><a href="https://www.acme.com/careers">Careers</a><a href="/blog/we-are-hiring-tips">Blog</a><a href="https://twitter.com/acme/jobs">Twitter</a><a href="https://jobs.acme.com/">Open roles</a></nav>`;
    const links = careersLinks(html, "https://acme.com/");
    expect(links[0]).toBe("https://www.acme.com/careers");
    expect(links).toContain("https://jobs.acme.com/");
    expect(links.some((l) => l.includes("twitter"))).toBe(false);
  });

  it("spots an embedded or linked job board", () => {
    expect(boardInPage(`<div id="grnhse_app"></div><script src="https://boards.greenhouse.io/embed/job_board/js?for=acme"></script>`, "https://acme.com/careers")).toEqual({ type: "greenhouse", token: "acme" });
    expect(boardInPage(`<a href="https://jobs.lever.co/acme">See open roles</a>`, "https://acme.com/careers")).toEqual({ type: "lever", token: "acme" });
    expect(boardInPage(`<script>window.cfg={"jobsUrl":"https://acme.recruitee.com/api/offers"}</script>`, "https://acme.com/")).toEqual({ type: "recruitee", token: "acme" });
    expect(boardInPage(`<a href="/jobs">Jobs</a>`, "https://acme.com/")).toBeNull();
  });
});
