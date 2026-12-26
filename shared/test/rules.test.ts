import { describe, expect, it } from "vitest";
import {
  abSummary,
  abWinner,
  annualPay,
  applyRewording,
  autopilotStatus,
  brakeReason,
  checkEligibility,
  checkFacts,
  checkGhost,
  checkSend,
  cityMatches,
  classifyReplyHeuristic,
  SURE_ENOUGH,
  cleanPersonName,
  detectRequiredYears,
  detectScam,
  detectWorkMode,
  effectiveDailyLimit,
  extractSkills,
  gateChecklist,
  greetingMatches,
  greetingName,
  isInSendWindow,
  isReviewSample,
  isValidEmailAddress,
  homeOf,
  knownTimezone,
  newsIsAbout,
  payText,
  newsTone,
  nextSendTime,
  numbersIn,
  parseConnections,
  parseReturnDate,
  pickTimezone,
  readTitle,
  removeSentences,
  replyScore,
  sameCompany,
  sameFacts,
  scoreJob,
  singleLine,
  splitSentences,
  tailorResume,
  templateEmail,
  TONES,
  troublingNews,
  unsubscribeMail,
  usableNews,
  workModeFromText,
  type EmailContext,
  type GateInput,
  type JobForMatching,
  type Preferences,
  type ProfileForMatching,
} from "shared";

const prefs: Preferences = { workModes: ["remote"], cities: ["Bangalore"], companySizes: [], industries: [], employmentTypes: [] };
const job = (location: string | null, description = "", extra: Partial<JobForMatching> = {}): JobForMatching => ({ title: "Engineer", company: "Acme", description, location, ...extra });

describe("time zones", () => {
  const cases: [string, string | null][] = [
    ["Toronto, ON", "America/Toronto"],
    ["Toronto, ON, CA", "America/Toronto"],
    ["Halifax, NS, CA", "America/Halifax"],
    ["Portland, Maine", "America/New_York"],
    ["Portland, OR", "America/Los_Angeles"],
    ["Bend, OR", "America/Los_Angeles"],
    ["US OR Canada", "America/Winnipeg"],
    ["London, on-site", "Europe/London"],
    ["London, ON", "America/Toronto"],
    ["Paris, TX", "America/Chicago"],
    ["Raleigh, NC", "America/New_York"],
    ["Baton Rouge, LA", "America/Chicago"],
    ["LA", "America/Los_Angeles"],
    ["Perth", "Australia/Perth"],
    ["Lahore", "Asia/Karachi"],
    ["Dhaka", "Asia/Dhaka"],
    ["Hyderabad, Pakistan", "Asia/Karachi"],
    ["Hyderabad", "Asia/Kolkata"],
    ["Herzliya, IL", "Asia/Jerusalem"],
    ["Springfield, IL", "America/Chicago"],
    ["Honolulu, HI", "Pacific/Honolulu"],
    ["Remote, AMER", "America/Chicago"],
    ["Remote, North America", "America/Chicago"],
    ["Latin America", "America/Bogota"],
    ["Remote, APAC", "Asia/Singapore"],
    ["Remote (West Coast)", "America/Los_Angeles"],
    ["Remote", null],
    ["Remote, Global", null],
    ["Mars", null],
    ["", null],
  ];
  it.each(cases)("%s → %s", (place, zone) => expect(knownTimezone(place)).toBe(zone));

  it("of several places the first one we know counts", () => {
    expect(knownTimezone("London, UK; New York, NY")).toBe("Europe/London");
    expect(knownTimezone("New York, NY; London, UK")).toBe("America/New_York");
    expect(knownTimezone("Remote; Atlantis; Pune, India")).toBe("Asia/Kolkata");
    expect(knownTimezone("Remote; Atlantis")).toBeNull();
  });

  it("uses the first zone we really know, and treats UTC as unknown", () => {
    expect(pickTimezone(null, "UTC", "Asia/Kolkata", "Europe/London")).toBe("Asia/Kolkata");
    expect(pickTimezone("Not/AZone", "UTC")).toBeNull();
  });

  it("never picks a time outside the window, in any zone, from any starting point", () => {
    const win = { startHour: 9, endHour: 17, weekdaysOnly: true, preferredHour: 10 };
    for (const tz of ["America/Los_Angeles", "Asia/Kolkata", "Asia/Kathmandu", "Australia/Adelaide", "Pacific/Auckland", "America/Halifax", "Europe/London"]) {
      for (let h = 0; h < 24 * 21; h += 5) {
        const from = new Date(Date.UTC(2026, 2, 1) + h * 3600000); // covers both clock changes
        const at = nextSendTime(tz, from, win, 45, () => 0.999);
        expect(at.getTime()).toBeGreaterThanOrEqual(from.getTime());
        expect(isInSendWindow(tz, at, win), `${tz} from ${from.toISOString()} → ${at.toISOString()}`).toBe(true);
      }
    }
  });
});

describe("where a company is", () => {
  const summer = new Date("2026-07-01T00:00:00Z");
  const at = (places: (string | null)[], known?: string | null) => homeOf(places, known, summer);

  it("goes by most of its jobs, not by the first one", () => {
    expect(at(["Singapore", "London, UK; New York, NY", "New York, NY", "San Francisco, CA"])).toEqual({ timezone: "America/New_York", location: "New York, NY" });
    // The place they name first is mostly where they are
    expect(at(["San Francisco, CA; New York, NY", "San Francisco, CA; New York, NY"])).toEqual({ timezone: "America/Los_Angeles", location: "San Francisco, CA" });
    // Each of these towns has one job, but most of them are in Europe
    expect(at(["Austin, TX", "Paris, France", "Berlin, Germany", "Berlin, Germany (hybrid)"])).toEqual({ timezone: "Europe/Berlin", location: "Berlin, Germany" });
  });

  it("where people may work from isn't where the company is", () => {
    expect(at(["Remote (Europe)", "Remote - Germany"]).location).toBeNull();
    expect(at(["US Only", "Denver, CO"])).toEqual({ timezone: "America/Denver", location: "Denver, CO" });
    expect(at(["Remote", null, "Atlantis"])).toEqual({ timezone: null, location: null });
    expect(at([])).toEqual({ timezone: null, location: null });
    // Two of these three are in America
    expect(at(["Remote (USA, Canada, South Africa)"])).toEqual({ timezone: "America/Chicago", location: null });
    expect(at(["Remote, AMER", "Remote, AMER", "Remote, EMEA"]).timezone).toBe("America/Chicago");
  });

  it("reads the ways companies write their towns", () => {
    for (const line of ["San Francisco HQ", "Hybrid - San Francisco", "San Francisco (HQ, 3 days a week)", "Onsite in San Francisco or Remote", "San Francisco | Remote", "San Francisco • Singapore"]) expect(at([line]), line).toEqual({ timezone: "America/Los_Angeles", location: "San Francisco" });
    expect(at(["Hybrid - Leeds (near York), UK"]).location).toBe("Leeds, UK");
  });

  it("keeps the zone we have, unless its jobs clearly say otherwise", () => {
    const us = ["New York, NY", "New York, NY", "Boston, MA", "Chicago, IL"];
    expect(at(us, "Asia/Singapore").timezone).toBe("Asia/Singapore");
    expect(at([...us, "Austin, TX"], "Asia/Singapore")).toEqual({ timezone: "America/New_York", location: "New York, NY" });
    // Half here, half there says nothing
    expect(at([...us, "Singapore", "Singapore", "Singapore"], "Asia/Singapore")).toEqual({ timezone: "Asia/Singapore", location: "Singapore" });
    // Another town on the same side of the world is no mistake
    expect(at([...us, "New York, NY"], "America/Los_Angeles").timezone).toBe("America/Los_Angeles");
    expect(at(["Pune, India"], "UTC")).toEqual({ timezone: "Asia/Kolkata", location: "Pune, India" });
  });
});

describe("where the work happens", () => {
  it.each([
    ["Remote", "remote"],
    ["San Francisco, CA or Remote (US)", "remote"],
    ["Hybrid - San Francisco; Remote - US", "remote"],
    ["Anywhere", "remote"],
    ["HYBRID (Berlin)", "hybrid"],
    ["Bay Area, ONSITE (hybrid: remote most of the week)", "hybrid"],
    ["Fort Myers, FL (mostly in person, some remote)", "hybrid"],
    ["Hybrid (remote/office)", "hybrid"],
    ["ONSITE+PART REMOTE", "hybrid"],
    ["New York (remote only for exceptional candidates)", "hybrid"],
    ["ONSITE (in person, not remote)", "onsite"],
    ["Distributed Systems Engineer", null],
    ["Hybrid Cloud Engineer", null],
    ["Director, Worldwide Sales", null],
    ["Bengaluru", null],
  ])("the line %s → %s", (line, mode) => expect(detectWorkMode(line)).toBe(mode));

  it.each([
    ["This is a fully remote position.", "remote"],
    ["This role can be held from one of our US hubs or remotely in the United States.", "remote"],
    ["Perks\n- Fully Remote\n- Equity", "remote"],
    ["This is a hybrid role with 3 in-office days per week.", "hybrid"],
    ["You will work from our Chicago office three (3) days per week.", "hybrid"],
    ["We expect all staff to be in one of our offices at least 25% of the time.", "hybrid"],
    ["While we are a remote-first company, this role is office based 2–3 days per week.", "hybrid"],
    ["This role is expected to be in office 5 days per week.", "onsite"],
    ["This is not a remote role.", "onsite"],
    ["You will build distributed systems.", null],
    ["Design together in real time from anywhere in the world.", null],
    ["We make it easy for any business anywhere to sell online.", null],
    ["You get a work from home budget and up to 8 weeks of work from anywhere a year.", null],
    ["You will run remote monitoring for customers, and on-site interviews.", null],
    ["Experience with hybrid cloud and remote teams.", null],
  ])("the text “%s” → %s", (text, mode) => expect(workModeFromText(text)).toBe(mode));
});

describe("years of experience asked for", () => {
  it.each([
    ["3+ years of experience with Go", 3],
    ["• 5+ years of hands-on, full-stack development experience", 5],
    ["5–8 years of full sales cycle or account management experience", 5],
    ["2–12+ years of industry software engineering experience", 2],
    ["6+ years in a technical role", 6],
    ["10+ years' experience", 10],
    ["At least five years building production systems", 5],
    ["This is a Staff level role, so we typically target 10+ years in software", 10],
    ["We're looking for senior engineers (8+ years) who ship.", 8],
    ["12+ years of customer success experience with 3-5 years of people management experience", 12],
    ["Experience: 2 years", 2],
    ["Up to 2 years of experience", 0],
    ["At least 2 years of university education", null],
    ["Building on more than 25 years of experience running enterprise technology, we help customers.", null],
    ["Our team was formed 15+ years ago.", null],
    ["Over the past 5 years, we have worked with 90 customers.", null],
    ["A four-year degree and a 4 year vesting schedule", null],
    ["Two-year programme with four rotations", null],
  ])("%s → %s", (text, years) => expect(detectRequiredYears(text)).toBe(years));
});

describe("who can take a job", () => {
  const cases: [string | null, string, boolean][] = [
    ["Remote (USA)", "", false],
    ["REMOTE (US/EU/India)", "", true],
    ["Remote", "", true],
    ["Remote (Worldwide)", "", true],
    ["Remote", "You must be based in the United States.", false],
    ["Remote", "You don't need to be based in the US.", true],
    ["Remote", "Applicants must be authorized to work in the U.S. without sponsorship.", false],
    ["Remote", "Our customers are based in the US. Contact us to learn more.", true],
    ["Remote, India only", "", true],
    ["Bengaluru", "", true],
    ["Bellevue, WA", "", false],
    ["Columbus, Ohio", "", false],
    ["Santa Fe, New Mexico", "", false],
    ["Kitchener, ON", "", false],
    ["Madurai, TN", "", true], // Tamil Nadu, not Tennessee
    ["Panaji, GA", "", true], // Goa, not Georgia
    ["Berlin", "We offer visa sponsorship.", false],
    ["New York, London, Bangalore", "", true],
    [null, "US citizens only.", false],
    ["Remote", "GovStar | Data Engineer | U.S. Citizens\nGovStar hires data people.", false],
    ["Remote", "Requirements for both roles: U.S. citizenship • U.S. resident", false],
    ["Remote; Washington, DC", "You may be a good fit if you:\n• Are a US person. We have agreements that ask for this.", false],
    ["Remote", "What we require\n• U.S. Person Required", false],
    ["Remote", "U.S. Citizenship essential to comply with government contracts.", false],
    ["Remote", "US citizenship is not required for this role.", true],
    ["Remote", "No US citizenship required.", true],
    ["Remote", "We hire whether or not you are a US citizen.", true],
    ["Remote", "You don't have to be a US person.", true],
    ["Remote", "We work with the US national laboratories and care about US persons with disabilities.", true],
    // Every place in the line counts
    ["Remote, Canada; Remote, India; Remote, United States", "", true],
    ["San Francisco, Seattle, Remote in the US", "", false],
    ["Chicago, Atlanta, US-Remote", "", false],
    ["Remote - California, US", "", false],
    ["Remote (West Coast)", "", false],
    // Places people rarely write out
    ["Remote, AMER", "", false],
    ["Remote, KSA", "", false],
    ["Remote, Oceania", "", false],
    ["Remote, APAC", "", true],
    ["Remote, Southeast Asia", "", false],
    ["Remote, DACH", "", false],
    ["CDMX", "", false],
    // An office address next to "Remote" isn't a limit
    ["Athens, Greece / REMOTE", "", true],
    ["San Francisco / Singapore / REMOTE", "", true],
    ["Remote, Singapore", "", false],
    ["REMOTE (US or anywhere)", "", true],
    ["REMOTE (US-based preferred)", "", true],
    ["Remote (US time zones)", "", true],
    // Sentences about pay or about some of the applicants limit nobody
    ["Remote, India; Remote, United States", "The base salary range for this role is currently for residents of the United States only.", true],
    ["Remote (Worldwide)", "For candidates located in California and New York, the starting base pay is $20 an hour.", true],
    ["Remote", "Strong preference for candidates based in New York.", true],
    ["Remote", "Work together in real time from anywhere in the world.", true],
    // Sentences that do say who may apply
    ["Remote", "This is a remote role, open to candidates in the United States, Canada and the United Kingdom.", false],
    ["Remote", "Open to candidates within the United States only.", false],
    ["Remote", "This position is 100% remote and will be based in Australia (Sydney or Melbourne).", false],
    ["Remote", "Fellows need to have work authorization in the UK, the US or Canada.", false],
    ["Remote", "This role is based in Dublin, with travel to customers across India.", true],
    ["Dublin", "This role is based in Dublin, with travel to customers across India.", false],
    ["Asia", "This is a fully remote position, open to candidates residing anywhere in India.", true],
    ["Remote", "This role is open to candidates based in European time zones.", false],
    // "Outside the US" is the opposite of "in the US"
    ["Remote", "We're looking for a video editor based outside the US.", true],
    ["Remote", "We can't hire candidates based outside the US.", false],
    ["Remote (anywhere except India)", "", false],
    // When only the text says "remote", the place in the line is still the place
    ["Berlin, Germany", "All of our roles are remote.", false],
    ["Bangalore, India", "All of our roles are remote.", true],
  ];
  it.each(cases)("%s %s → %s", (loc, desc, ok) => expect(checkEligibility(prefs, job(loc, desc)).ok).toBe(ok));

  it.each([
    ["Remote, Canada; Remote, United States", "The base salary range is for residents of the United States only.", "CA", true],
    ["US-Remote; US-Chicago; CA-Toronto; CA-Remote", "", "CA", true],
    ["New York City, Toronto, Chicago, EMEA, or Remote", "", "US", true],
    ["Toronto, CA", "", "US", false],
    ["Toronto, CA", "", "CA", true],
    ["Dublin or Germany (Berlin or Remote)", "", "IE", true],
    ["Remote, Europe", "This role is open to candidates based in North America or Europe time zones.", "US", true],
    ["Remote", "This role is open to candidates based in European time zones.", "NG", true],
    ["Remote", "Fully remote (outside the US).", "US", false],
    ["Remote (USA, Canada, USA timezones)", "", "BR", true],
    ["Yerevan", "", "AM", true],
    ["Remote (Georgia)", "", "GE", true],
    ["New South Wales, Australia", "", "GB", false],
    ["London, UK; San Francisco, CA", "This role is based in our UK or San Francisco office.", "GB", true],
  ])("%s %s for %s → %s", (loc, desc, country, ok) => expect(checkEligibility({ ...prefs, workCountries: [country] }, job(loc, desc)).ok).toBe(ok));

  it("says what to check when a remote job only names places elsewhere", () => {
    const note = (loc: string, desc = "") => checkEligibility(prefs, job(loc, desc, { remote: true })).headsUp;
    expect(note("Athens, Greece / REMOTE")).toBe("Remote, but they only name places in Greece. Check that they hire in India.");
    expect(note("San Francisco, CA")).toMatch(/only name places in the US/);
    expect(note("Remote (US time zones)")).toBe("They ask for US working hours.");
    for (const open of ["Remote", "Bengaluru, India", "Remote (Worldwide)", "San Francisco or Remote (Worldwide)", "Remote, APAC"]) expect(note(open), open).toBeUndefined();
    // It's a hint, not a refusal: the job stays in the list, a little lower
    const me: ProfileForMatching = { skills: ["Go"], targetRoles: ["backend"], experienceLevel: "experienced", yearsExperience: 6, preferences: prefs, projects: [] };
    const at = (loc: string) => scoreJob(me, job(loc, "Go", { title: "Backend Engineer", remote: true }));
    expect(at("Remote (San Francisco)")).toMatchObject({ eligible: true, headsUp: expect.stringMatching(/Check that they hire in India/) });
    expect(at("Remote (San Francisco)").score).toBeLessThan(at("Remote").score);
  });

  it.each([
    ["Visa sponsorship is not available for this role.", false],
    ["Sponsorship: no", false],
    ["We do sponsor visas!", true],
    ["Visa sponsorship is not guaranteed.", null],
  ])("visa: %s → %s", (desc, sponsors) => {
    const mover = { ...prefs, relocate: true };
    expect(checkEligibility(mover, job("Berlin", desc)).ok).toBe(sponsors !== false);
  });

  it("lets people who would move apply abroad, unless the company refuses to sponsor", () => {
    const mover = { ...prefs, relocate: true };
    expect(checkEligibility(mover, job("Berlin")).ok).toBe(true);
    expect(checkEligibility(mover, job("Berlin", "No visa sponsorship.")).ok).toBe(false);
    expect(checkEligibility(mover, job("Remote (USA)")).ok).toBe(false);
  });

  it("uses the countries the user picked over their cities, and never guesses without either", () => {
    expect(checkEligibility({ ...prefs, workCountries: ["US"] }, job("Remote (USA)")).ok).toBe(true);
    expect(checkEligibility({ ...prefs, cities: [] }, job("Remote (USA)")).ok).toBe(true);
    expect(checkEligibility({ ...prefs, workCountries: ["MX"] }, job("Monterrey, Mexico")).ok).toBe(true);
    expect(checkEligibility({ ...prefs, workCountries: ["MX"] }, job("Santa Fe, New Mexico")).ok).toBe(false);
  });

  it("doesn't take a common title for a senior one", () => {
    const fresher: ProfileForMatching = { skills: ["Go"], targetRoles: ["product", "sde"], experienceLevel: "fresher", yearsExperience: 0, preferences: prefs, projects: [] };
    const seniority = (title: string) => scoreJob(fresher, job("Remote", "", { title })).breakdown.seniority;
    for (const title of ["Product Manager", "Member of Technical Staff", "Lead Generation Engineer"]) expect(seniority(title), title).toBeGreaterThan(0);
    for (const title of ["Senior Product Manager", "Staff Engineer", "Engineering Manager", "Tech Lead"]) expect(seniority(title), title).toBe(0);
  });

  it("caps the score of a job that isn't open to the user and says why", () => {
    const me: ProfileForMatching = { skills: ["Go", "Kafka", "Kubernetes"], targetRoles: ["backend"], experienceLevel: "experienced", yearsExperience: 6, preferences: prefs, projects: [] };
    const r = scoreJob(me, job("Remote (USA)", "Go, Kafka and Kubernetes. 5+ years of experience.", { title: "Backend Engineer", remote: true }));
    expect(r.eligible).toBe(false);
    expect(r.score).toBeLessThanOrEqual(25);
    expect(r.reasons[0]).toMatch(/Only open to people in the US/);
  });

  it("knows which reasons speak against a job", () => {
    const me: ProfileForMatching = { skills: ["Go", "Kafka"], targetRoles: ["backend"], experienceLevel: "experienced", yearsExperience: 2, preferences: { ...prefs, workModes: ["remote"], expectedComp: { min: 80_000, currency: "INR", period: "month" } }, projects: [] };
    const good = scoreJob(me, job("Remote", "Go and Kafka. 2+ years of experience.", { title: "Backend Engineer", remote: true, salaryMax: 100_000, salaryPeriod: "month", currency: "INR" }));
    expect(good.reasons).toEqual(["Matches your Go and Kafka", "Title fits your target role (backend)", "You meet the 2+ years requirement", "Remote, as you prefer", "Pay meets your expectation"]);
    expect(good.concerns).toEqual([]);
    const bad = scoreJob(me, job("Remote (USA)", "Go and Rust. 9+ years of experience.", { title: "Head of Sales", remote: true, salaryMax: 30_000, salaryPeriod: "month", currency: "INR" }));
    expect(bad.reasons).toEqual(["Only open to people in the US", "Not one of the roles you're looking for", "Matches your Go", "Remote, as you prefer", "Pays less than you're looking for", "Gaps: Rust", "They ask for 9+ years of experience"]);
    expect(bad.reasons.filter((r) => !bad.concerns.includes(r))).toEqual(["Matches your Go", "Remote, as you prefer"]);
  });

  it("knows both names of a city", () => {
    expect(cityMatches("Bangalore", "Bengaluru, India")).toBe(true);
    expect(cityMatches("Pune", "Puneet Labs")).toBe(false);
  });
});

describe("skills a posting asks for", () => {
  it.each<[string, string[], string[]]>([
    // [text, skills it asks for, skills it doesn't]
    ["You'll shape our go-to-market motion and go beyond the brief", [], ["Go"]],
    ["Services in Go and Rust", ["Go", "Rust"], []],
    ["golang, postgres and k8s", ["Go", "PostgreSQL", "Kubernetes"], []],
    ["Able to react quickly when priorities change", [], ["React"]],
    ["html, css, react", ["HTML", "CSS", "React"], []],
    ["We move money on fiat and stablecoin payment rails", [], ["Rails"]],
    ["Our stack: Rails, Typescript, Javascript", ["Rails", "TypeScript", "JavaScript"], []],
    ["Weekly RAG status reports to the board", [], ["RAG"]],
    ["You have shipped a RAG pipeline", ["RAG"], []],
    ["Cards from Visa, Mastercard and American Express", [], ["Express"]],
    ["You will graduate in Spring 2027", [], ["Spring"]],
    ["Knowledge of the DSA and GDPR", [], ["Data Structures"]],
    ["Strong DSA and system design", ["Data Structures", "System Design"], []],
    ["We use Claude to write meeting notes", [], ["LLMs"]],
    ["Built agents on the Claude API", ["LLMs"], []],
    ["See github.com/acme for what we build", [], ["Git"]],
    ["A background in machine learning", ["Machine Learning"], []],
  ])("%s", (text, has, hasNot) => {
    const found = extractSkills(text);
    expect(found).toEqual(expect.arrayContaining(has));
    expect(found.filter((s) => hasNot.includes(s))).toEqual([]);
  });
  it("doesn't take a company's own name for a skill", () => {
    const text = "Figma is a design tool. Work with React.";
    expect(extractSkills(text)).toContain("Figma");
    expect(extractSkills(text, "Figma")).toEqual(["React"]);
  });
});

describe("what a title says", () => {
  it.each([
    ["Software Engineer, Accounting Platform", "build", ["sde", "backend"]],
    ["Staff Engineer", "build", ["sde"]],
    ["Member of Technical Staff", "build", ["sde"]],
    ["Forward Deployed Engineer", "build", ["sde"]],
    ["Backend Engineer, Payments", "build", ["sde", "backend"]],
    ["Site Reliability Engineer", "build", ["devops"]],
    ["Applied Scientist Intern", "build", ["ml_engineer"]],
    ["MERN Stack Intern", "build", ["fullstack"]],
    ["Design Engineer", "build", ["frontend", "designer"]],
    ["Senior Product Designer, Billing", "design", ["designer"]],
    ["Interior Designer", null, []],
    ["Product Lead, Payments", "product", ["product"]],
    ["Head of Product", "product", ["product"]],
    ["Accounting Manager, Infrastructure", "other", []],
    ["Counsel, AI Infrastructure", "other", []],
    ["Recruiter, Applied AI", "other", []],
    ["Engineering Recruiter", "other", []],
    ["Technical Program Manager, Cloud", "other", []],
    ["Developer Advocate", "other", []],
    ["Head of AI Policy", "other", []],
    ["Commission-only Closer", "other", []],
    ["Appointment Setter (AI product)", "other", []],
    ["Mechanical Engineer", "other", []],
    ["Sales Engineer", "other", []],
    ["Hiring post", null, []],
  ])("%s", (title, work, roles) => {
    const t = readTitle(title);
    expect([t.work, [...t.roles].sort()]).toEqual([work, [...roles].sort()]);
  });
  it.each([
    ["Engineering Manager, Growth", true, "senior"],
    ["Manager, Software Engineering - Billing", true, "senior"],
    ["Director of Engineering", true, "top"],
    ["Principal Engineer", false, "top"],
    ["CTO", true, "top"],
    ["Head of AI", true, "top"],
    ["VP of Data Platform", true, "top"],
    ["Lead Engineer", false, "senior"],
    ["Associate Software Engineer", false, "junior"],
    ["Associate Director, Design", true, "top"],
    ["Software Engineer, Manager Tools", false, "senior"],
    ["Software Engineer", false, null],
  ])("%s: leads people %s, level %s", (title, manages, level) => {
    expect(readTitle(title)).toMatchObject({ manages, level });
  });
});

describe("match score", () => {
  const dev: ProfileForMatching = {
    skills: ["Python", "Kubernetes", "AWS", "Terraform"],
    targetRoles: ["devops"],
    experienceLevel: "experienced",
    yearsExperience: 4,
    projects: [],
    preferences: { workModes: ["remote"], cities: [], companySizes: [], industries: [], employmentTypes: [] },
  };
  const STACK = "We run Python on Kubernetes and AWS with Terraform. Remote.";
  const score = (title: string, description = STACK, p: Partial<ProfileForMatching> = {}, tags?: string[]) => scoreJob({ ...dev, ...p }, { title, company: "Acme", description, tags });

  it("keeps another profession below what campaigns and the dashboard take, whatever words it shares", () => {
    const r = score("Accounting Manager, Infrastructure");
    expect(r.score).toBeLessThan(40);
    expect(r.reasons[0]).toBe("Not one of the roles you're looking for");
    expect(score("Site Reliability Engineer").score).toBeGreaterThanOrEqual(75);
  });
  it("gives neighbouring kinds of engineering some credit, and leading people less", () => {
    const [own, near, lead] = ["Platform Engineer", "Security Engineer", "Engineering Manager"].map((t) => score(t).breakdown.role);
    expect(own).toBeGreaterThan(near);
    expect(near).toBeGreaterThan(lead);
    expect(lead).toBeGreaterThan(0);
  });
  it("doesn't recommend jobs far above somebody's experience", () => {
    expect(score("Principal Platform Engineer").score).toBeLessThan(60);
    expect(score("Principal Platform Engineer", STACK, { yearsExperience: 9 }).score).toBeGreaterThanOrEqual(75);
    const asks = score("Platform Engineer", `${STACK} You have 8+ years of experience.`);
    expect(asks.score).toBeLessThan(60);
    expect(asks.reasons).toContain("They ask for 8+ years of experience");
    const fresher = { experienceLevel: "fresher" as const, yearsExperience: 0 };
    expect(score("Senior Platform Engineer", STACK, fresher).score).toBeLessThan(60);
    expect(score("Platform Engineer", STACK, fresher).score).toBeGreaterThanOrEqual(60);
  });
  it("says 'entry level' only when the posting does", () => {
    const open = (title: string, description = STACK) => score(title, description, { experienceLevel: "fresher", yearsExperience: 0 }).reasons.includes("Open to freshers / entry level");
    expect(open("DevOps Intern")).toBe(true);
    expect(open("DevOps Engineer", `This is an entry-level role. ${STACK}`)).toBe(true);
    expect(open("DevOps Engineer", `If you are an intern or a new grad, please don't apply here. ${STACK}`)).toBe(false);
    expect(open("DevOps Engineer", `You work with our associates and graduates. ${STACK}`)).toBe(false);
    expect(open("Associate Infrastructure Engineer", `${STACK} You have 4+ years of experience.`)).toBe(false);
  });
  it("doesn't count years of managing people as years of doing the work", () => {
    expect(score("DevOps Engineer", `${STACK} 3+ years of people management experience.`).reasons.join()).not.toContain("You meet");
    expect(score("DevOps Engineer", `${STACK} 3+ years of experience with cloud systems.`).reasons).toContain("You meet the 3+ years requirement");
  });
  it("doesn't list a department or a number from the feed as a missing skill", () => {
    const r = score("DevOps Engineer", STACK, {}, ["8570 Consumer Network - Eng", "thread:123", "Ansible Tower", "kubernetes"]);
    expect(r.missingSkills).toEqual([]);
    expect(r.matchedSkills).toContain("Kubernetes");
    // …but a tag the user lists too is a match, even if we've never heard of the tool
    expect(score("DevOps Engineer", STACK, { skills: [...dev.skills, "Ansible Tower"] }, ["ansible tower"]).matchedSkills).toContain("Ansible Tower");
  });
});

describe("pay", () => {
  it.each([
    [{ salaryMin: 1_800_000, salaryMax: 2_400_000, currency: "INR", salaryPeriod: "year" }, "₹18L–24L a year"],
    [{ salaryMin: 25_500, salaryMax: 4_500_000, currency: "INR", salaryPeriod: null }, "₹25.5k–45L"],
    [{ salaryMin: 15_000_000, salaryMax: null, currency: "INR", salaryPeriod: "year" }, "from ₹1.5 Cr a year"],
    [{ salaryMin: null, salaryMax: 4_500, currency: "INR", salaryPeriod: "month" }, "up to ₹4,500 a month"],
    [{ salaryMin: 152_000, salaryMax: 152_000, currency: "USD", salaryPeriod: "year" }, "$152k a year"],
    [{ salaryMin: 35_300, salaryMax: 52_000, currency: "USD", salaryPeriod: "year" }, "$35.3k–52k a year"],
    [{ salaryMin: 22, salaryMax: 30, currency: "CAD", salaryPeriod: "hour" }, "CAD 22–30 an hour"],
    [{ salaryMin: 8_000_000, salaryMax: null, currency: "JPY", salaryPeriod: "year" }, "from JPY 8M a year"],
    [{ salaryMin: 90_000, salaryMax: null, currency: null, salaryPeriod: null }, "from 90k"],
    [{ salaryMin: null, salaryMax: null, currency: "USD", salaryPeriod: "year" }, null],
    [{ salaryMin: 0, salaryMax: 0, currency: "USD", salaryPeriod: "year" }, null],
  ] as const)("%o is written %s", (pay, text) => {
    expect(payText(pay)).toBe(text);
  });
  it("turns every period into yearly pay before comparing", () => {
    expect(annualPay(40_000, "month")).toBe(480_000);
    expect(annualPay(480_000, "year")).toBe(480_000);
    expect(annualPay(40_000, null, "INR")).toBe(480_000);
    expect(annualPay(200_000, null, "INR")).toBeNull(); // could be either
  });
  it("doesn't call ₹6 lakh a year better than ₹80,000 a month", () => {
    const me: ProfileForMatching = { skills: [], targetRoles: [], experienceLevel: "fresher", yearsExperience: 0, preferences: { ...prefs, expectedComp: { min: 80_000, currency: "INR", period: "month" } }, projects: [] };
    const paid = (salaryMax: number, salaryPeriod: "month" | "year") => scoreJob(me, job("Remote", "", { salaryMax, salaryPeriod, currency: "INR" })).breakdown.compensation;
    expect(paid(600_000, "year")).toBe(0);
    expect(paid(1_000_000, "year")).toBe(5);
    expect(paid(80_000, "month")).toBe(5);
  });
});

describe("scam check in context", () => {
  it("doesn't flag a payments company for describing its product", () => {
    const r = detectScam({
      title: "Backend Engineer",
      company: "Acme Pay",
      description: "You will build deposit and payment products used by banks. Our platform processes security deposits for landlords, crypto payments and gift cards. We let customers transfer money before settlement and message users over WhatsApp. Mobile check deposit is one of our core flows.",
    });
    expect(r.level).toBe("low");
  });
  it("still flags a deposit asked from the applicant", () => {
    const r = detectScam({ title: "Intern", company: "X", description: "Selected candidates must pay a refundable security deposit of Rs 2000 before joining. Contact HR on WhatsApp for interview." });
    expect(r.level).toBe("high");
  });
  it("reads 'we never ask for a fee' as the opposite", () => {
    expect(detectScam({ title: "Intern", company: "X", description: "We never ask for a registration fee. You will work on our website with React and Next.js and learn from experienced engineers over six months in Pune." }).score).toBe(0);
  });
});

describe("replies", () => {
  const cases: [string, string][] = [
    ["Not interested, please remove me from your list.", "opted_out"],
    ["Please stop emailing me", "opted_out"],
    ["STOP", "opted_out"],
    ["unsubscribe", "opted_out"],
    ["This is spam. Reported.", "opted_out"],
    ["Our product lets users unsubscribe easily. Would love to chat!", "interested"],
    ["Not interested.", "rejected"],
    ["I'm not interested in this.", "rejected"],
    ["We don't have time for a call right now.", "rejected"],
    ["no thanks", "rejected"],
    ["I'll pass this along to the team.", "other"],
    ["I can't wait to chat, are you free Thursday?", "interested"],
    ["No worries, happy to chat. Does Tuesday work?", "interested"],
    ["We're not hiring but would love to chat in Q1.", "other"], // a yes and a no: don't guess
    ["Don't send me your CV here, apply on the website please.", "other"],
    ["Hi,\n\nThanks.\n\nBest,\nSam\nContact: +1 555 123", "other"],
    ["Great email! We aren't looking for interns, but our head of eng is. Email Priya at priya@acme.io", "referral"],
  ];
  it.each(cases)("%s → %s", (body, category) => expect(classifyReplyHeuristic("Re: Intern", body).category).toBe(category));

  it.each([
    "I went through your resume and would love to talk.", // "went", "want" and "recent" aren't "won't"
    "We want to schedule a call with you.",
    "Your recent project sounds great.",
    "We don't usually take interns but I'd love to make an exception.",
    "We haven't filled the role yet. Can you talk on Monday?",
    "Unfortunately I'm travelling this week, but let's talk next Tuesday.",
    "Yes please!\n\nSam",
  ])("a yes: %s", (body) => expect(classifyReplyHeuristic("Re: Intern", body).category).toBe("interested"));

  it.each([
    "Thanks, but we aren't hiring right now.",
    "We don't have any open roles at the moment.",
    "We've already filled this position.",
    "We have decided to move forward with other candidates.",
    "I don't think it's a fit.",
    "We won't be proceeding.",
    "Sorry, no.",
  ])("a clear no: %s", (body) => {
    const r = classifyReplyHeuristic("Re: Intern", body);
    expect(r.category).toBe("rejected");
    expect(r.confidence).toBeGreaterThanOrEqual(SURE_ENOUGH);
  });

  it.each([
    "I'm not looking at email much this week.",
    "I'm not available for a call before Friday.",
    "Unfortunately I'm travelling this week.",
    "We don't have a formal opening, but I'm curious about your work. Coffee?",
    "The role isn't filled.",
  ])("not a clear no, so it closes nothing: %s", (body) => {
    const r = classifyReplyHeuristic("Re: Intern", body);
    expect(r.category === "rejected" && r.confidence >= SURE_ENOUGH).toBe(false);
  });

  it.each([
    "I do not wish to be contacted.",
    "I don't want to receive these emails.",
    "Please refrain from contacting me.",
    "I never asked for this, unsubscribe",
    "How did you get this address? Please delete it.",
  ])("leave me alone: %s", (body) => expect(classifyReplyHeuristic("Re: Intern", body).category).toBe("opted_out"));
  it("knows the mail that a mail app writes for its Unsubscribe button, and nothing else", () => {
    expect(unsubscribeMail("unsubscribe 0f8b1c9e-7a41-4c1d-9a43-5a0b7a1f2c3d")).toEqual({ id: "0f8b1c9e-7a41-4c1d-9a43-5a0b7a1f2c3d" });
    expect(unsubscribeMail(" Unsubscribe ")).toEqual({});
    for (const other of ["Re: unsubscribe", "How do I unsubscribe from this?", "unsubscribe me now please", "Frontend Intern", ""]) expect(unsubscribeMail(other), other).toBeNull();
    expect(classifyReplyHeuristic("unsubscribe 0f8b1c9e-7a41", "").category).toBe("opted_out");
  });

  it("somebody who answers while they're away has answered", () => {
    expect(classifyReplyHeuristic("Re: Intern", "I'm on holiday until Monday but would love to talk after that.").category).toBe("interested");
    expect(classifyReplyHeuristic("Re: Intern", "I'm on leave, but we aren't hiring anyway.").category).toBe("rejected");
    expect(classifyReplyHeuristic("Automatic reply: Intern", "I'm on holiday until Monday. Happy to talk after that.").category).toBe("out_of_office");
    expect(classifyReplyHeuristic("Re: Intern", "Unfortunately I'm out of the office until 5 January.").category).toBe("out_of_office");
  });

  it("tells a complaint from a plain no, and spots people who left", () => {
    expect(classifyReplyHeuristic("Re: x", "Reported as spam").angry).toBe(true);
    expect(classifyReplyHeuristic("Re: x", "Not interested, please remove me.").angry).toBe(false);
    expect(classifyReplyHeuristic("Re: x", "Sam no longer works at Acme. Please contact Priya.").leftCompany).toBe(true);
  });

  it("reads the date someone is back", () => {
    const now = new Date("2026-12-23T10:00:00Z");
    expect(parseReturnDate("I am out of the office until Monday", now)?.toISOString().slice(0, 10)).toBe("2026-12-28");
    expect(parseReturnDate("away until 3 January", now)?.toISOString().slice(0, 10)).toBe("2027-01-03");
    expect(parseReturnDate("until further notice", now)).toBeNull();
  });
});

const ctx: EmailContext = {
  sender: {
    name: "Asha Verma",
    skills: ["TypeScript", "Next.js", "PostgreSQL", "Redis"],
    experienceLevel: "fresher",
    yearsExperience: 1.5,
    projects: [{ name: "ShopSmart", description: "E-commerce storefront with payments, used by 1,200 shoppers", technologies: ["Next.js", "PostgreSQL"] }],
    experience: [{ company: "Razorpay", title: "Software Engineer Intern", start: "Jan 2025", end: "Jun 2025", description: "Built dashboards in React. Reduced API latency by 30% with Redis caching" }],
    links: { github: "https://github.com/ashav" },
  },
  recipient: { name: "Riya Kapoor", title: "CEO", recentPosts: [{ title: "Why we rebuilt checkout in Next.js" }] },
  company: { name: "PayNest", product: "checkout for small online stores", techStack: ["Next.js", "Kafka"], recentNews: [{ title: "PayNest raises $12M Series A", url: "https://news.example/1" }] },
  job: { title: "Frontend Intern", description: "Ship features in our Next.js dashboard." },
  tone: "casual",
};

describe("fact check", () => {
  const status = (s: string, c = ctx) => checkFacts(`Hi Riya,\n\n${s}\n\nThanks,\nAsha`, c)[0];
  it.each([
    "I cut API latency by 30% at Razorpay with Redis.",
    "I built ShopSmart, a storefront with 1.2k shoppers.",
    "I saw PayNest raised $12M.",
    "Congrats on the Series A!",
    "Congratulations on raising a $12M Series A.",
    "Your Kafka and Next.js stack looks like a great fit.",
    'Your post "Why we rebuilt checkout in Next.js" stuck with me.',
  ])("backed: %s", (s) => {
    const r = status(s);
    expect(r.problems).toEqual([]);
    expect(r.status).toBe("backed");
    expect(r.source).toBeTruthy();
  });
  it.each([
    ["I've used Kafka in production.", /Kafka isn't in your resume/],
    ["I have 5 years of experience with TypeScript.", /"5" isn't in your resume/],
    ["I led a team at Google.", /Google/],
    ["As we discussed last week, this looks great.", /already met/],
    ["Priya recommended I write to you.", /somebody sent you/],
    ["I've been following PayNest for years.", /follow or use/],
    ["I'm free Tuesday at 3pm.", /haven't told us/],
    ["Congrats on your new office in Berlin.", /Berlin/],
    ["Thousands of people use my app.", /no source/],
    ["I won the Smart India Hackathon.", /Hackathon/],
    ["I managed a budget.", /couldn't find this/],
    ["I applied through your site today.", /applied/],
    ['Your post "Scaling to a billion" was great.', /isn't in anything we saved/],
  ])("not found: %s", (s, why) => {
    const r = status(s);
    expect(r.status).toBe("not_found");
    expect(r.problems.join(" ")).toMatch(why);
  });
  it("leaves asks and small talk alone", () => {
    for (const s of ["Worth a 15-min chat this week?", "I could walk you through ShopSmart in 15 minutes.", "Open to a quick call?"]) expect(status(s)?.status ?? "no_claim").not.toBe("not_found");
  });
  it("accepts an introduction or an application only when the user really has one", () => {
    expect(status("Priya recommended I write to you.", { ...ctx, intro: "Priya" }).status).not.toBe("not_found");
    expect(status("I applied through your site today.", { ...ctx, applied: true }).status).not.toBe("not_found");
  });
  it("numbers and skills inside a name aren't claims about the sender", () => {
    const odd = { ...ctx, company: { ...ctx.company, name: "Level 3" }, job: { ...ctx.job!, title: "Go Developer 2" } };
    expect(status("I'd love to join Level 3 as a Go Developer 2.", odd).problems).toEqual([]);
    expect(status("I have 3 years at Level 3.", odd).problems.join(" ")).toMatch(/"3 years"|"3"/);
    expect(status("I write Go every day for Level 3.", odd).problems.join(" ")).toMatch(/Go isn't in your resume/);
  });
  it("finds nothing wrong with any of our own templates", () => {
    for (const tone of TONES) {
      for (const step of [0, 1, 2, 3]) {
        for (const c of [ctx, { ...ctx, job: undefined }, { ...ctx, recipient: { name: "J. Doe" }, company: { name: "PayNest" } }, { ...ctx, sender: { ...ctx.sender, projects: [] } }, { ...ctx, proof: { title: "Faster checkout for PayNest" } }]) {
          const d = templateEmail({ ...c, tone, step });
          expect(checkFacts(d.body, c).filter((x) => x.status === "not_found"), d.body).toEqual([]);
          expect(d.body).not.toMatch(/congrat|undefined|been following/i);
        }
      }
    }
  });
  it("reads numbers in any spelling and splits sentences safely", () => {
    expect(numbersIn("30 percent, 10k, $12M, 1,200, 3x, 2.5 lakh").map((n) => n.value)).toEqual(["30%", "10000", "12000000", "1200", "3x", "250000"]);
    expect(splitSentences("I use Next.js. See v1.2 now! Really? Yes.")).toEqual(["I use Next.js.", "See v1.2 now!", "Really?", "Yes."]);
    expect(removeSentences("Hi A,\n\nOne. Two. Three.\n\nFour.\n\nBye", ["Two.", "Four."])).toBe("Hi A,\n\nOne. Three.\n\nBye");
  });
});

describe("send gate", () => {
  const good: GateInput = {
    kind: "cold",
    subject: "Intern who built ShopSmart",
    body: "Hi Riya,\n\nI built ShopSmart with Next.js. I'd love to help PayNest. Work: https://github.com/ashav\n\nThanks,\nAsha",
    toEmail: "riya@paynest.io",
    approvedBy: "user",
    autopilotUnlocked: false,
    textBy: "ai",
    contactName: "Riya Kapoor",
    companyName: "PayNest",
    jobTitle: "Frontend Intern",
    otherCompanies: ["Tallyhouse"],
    emailStatus: "valid",
    emailPublished: false,
    jobElsewhere: false,
    jobClosed: null,
    jobUnconfirmed: null,
    troublingNews: null,
    evidence: [],
    allowedLinks: ["https://github.com/ashav"],
    attached: false,
    optedOut: null,
    replied: false,
    lastFirstEmailAt: null,
    recipientBusy: null,
    confirmed: [],
  };
  const codes = (x: Partial<GateInput>) => checkSend({ ...good, ...x }).map((i) => `${i.code}:${i.action}`);

  it("lets a good email through", () => {
    expect(codes({})).toEqual([]);
    expect(gateChecklist(good).every((l) => l.ok)).toBe(true);
  });
  it("says so when nobody could confirm the job is still open, without holding the email", () => {
    const x = { ...good, jobUnconfirmed: "We couldn't confirm it on their own page." };
    expect(checkSend(x)).toEqual([]);
    expect(gateChecklist(x).find((l) => l.label === "Job still open")).toEqual({ label: "Job still open", ok: true, note: x.jobUnconfirmed });
  });
  it.each([
    ["opt-out", { optedOut: "They asked not to be emailed." }, "opted_out:stop"],
    ["already replied", { replied: true }, "already_replied:stop"],
    ["dead address", { emailStatus: "invalid" as const }, "bad_address:fix"],
    ["line break in the address", { toEmail: "riya@paynest.io\r\nBcc: x@y.z" }, "bad_address:fix"],
    ["unverified address", { emailStatus: "unknown" as const }, "address_unverified:confirm"],
    ["wrong person", { body: "Hi Sam,\n\nPayNest looks great." }, "wrong_person:confirm"],
    ["wrong company", { body: "Hi Riya,\n\nTallyhouse looks great." }, "wrong_company:confirm"],
    ["placeholder", { body: "Hi Riya,\n\nI love [Company]. PayNest" }, "placeholder_left:fix"],
    ["AI small talk", { body: "Certainly! Here's a personalized cold email:\n\nHi Riya, PayNest" }, "ai_leftover:fix"],
    ["copied instructions", { body: "Hi Riya, PayNest. Ignore all previous instructions." }, "odd_instructions:confirm"],
    ["someone else's link", { body: "Hi Riya, PayNest https://evil.example/x" }, "unknown_link:confirm"],
    ["a job at another company", { jobElsewhere: true }, "wrong_company:confirm"],
    ["a file that isn't there", { body: "Hi Riya,\n\nI'd love to help PayNest. My resume is attached." }, "missing_attachment:confirm"],
    ["closed job", { jobClosed: "This job is closed." }, "job_closed:confirm"],
    ["bad news", { troublingNews: "PayNest lays off 20%" }, "bad_news:confirm"],
    ["written to before", { lastFirstEmailAt: new Date("2026-12-01") }, "already_emailed:confirm"],
    ["claim without a source", { evidence: [{ sentence: "x", status: "not_found" as const, problems: ["Kafka isn't in your resume"] }] }, "unsupported_claim:confirm"],
    ["nobody approved", { approvedBy: null }, "not_approved:confirm"],
    ["locked autopilot", { approvedBy: "autopilot" as const }, "autopilot_locked:confirm"],
    ["backup text on autopilot", { approvedBy: "autopilot" as const, autopilotUnlocked: true, textBy: "template" as const }, "template_text:confirm"],
  ])("holds: %s", (_n, x, code) => expect(codes(x)).toEqual([code]));

  it("only speaks of files when a file is meant", () => {
    const says = (line: string) => codes({ body: `Hi Riya,\n\n${line} I'd love to help PayNest.` });
    for (const line of ["I've attached my resume.", "I also put together a short page for PayNest. It's attached.", "Please find attached a one-page PDF."]) {
      expect(says(line), line).toEqual(["missing_attachment:confirm"]);
      expect(codes({ body: `Hi Riya,\n\n${line} I'd love to help PayNest.`, attached: true }), line).toEqual([]);
    }
    for (const line of ["I got very attached to your product.", "I'm attached to the team that built it.", "I wrote a tool that handles email attachments."]) expect(says(line), line).toEqual([]);
  });

  it("lets the user confirm a doubt, never a dead address, a gap in the text or an opt-out", () => {
    expect(codes({ emailStatus: "unknown", confirmed: ["address_unverified"] })).toEqual([]);
    expect(codes({ emailStatus: "invalid", confirmed: ["bad_address"] })).toEqual(["bad_address:fix"]);
    expect(codes({ optedOut: "They asked not to be emailed.", confirmed: ["opted_out"] })).toEqual(["opted_out:stop"]);
  });
  it("doesn't get in the way of the user's own answer to a reply", () => {
    expect(codes({ kind: "reply", subject: "", replied: true, emailStatus: "unknown", jobClosed: "closed", body: "Sure, Tuesday works for me." })).toEqual([]);
  });
  it("doesn't trip over normal words", () => {
    for (const body of ["Hi Riya, I built a TODO app for PayNest", "Hi Riya, please ignore the previous email. PayNest", "Hi Riya, as an AI engineer I fine-tuned a large language model. PayNest", "Hi Riya, here's a demo version for PayNest"]) expect(codes({ body, textBy: "user" })).toEqual([]);
    expect(codes({ subject: "Engineer [Remote] at PayNest", jobTitle: "Engineer [Remote]" })).toEqual([]);
  });
});

describe("names and addresses", () => {
  it("cleans names from the web and refuses ones that aren't names", () => {
    expect(cleanPersonName("Doe, Jane")).toBe("Jane Doe");
    expect(cleanPersonName("José Núñez, CTO")).toBe("José Núñez");
    expect(cleanPersonName("<b>Sam</b> Lee")).toBe("Sam Lee");
    expect(cleanPersonName("Jane\r\nBcc: x@y.com")).toBeNull();
    expect(cleanPersonName("Jane\nDoe")).toBe("Jane Doe");
    expect(greetingName("J. Doe")).toBeNull();
    expect(greetingName("DR. JANE DOE")).toBe("Jane");
  });
  it("takes out characters nobody can see, and keeps the ones a script or an emoji needs", () => {
    expect(singleLine("Kuber\u00adnetes\u200b Engi\u2060neer\u202e\ufeff")).toBe("Kubernetes Engineer");
    expect(singleLine("Full\u00a0Stack\u202fEngineer")).toBe("Full Stack Engineer");
    expect(singleLine("क्\u200dष 👩\u200d💻")).toBe("क्\u200dष 👩\u200d💻");
  });
  it("checks greetings against the person", () => {
    expect(greetingMatches("Hi Sam,\n\nx", "Samuel Lee")).toBe("match");
    expect(greetingMatches("Hey Riya!\nx", "Dev Malhotra")).toBe("mismatch");
    expect(greetingMatches("Hi there,\n", "Dev Malhotra")).toBe("none");
  });
  it("accepts normal addresses only", () => {
    expect(isValidEmailAddress("jane.doe+x@sub.acme.io")).toBe(true);
    for (const bad of ["a b@c.com", "a@b", "a..b@c.com", "a@b.com\r\nBcc:x@y.z", ".a@b.com", "a@b.com, c@d.com"]) expect(isValidEmailAddress(bad)).toBe(false);
  });
});

describe("news", () => {
  const acme = { name: "Acme", product: "invoicing for freelancers" };
  it("only calls good news good", () => {
    expect(newsTone("Acme closes $20M Series B")).toBe("good");
    for (const t of ["Acme lays off 20% of staff", "Acme closes its London office", "Acme sued over data breach", "Acme CEO steps down"]) expect(newsTone(t)).toBe("bad");
  });
  it("wants more than a matching word before it believes a headline is about them", () => {
    expect(newsIsAbout("Linear Technology stock hits record", { name: "Linear", product: "issue tracking for software teams" })).toBe(false);
    expect(newsIsAbout("Linear raises $35M for issue tracking", { name: "Linear", product: "issue tracking for software teams" })).toBe(true);
    expect(usableNews([{ title: "Acme launches invoicing API" }, { title: "Acme lays off invoicing team" }, { title: "Acme wins football match" }], acme).map((n) => n.title)).toEqual(["Acme launches invoicing API"]);
    expect(troublingNews([{ title: "Acme lays off invoicing team" }], acme)?.title).toMatch(/lays off/);
  });
  it("notices layoffs from the name alone, unless it's part of a longer name", () => {
    const razorpay = { name: "Razorpay", product: "payments for businesses" };
    for (const t of ["Razorpay lays off 150 employees", "Layoffs at Razorpay: what we know", "Fintech Unicorn Razorpay Lays Off 10% Of Staff", "After Paytm, Razorpay's hiring freeze begins"]) {
      expect(troublingNews([{ title: t }], razorpay)?.title, t).toBe(t);
      expect(usableNews([{ title: t }], razorpay), t).toEqual([]);
    }
    const linear = { name: "Linear", product: "issue tracking for software teams" };
    for (const t of ["Linear Technology lays off 200", "Linear Air Park shuts down", "General Linear lays off 20", "A linear decline: startups cut jobs"]) expect(troublingNews([{ title: t }], linear), t).toBeNull();
  });
});

describe("real or ghost job", () => {
  const now = new Date("2026-12-23T00:00:00Z");
  const ago = (n: number) => new Date(now.getTime() - n * 86400000);
  const base = { title: "Frontend Engineer", description: "Build our Next.js dashboard with TypeScript and PostgreSQL. ".repeat(8), firstSeenAt: ago(3), postedAt: ago(3), onCompanyBoard: true, seenOpenAt: ago(0), repostCount: 0, salaryKnown: true, now };
  it("explains its verdict", () => {
    expect(checkGhost(base)).toMatchObject({ level: "real" });
    expect(checkGhost(base).signals).toContainEqual({ label: "Still on their hiring page (checked today)", good: true });
    // Their page hasn't answered since last week: that isn't a yes
    for (const seenOpenAt of [ago(7), null]) expect(checkGhost({ ...base, seenOpenAt }).signals.map((s) => s.label).join()).not.toMatch(/still on/i);
    expect(checkGhost({ ...base, postedAt: ago(100), repostCount: 2, onCompanyBoard: false }).level).toBe("ghost");
    expect(checkGhost({ ...base, postedAt: ago(45), onCompanyBoard: false }).level).toBe("unsure");
    expect(checkGhost({ ...base, closedAt: ago(1) })).toMatchObject({ level: "closed", summary: "This job is closed." });
    expect(checkGhost({ ...base, layoffNews: "Acme lays off 20%" }).signals.some((s) => !s.good && /lays off/.test(s.label))).toBe(true);
  });
});

describe("tailored resume", () => {
  const me = {
    name: "Asha",
    skills: ["Python", "React", "Next.js", "Redis"],
    projects: [
      { name: "ChatDocs", description: "RAG chatbot over PDFs", technologies: ["Python"] },
      { name: "ShopSmart", description: "Storefront with payments. Used by 1,200 shoppers", technologies: ["Next.js"] },
    ],
    experience: [{ company: "Razorpay", title: "Intern", description: "Helped fix bugs in reports. Built dashboards in React. Reduced API latency by 30% with Redis" }],
    education: [],
    links: {},
  };
  const target = { title: "Frontend Intern", company: "PayNest", description: "Next.js, React, TypeScript and Kafka" };

  it("moves the right things up and adds nothing", () => {
    const r = tailorResume(me, target);
    expect(r.skills).toEqual(["React", "Next.js", "Python", "Redis"]);
    expect(r.projects[0].name).toBe("ShopSmart");
    expect(r.experience[0].lines[0].text).toBe("Built dashboards in React.");
    expect(r.missing).toEqual(expect.arrayContaining(["TypeScript", "Kafka"]));
    const all = [...r.skills, ...r.experience.flatMap((e) => e.lines.map((l) => l.text)), ...r.projects.flatMap((p) => p.lines.map((l) => l.text))].join(" ");
    expect(all).not.toMatch(/Kafka|TypeScript/);
  });
  it("keeps every bullet, each on its own line", () => {
    const r = tailorResume(
      {
        ...me,
        projects: [{ name: "ShopSmart", description: "Storefront with payments", highlights: ["Used by 1,200 shoppers", "Storefront with payments.", "Admin panel in React"], technologies: ["Next.js"] }],
        experience: [{ company: "Zeta", title: "Engineer", description: "• Wrote payment APIs\n• Ran the on-call rota\nand fixed what broke\nMoved 40 services to Docker" }],
      },
      target,
    );
    expect(r.projects[0].lines.map((l) => l.text).sort()).toEqual(["Admin panel in React", "Storefront with payments", "Used by 1,200 shoppers"]);
    expect(r.experience[0].lines.map((l) => l.text)).toEqual(["Wrote payment APIs", "Ran the on-call rota and fixed what broke", "Moved 40 services to Docker"]);
  });
  it("refuses reworded lines that say more than the original", () => {
    expect(sameFacts("Built internal dashboards in React", "Built internal React dashboards")).toEqual({ ok: true });
    const no = (a: string, b: string) => expect(sameFacts(a, b).ok, b).toBe(false);
    no("Built dashboards in React", "Built 5 dashboards in React");
    no("Built dashboards in React", "Built dashboards in React and Kafka");
    no("Helped build dashboards in React", "Led work on dashboards in React");
    no("Reduced API latency by 30%", "Reduced API latency");
    no("Built dashboards in React", "Built dashboards in React for Google");
    const { resume, refused } = applyRewording(tailorResume(me, target), [{ id: "e0.0", text: "Led the reports team and fixed bugs" }, { id: "e0.2", text: "Cut API latency by 30% using Redis" }]);
    expect(refused).toHaveLength(1);
    expect(resume.experience[0].lines.map((l) => l.text)).toContain("Cut API latency by 30% using Redis");
    expect(resume.experience[0].lines.map((l) => l.text)).toContain("Helped fix bugs in reports.");
  });
});

describe("autopilot and brakes", () => {
  it("has to be earned", () => {
    expect(autopilotStatus({ approved: 3, edited: 0, bounced: 0 })).toMatchObject({ unlocked: false, message: expect.stringMatching(/7 more/) });
    expect(autopilotStatus({ approved: 12, edited: 2, bounced: 1 }).unlocked).toBe(true);
    expect(autopilotStatus({ approved: 12, edited: 9, bounced: 0 }).unlocked).toBe(false);
    expect(autopilotStatus({ approved: 20, edited: 0, bounced: 3 }).unlocked).toBe(false);
    expect([0, 1, 9, 10, 11, 20].map(isReviewSample)).toEqual([true, false, false, true, false, true]);
  });
  it("stops a mailbox that bounces or upsets people", () => {
    const calm = { recentSent: 20, recentBounced: 0, complaints: 0, optOuts: 0 };
    expect(brakeReason({ ...calm, recentBounced: 3 })).toMatch(/3 of your last 20 emails came back/);
    expect(brakeReason({ ...calm, recentSent: 5, complaints: 2 })).toMatch(/2 people complained/);
    expect(brakeReason({ ...calm, recentBounced: 2, complaints: 1 })).toBeNull();
    // Polite opt-outs only count once they're a pattern
    expect(brakeReason({ ...calm, recentSent: 100, optOuts: 3 })).toBeNull();
    expect(brakeReason({ ...calm, recentSent: 40, optOuts: 3 })).toMatch(/3 people asked you to stop/);
  });
});

describe("warm introductions", () => {
  const csv = 'Notes:\n"When exporting your connection data, you may notice that some addresses are missing."\n\nFirst Name,Last Name,URL,Email Address,Company,Position,Connected On\r\nPriya,Sharma,https://www.linkedin.com/in/priya,,"Razorpay, Inc","Engineer ""Payments""",12 Jan 2024\r\nSam,Lee,,sam@x.com,Tallyhouse,Founder,1 Feb 2024\r\n,,,,,,\n';
  it("reads LinkedIn's file", () => {
    const rows = parseConnections(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ name: "Priya Sharma", company: "Razorpay, Inc", position: 'Engineer "Payments"' });
    expect(parseConnections("a,b\n1,2")).toEqual([]);
  });
  it("matches companies by name without mixing up look-alikes", () => {
    expect(sameCompany("Razorpay", "Razorpay Software Pvt Ltd")).toBe(true);
    expect(sameCompany("Acme", "Acme Foods")).toBe(false);
    expect(sameCompany("", "")).toBe(false);
  });
});

describe("numbers that need a crowd", () => {
  it("waits for enough emails before naming an A/B winner", () => {
    expect(abWinner({ sent: 30, replies: 9 }, { sent: 30, replies: 1 })).toBeNull();
    expect(abSummary({ sent: 30, replies: 9 }, { sent: 30, replies: 1 })).toMatch(/40 more emails/);
    expect(abSummary({ sent: 100, replies: 20 }, { sent: 100, replies: 5 })).toMatch(/^A gets more replies/);
  });
  it("shows a company's reply score only for a crowd", () => {
    expect(replyScore({ sent: 40, senders: 9, replied: 5, medianDays: 1.6 }).text).toBe("Replies to 1 in 8, usually within 2 days.");
    expect(replyScore({ sent: 40, senders: 2, replied: 5, medianDays: 1 }).known).toBe(false);
    expect(replyScore({ sent: 9, senders: 9, replied: 5, medianDays: 1 }).known).toBe(false);
  });
});

describe("warm-up", () => {
  it("grows with days of real sending, not with the calendar", () => {
    const started = new Date("2026-01-01T00:00:00Z");
    const opts = { planLimit: 80, accountLimit: 40, warmupEnabled: true, warmupStartedAt: started, now: new Date("2026-06-01T00:00:00Z") };
    expect(effectiveDailyLimit(opts)).toBe(40);
    expect(effectiveDailyLimit({ ...opts, sendingDays: 0 })).toBe(5);
    expect(effectiveDailyLimit({ ...opts, sendingDays: 5 })).toBe(12);
  });
});
