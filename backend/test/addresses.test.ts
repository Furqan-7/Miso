import net, { type Server } from "node:net";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, pool, schema } from "db";
import { colleague, newUser, person, quiet } from "./helpers";
import { web } from "./web";

/** Pretend DNS: domain → its mail servers or addresses, or the error a lookup ends with. */
const dns = vi.hoisted(() => ({ mx: new Map<string, string[] | string>(), a: new Map<string, string[] | string>(), txt: new Map<string, string[] | string>(), asked: [] as string[] }));
/** Mail server name → the local port it listens on here. */
const ports = vi.hoisted(() => new Map<string, number>());
const contacted = vi.hoisted(() => [] as string[]);

vi.mock("node:dns", async (original) => {
  const real = await original<typeof import("node:dns")>();
  const answer = (zone: Map<string, string[] | string>, domain: string) => {
    dns.asked.push(domain);
    const found = zone.get(domain) ?? "ENODATA";
    if (typeof found === "string") throw Object.assign(new Error(found), { code: found });
    return found;
  };
  const promises = {
    ...real.promises,
    resolveMx: async (d: string) => answer(dns.mx, d).map((exchange, priority) => ({ exchange, priority })),
    resolve4: async (d: string) => answer(dns.a, d),
    resolve6: async (d: string) => answer(new Map(), d),
    resolveTxt: async (d: string) => answer(dns.txt, d).map((r) => [r.slice(0, 20), r.slice(20)]), // long records come in pieces
  };
  return { ...real, promises, default: { ...real, promises } };
});
vi.mock("node:net", async (original) => {
  const real = await original<typeof import("node:net")>();
  const createConnection = (o: { host: string; port: number }) => {
    if (o.port !== 25) return real.createConnection(o);
    contacted.push(o.host);
    return real.createConnection({ host: "127.0.0.1", port: ports.get(o.host) ?? 1 }); // nobody listens on port 1
  };
  return { ...real, createConnection, default: { ...real, createConnection } };
});
vi.mock("../src/lib/http", async (original) => (await import("./web")).pretend(await original()));

const { config } = await import("../src/config");
const { forgetMailHosts, smtpProbe, verifyEmail } = await import("../src/services/emailVerify");
const { checkDomain } = await import("../src/services/deliverability");
const { findPeople } = await import("../src/services/people");
const { createApp } = await import("../src/app");
const app = createApp();

const servers: Server[] = [];
/** A mail server that answers "is this somebody here?" */
async function mailServer(host: string, answer: (address: string) => string) {
  const server = net.createServer((socket) => {
    let line = "";
    socket.on("error", () => undefined);
    socket.write("220-welcome\r\n");
    setTimeout(() => socket.write("220 ready\r\n"), 2); // greetings may come in pieces
    socket.on("data", (d) => {
      line += d;
      for (let end = line.indexOf("\r\n"); end >= 0; end = line.indexOf("\r\n")) {
        const command = line.slice(0, end);
        line = line.slice(end + 2);
        const to = command.match(/^RCPT TO:<(.+)>$/)?.[1];
        if (to) socket.write(`${answer(to)}\r\n`);
        else if (command === "QUIT") socket.end("221 bye\r\n");
        else socket.write("250-hello\r\n250 ok\r\n");
      }
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  servers.push(server);
  ports.set(host, (server.address() as net.AddressInfo).port);
}
/** Knows these people and nobody else. */
const knows = (...people: string[]) => (address: string) => (people.includes(address) ? "250 2.1.5 OK" : "550 5.1.1 User unknown");

beforeEach(async () => {
  await quiet();
  Object.assign(config, { OFFLINE: false, SMTP_VERIFY_ENABLED: true });
  dns.mx.clear();
  dns.a.clear();
  dns.txt.clear();
  dns.asked.length = contacted.length = 0;
  ports.clear();
  forgetMailHosts();
  web.reset();
});
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});
afterAll(() => pool.end());

describe("does this address exist?", () => {
  it("trouble with the lookup says nothing about the address, and is asked again next time", async () => {
    await mailServer("mx.acme.dev", knows("jane@acme.dev"));
    dns.mx.set("acme.dev", "ESERVFAIL");
    expect(await verifyEmail("jane@acme.dev")).toMatchObject({ status: "unknown", reason: expect.stringContaining("right now") });
    expect(dns.asked).toEqual(["acme.dev", "acme.dev"]); // tried twice before giving up
    dns.mx.set("acme.dev", ["mx.acme.dev"]);
    expect(await verifyEmail("Jane@Acme.dev")).toMatchObject({ email: "jane@acme.dev", status: "valid", smtpCode: 250 });
  });

  it("a domain that isn't there, or takes no mail, is a no", async () => {
    dns.mx.set("gone.dev", "ENOTFOUND");
    expect(await verifyEmail("jane@gone.dev")).toMatchObject({ status: "invalid", reason: "gone.dev doesn't exist" });
    dns.mx.set("nomail.dev", [""]);
    expect(await verifyEmail("jane@nomail.dev")).toMatchObject({ status: "invalid", reason: "nomail.dev says it doesn't accept email" });
    expect(await verifyEmail("jane@parked.dev")).toMatchObject({ status: "invalid", reason: "parked.dev can't receive email" });
    expect(await verifyEmail("jane@mailinator.com")).toMatchObject({ status: "invalid" });
    expect(await verifyEmail("jane doe@acme.dev")).toMatchObject({ status: "invalid", reason: "Bad syntax" });
    expect(contacted).toEqual([]);
  });

  it("without a mail record, the domain's own address takes the mail", async () => {
    dns.a.set("small.dev", ["203.0.113.7"]);
    await mailServer("small.dev", knows("jane@small.dev"));
    expect((await verifyEmail("jane@small.dev")).status).toBe("valid");
  });

  it.each([
    ["nobody by that name", "550 5.1.1 User unknown", "invalid"],
    ["nobody by that name, without a code", "550 No such recipient here", "invalid"],
    ["they block our network", "550 5.7.1 Blocked by Spamhaus", "unknown"],
    ["they refuse checks", "554 Access denied by policy", "unknown"],
    ["they ask us to come back later", "451 4.7.1 Greylisted, try again later", "unknown"],
  ])("%s", async (_, reply, status) => {
    dns.mx.set("acme.dev", ["mx.acme.dev"]);
    await mailServer("mx.acme.dev", (to) => (to === "jane@acme.dev" ? reply : "550 5.1.1 User unknown"));
    expect((await verifyEmail("jane@acme.dev")).status).toBe(status);
  });

  it("a server that says yes to everybody proves nothing", async () => {
    dns.mx.set("acme.dev", ["mx.acme.dev"]);
    await mailServer("mx.acme.dev", () => "250 OK");
    expect((await verifyEmail("jane@acme.dev")).status).toBe("catch_all");
    // ...and neither does one that won't say what it does with a made-up name
    dns.mx.set("shy.dev", ["mx.shy.dev"]);
    await mailServer("mx.shy.dev", (to) => (to === "jane@shy.dev" ? "250 OK" : "450 later"));
    expect((await verifyEmail("jane@shy.dev")).status).toBe("unknown");
  });

  it("asks the second server when the first is down, and gives up on one that never answers", async () => {
    dns.mx.set("acme.dev", ["mx1.acme.dev", "mx2.acme.dev"]);
    await mailServer("mx2.acme.dev", knows("jane@acme.dev"));
    expect((await verifyEmail("jane@acme.dev")).status).toBe("valid");
    expect(contacted).toEqual(["mx1.acme.dev", "mx2.acme.dev"]);
    const silent = net.createServer((s) => s.on("error", () => undefined));
    await new Promise<void>((ok) => silent.listen(0, "127.0.0.1", ok));
    servers.push(silent);
    ports.set("mx.silent.dev", (silent.address() as net.AddressInfo).port);
    expect(await smtpProbe("mx.silent.dev", ["a@silent.dev"], 60)).toMatchObject({ codes: [], error: "timeout" });
  });

  it("a connection that reaches no mail server at all says so, and nobody waits for it again within the hour", async () => {
    for (const d of ["acme.dev", "shy.dev"]) dns.mx.set(d, [`mx.${d}`]);
    const both = await Promise.all([verifyEmail("jane@acme.dev"), verifyEmail("jane@shy.dev")]);
    for (const r of both) expect(r).toMatchObject({ status: "unknown", blocked: true, reason: "Miso's server can't ask other mail servers, so this address couldn't be checked" });
    const asked = contacted.length;
    expect(contacted.filter((h) => h === "gmail-smtp-in.l.google.com")).toHaveLength(1); // one question for both
    Object.assign(config, { MISO_EDITION: "local" });
    try {
      expect(await verifyEmail("joe@acme.dev")).toMatchObject({ status: "unknown", blocked: true, reason: expect.stringContaining("Your internet connection doesn't let Miso") });
    } finally {
      Object.assign(config, { MISO_EDITION: "cloud" });
    }
    expect(contacted).toHaveLength(asked);
    // One server that's down says nothing about the connection
    forgetMailHosts();
    await mailServer("gmail-smtp-in.l.google.com", () => "250 OK");
    const down = await verifyEmail("jane@acme.dev");
    expect([down.status, down.blocked]).toEqual(["unknown", undefined]);
    await mailServer("mx.acme.dev", knows("jane@acme.dev"));
    expect((await verifyEmail("jane@acme.dev")).status).toBe("valid");
  });

  it("never lets somebody's DNS send us into our own network", async () => {
    dns.mx.set("evil.dev", ["127.0.0.1"]);
    expect((await verifyEmail("jane@evil.dev")).status).toBe("unknown");
    expect(contacted).toEqual([]);
    expect(await smtpProbe("localhost", ["a@b.co"], 1000, 2525)).toMatchObject({ codes: [], error: expect.stringMatching(/internal address/) });
  });

  it("doesn't claim to know Gmail addresses, and tells a shared inbox from a person", async () => {
    dns.mx.set("gmail.com", ["gmail-smtp-in.l.google.com"]);
    expect((await verifyEmail("jane.doe@gmail.com")).status).toBe("unknown");
    expect(contacted).toEqual([]);
    dns.mx.set("acme.dev", ["mx.acme.dev"]);
    await mailServer("mx.acme.dev", knows("jobs@acme.dev"));
    expect((await verifyEmail("jobs@acme.dev")).status).toBe("risky");
  });
});

describe("is the domain set up to send?", () => {
  const google = () => {
    dns.mx.set("asha.dev", ["aspmx.l.google.com"]);
    dns.txt.set("asha.dev", ["google-site-verification=abc", "v=spf1 include:_spf.google.com ~all"]);
    dns.txt.set("_dmarc.asha.dev", ["v=DMARC1; p=quarantine"]);
    dns.txt.set("google._domainkey.asha.dev", ["v=DKIM1; k=rsa; p=MIIBIjANBgkq"]);
  };

  it("passes a domain with everything in place", async () => {
    google();
    expect(await checkDomain("asha.dev")).toMatchObject({ score: 100, spf: { ok: true, issues: [] }, dkim: { ok: true, selectors: ["google"], issues: [] }, dmarc: { ok: true, policy: "quarantine" }, guides: [] });
  });

  it("a lookup that fails is an error to try again, never 'you have no record'", async () => {
    google();
    dns.txt.set("asha.dev", "ESERVFAIL");
    await expect(checkDomain("asha.dev")).rejects.toMatchObject({ status: 503, message: expect.stringContaining("asha.dev just now") });
    google();
    dns.txt.set("_dmarc.asha.dev", "ETIMEOUT");
    await expect(checkDomain("asha.dev")).rejects.toMatchObject({ status: 503 });
    google();
    forgetMailHosts(); // the good answer from before is remembered for an hour
    dns.mx.set("asha.dev", "ESERVFAIL");
    await expect(checkDomain("asha.dev")).rejects.toMatchObject({ status: 503 });
  });

  it("finds a provider behind somebody else's record, and counts the lookups on the way", async () => {
    google();
    dns.txt.set("asha.dev", ["v=spf1 mx redirect=_spf.asha.dev"]);
    dns.txt.set("_spf.asha.dev", ["v=spf1 include:_spf.google.com include:mail.asha.dev -all"]);
    expect((await checkDomain("asha.dev")).spf).toMatchObject({ ok: true, issues: [] });
    dns.txt.set("mail.asha.dev", ["v=spf1 include:_spf.asha.dev a mx a:a.asha.dev a:b.asha.dev a:c.asha.dev exists:d.asha.dev ptr -all"]); // leads back to where it came from
    expect((await checkDomain("asha.dev")).spf.issues).toEqual(["SPF needs 12 DNS lookups (max 10)"]);
  });

  it("says what's missing, and that a DKIM name it doesn't know can be fine", async () => {
    dns.mx.set("asha.dev", ["asha-dev.mail.protection.outlook.com"]);
    dns.txt.set("asha.dev", ["v=spf1 include:_spf.google.com all"]);
    dns.txt.set("selector1._domainkey.asha.dev", ["v=DKIM1; p="]); // withdrawn
    const c = await checkDomain("asha.dev");
    expect(c.spf.issues).toEqual(["SPF uses +all, which lets anyone send as you", "SPF doesn't include Microsoft (include:spf.protection.outlook.com)"]);
    expect(c.dkim).toMatchObject({ ok: false, selectors: [], issues: [expect.stringContaining("this can be fine")] });
    expect(c.dmarc).toMatchObject({ ok: false, record: null });
    expect(c.guides.map((g) => g.title)).toEqual(["Say who may send as you (SPF)", "Sign your emails (DKIM)", "Add a rule against fakes (DMARC)"]);
  });

  it("asks nothing about personal addresses", async () => {
    for (const d of ["gmail.com", "hotmail.co.uk", "outlook.in", "yahoo.co.in"]) expect(await checkDomain(d), d).toMatchObject({ hostedProvider: true, score: 100, guides: [] });
    expect(dns.asked).toEqual([]);
  });
});

describe("who works there?", () => {
  /** A company with a website, its mail server, and nobody known yet. */
  async function company(name: string, people: string[], o: { home?: string; team?: string } = {}) {
    const domain = `${name.toLowerCase()}.dev`;
    const [row] = await db.insert(schema.companies).values({ name, domain, website: `https://${domain}`, size: "startup", timezone: "Asia/Kolkata" }).onConflictDoNothing().returning();
    web.page(`https://${domain}/`, o.home ?? "<h1>Hello</h1>");
    if (o.team) web.page(`https://${domain}/team`, o.team);
    dns.mx.set(domain, [`mx.${domain}`]);
    await mailServer(`mx.${domain}`, knows(...people.map((p) => `${p}@${domain}`)));
    const user = await newUser(app);
    const find = async () => findPeople((await db.select().from(schema.companies).where(eq(schema.companies.id, row.id)))[0], { id: user.id, plan: "pro" });
    return { row, domain, user, find };
  }
  const byName = <T extends { name: string }>(list: T[]) => Object.fromEntries(list.map((c) => [c.name, c]));

  it("reads the team page, learns how addresses are built, and leaves out customers", async () => {
    const { domain, find, row } = await company("Orchardly", ["riya.kapoor", "arjun.das"], {
      team: `<h3>Riya Kapoor</h3><p>Co-founder &amp; CEO</p><a href="mailto:riya.kapoor@orchardly.dev">Write to Riya</a>
             <h3>Arjun Das</h3><p>Head of Engineering</p>
             <h2>What customers say</h2><h3>Mark Stone</h3><p>CTO at Globex</p>
             <a href="mailto:hello@orchardly.dev">Say hello</a>`,
    });
    const { contacts } = await find();
    const people = byName(contacts);
    expect(Object.keys(people).sort()).toEqual(["Arjun Das", "Riya Kapoor"]);
    expect(people["Riya Kapoor"]).toMatchObject({ role: "founder", email: `riya.kapoor@${domain}`, emailStatus: "valid", emailSource: "published", ownerUserId: null });
    expect(people["Arjun Das"]).toMatchObject({ email: `arjun.das@${domain}`, emailStatus: "valid", emailSource: "smtp" });
    expect((await db.select().from(schema.companies).where(eq(schema.companies.id, row.id)))[0].emailPattern).toBe("{first}.{last}");
  });

  it("GitHub: only people who still work there, only work addresses, and no made-up titles", async () => {
    const { domain, find } = await company("Forgewell", ["neha", "zane"], { home: '<a href="https://github.com/forgewell">GitHub</a>' });
    const api = "https://api.github.com";
    web.page(`${api}/orgs/forgewell/public_members?per_page=30`, ["neha", "omar", "zane", "lee"].map((login) => ({ login, html_url: `https://github.com/${login}` })));
    web.page(`${api}/users/neha`, { name: "Neha Rao", company: "@forgewell", bio: "CTO and gardener", email: "neha.private@gmail.com" });
    web.page(`${api}/users/omar`, { name: "Omar Aziz", company: "@vercel, ex @forgewell", bio: "Engineer" });
    web.page(`${api}/users/zane`, { name: "Zane Hall", company: null, bio: "I like birds" });
    web.page(`${api}/users/lee`, { name: "lee" }); // no last name: nobody to write to
    web.page(`${api}/orgs/forgewell/repos?per_page=10&sort=pushed`, [{ name: "site", fork: false }, { name: "react", fork: true }]);
    web.page(`${api}/repos/forgewell/site/commits?per_page=50`, [{ commit: { author: { name: "Neha Rao", email: `neha@${domain}` } } }, { commit: { author: { name: "Bot", email: `bot@${domain}` } } }]);
    const people = byName((await find()).contacts);
    expect(Object.keys(people).sort()).toEqual(["Neha Rao", "Zane Hall"]);
    expect(people["Neha Rao"]).toMatchObject({ title: "CTO", email: `neha@${domain}`, emailStatus: "valid" });
    expect(people["Zane Hall"]).toMatchObject({ title: null, role: "engineer", email: `zane@${domain}` });
  });

  it("an address from a job post goes to the person it names, never to a department", async () => {
    const { domain, find, row } = await company("Pebbleworks", ["dana", "hiring"]);
    await db.insert(schema.jobs).values({ companyId: row.id, companyName: "Pebbleworks", title: "Engineer", description: `Questions? Write to Dana Whitfield (dana@pebbleworks.dev). Hiring Team (hiring@pebbleworks.dev) reads every application.`, source: "manual", url: "https://pebbleworks.dev/jobs/1", dedupeKey: "pebbleworks-1" });
    const { contacts } = await find();
    expect(contacts.map((c) => [c.name, c.email])).toEqual([["Dana Whitfield", `dana@${domain}`]]);
  });

  it("somebody named in a post that one user pasted goes on that user's list only", async () => {
    const { domain, find, row, user } = await company("Kettleworks", ["dana"]);
    const other = await newUser(app);
    const paste = (u: { agent: typeof user.agent }, text: string) => u.agent.post("/api/jobs/import").send({ title: "Engineer", company: "Kettleworks", companyWebsite: domain, url: `https://${domain}/jobs/1`, description: text }).expect(201);
    await paste(user, `Questions? Write to Dana Whitfield (dana@${domain}).`);
    await paste(other, `Questions? Write to Mallory Fake (mallory@${domain}).`);
    const { contacts } = await find();
    expect(contacts).toMatchObject([{ name: "Dana Whitfield", email: `dana@${domain}`, emailStatus: "valid", ownerUserId: user.id }]);
    expect(contacts).toHaveLength(1);
    expect((await find()).contacts).toHaveLength(1); // looking again doesn't add her twice
    expect((await other.agent.get(`/api/companies/${row.id}`)).body.contacts).toEqual([]);
  });

  it("what's confirmed is never swapped for a guess, and a guess that was wrong isn't tried twice", async () => {
    const { domain, find, row } = await company("Lanternly", [], { team: "<h3>Riya Kapoor</h3><p>CEO</p><h3>Kabir Shah</h3><p>CTO</p>" });
    await colleague(row.id, { name: "Riya Kapoor", email: `riya.k@${domain}`, emailStatus: "valid", emailSource: "smtp", emailConfidence: 97 });
    const first = byName((await find()).contacts);
    expect(first["Riya Kapoor"].email).toBe(`riya.k@${domain}`);
    // Three guesses, three times "nobody by that name": we have no address to offer, and say so
    expect(first["Kabir Shah"]).toMatchObject({ emailStatus: expect.stringMatching(/invalid|unknown/) });
    const refused = first["Kabir Shah"].emailCandidates.filter((c) => c.status === "invalid").map((c) => c.email);
    expect(refused).toHaveLength(3);
    contacted.length = 0;
    const second = byName((await find()).contacts);
    expect(second["Riya Kapoor"].email).toBe(`riya.k@${domain}`);
    expect(refused).not.toContain(second["Kabir Shah"].email);
    expect(second["Kabir Shah"].emailStatus).not.toBe("valid");
  });

  it("an address that turns up later replaces a guess", async () => {
    const { domain, find } = await company("Harborly", [], { team: "<h3>Kabir Shah</h3><p>CTO</p>" });
    await mailServer(`mx.${domain}`, () => "250 OK"); // says yes to everybody, so the usual pattern is only a guess
    expect(byName((await find()).contacts)["Kabir Shah"]).toMatchObject({ emailStatus: "catch_all", emailSource: "guess" });
    web.page(`https://${domain}/team`, '<h3>Kabir Shah</h3><p>CTO</p><a href="mailto:kabir.shah@harborly.dev">Mail</a>');
    expect(byName((await find()).contacts)["Kabir Shah"]).toMatchObject({ email: `kabir.shah@${domain}`, emailSource: "published" });
  });

  it("without address checks left it says so, and the addresses count as guesses", async () => {
    const { find, user, row } = await company("Quillbase", ["riya"], { team: "<h3>Riya Kapoor</h3><p>CEO</p>" });
    await db.insert(schema.usageCounters).values({ userId: user.id, period: new Date().toISOString().slice(0, 7), metric: "verifications", count: 100_000 });
    const { contacts, note } = await find();
    expect(note).toMatch(/used all your address checks/);
    expect(contacts[0]).toMatchObject({ name: "Riya Kapoor", emailStatus: "unknown", emailSource: "guess", companyId: row.id });
    expect(contacted).toEqual([]);
  });

  it("two people with the same first name keep their own addresses", async () => {
    const { domain, find } = await company("Twinpeak", ["asha.rao", "asha.sen"], { team: "<h3>Asha Rao</h3><p>CEO</p><h3>Asha Sen</h3><p>CTO</p>" });
    const people = byName((await find()).contacts);
    expect([people["Asha Rao"].email, people["Asha Sen"].email]).toEqual([`asha.rao@${domain}`, `asha.sen@${domain}`]);
    // The first address showed how they're built, so the second one was right straight away
    expect(contacted).toHaveLength(3);
  });
});

it("somebody typed in with a wrong address is told so before anything is sent", async () => {
  const { companyId, company: c } = await person();
  dns.mx.set(c.domain!, ["mx.typo.dev"]);
  await mailServer("mx.typo.dev", knows());
  const user = await newUser(app);
  const res = await user.agent.post(`/api/companies/${companyId}/contacts`).send({ name: "Tara Sen", email: `tara@${c.domain}` });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  expect(res.body.contact).toMatchObject({ email: `tara@${c.domain}`, emailStatus: "invalid" });
});
