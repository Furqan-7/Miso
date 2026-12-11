import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { db, pool, schema } from "db";

// A fake web: robots.txt, home pages and careers pages for a few companies.
const PAGES: Record<string, { status?: number; body: string; type?: string }> = {
  "https://acme.dev/robots.txt": { body: "User-agent: *\nDisallow: /private\n", type: "text/plain" },
  "https://acme.dev/": { body: `<a href="/about">About</a><a href="/company/careers">Careers</a>` },
  "https://acme.dev/company/careers": { body: `<h1>Join us</h1><script src="https://boards.greenhouse.io/embed/job_board/js?for=acmedev"></script>` },
  "https://blocked.dev/robots.txt": { body: "User-agent: JobPilotBot\nDisallow: /\n", type: "text/plain" },
  "https://blocked.dev/": { body: `<a href="https://jobs.lever.co/blocked">Jobs</a>` },
  "https://noboard.dev/robots.txt": { status: 404, body: "" },
  "https://noboard.dev/": { body: `<a href="/jobs">Jobs</a>` },
  "https://noboard.dev/jobs": { body: `<p>Email us at jobs@noboard.dev</p>` },
};
const fetched: string[] = [];

vi.mock("../src/lib/http", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/lib/http")>();
  return {
    ...real,
    httpFetch: async (url: string) => {
      fetched.push(url);
      const p = PAGES[url];
      if (!p) return new Response("not found", { status: 404, headers: { "content-type": "text/html" } });
      return new Response(p.body, { status: p.status ?? 200, headers: { "content-type": p.type ?? "text/html; charset=utf-8" } });
    },
  };
});

const { discoverCareerBoards, findCareersBoard } = await import("../src/ingest/careers");
const { popularSearches } = await import("../src/ingest/apis");

afterAll(async () => {
  await pool.end();
});

describe("careers discovery", () => {
  it("follows the careers link and finds the embedded board", async () => {
    const r = await findCareersBoard("acme.dev");
    expect(r.ats).toEqual({ type: "greenhouse", token: "acmedev" });
    expect(r.careersUrl).toBe("https://acme.dev/company/careers");
  });

  it("respects robots.txt", async () => {
    fetched.length = 0;
    const r = await findCareersBoard("blocked.dev");
    expect(r.ats).toBeNull();
    expect(fetched).toEqual(["https://blocked.dev/robots.txt"]);
  });

  it("saves boards on companies and checks each one only once a month", async () => {
    const [acme] = await db.insert(schema.companies).values({ name: "Acme Dev", domain: "acme.dev" }).returning();
    const [none] = await db.insert(schema.companies).values({ name: "No Board", domain: "noboard.dev" }).returning();
    const [social] = await db.insert(schema.companies).values({ name: "Someone", domain: "linkedin.com" }).returning();
    const r1 = await discoverCareerBoards(50);
    expect(r1.found).toBeGreaterThanOrEqual(1);
    const [a] = await db.select().from(schema.companies).where(eq(schema.companies.id, acme.id));
    expect(a).toMatchObject({ atsType: "greenhouse", atsToken: "acmedev", careersUrl: "https://acme.dev/company/careers" });
    const [n] = await db.select().from(schema.companies).where(eq(schema.companies.id, none.id));
    expect(n.atsToken).toBeNull();
    expect(n.careersUrl).toBe("https://noboard.dev/jobs");
    expect(n.careersCheckedAt).toBeTruthy();
    const [s] = await db.select().from(schema.companies).where(eq(schema.companies.id, social.id));
    expect(s.careersCheckedAt).toBeTruthy();
    fetched.length = 0;
    const r2 = await discoverCareerBoards(50);
    expect(r2.checked).toBe(0);
    expect(fetched).toEqual([]);
  });
});

describe("popular searches for keyed job APIs", () => {
  it("counts (role, city) pairs across onboarded users", async () => {
    const mk = async (email: string, roles: string[], cities: string[], workModes: string[] = [], onboarded = true) => {
      const [u] = await db.insert(schema.users).values({ email, name: email, passwordHash: "x", onboardedAt: onboarded ? new Date() : null }).returning();
      await db.insert(schema.profiles).values({ userId: u.id, targetRoles: roles, preferences: { workModes: workModes as never, cities, companySizes: [], industries: [], employmentTypes: [] } });
    };
    await mk("s1@example.com", ["frontend"], ["Mysuru"]);
    await mk("s2@example.com", ["frontend"], ["Mysuru"], ["remote"]);
    await mk("s3@example.com", ["backend"], [], []);
    await mk("s4@example.com", ["designer"], ["Pune"], [], false); // not onboarded: ignored
    const q = await popularSearches(100);
    expect(q.find((x) => x.where === "Mysuru")).toMatchObject({ what: "frontend developer", where: "Mysuru", users: 2 });
    expect(q).toEqual(expect.arrayContaining([expect.objectContaining({ what: "backend developer", where: null }), expect.objectContaining({ what: "frontend developer", where: null })]));
    expect(q.some((x) => x.what === "product designer")).toBe(false);
  });
});
