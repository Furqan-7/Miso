import { readFileSync } from "node:fs";
import path from "node:path";
import { pool } from "db";
import { runMigrations } from "db/migrate";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Upgrades a database that already holds data from the previous version.
 * Everything happens in one transaction that is rolled back, so the test database stays as it was.
 */
const folder = path.resolve(import.meta.dirname, "../../db/migrations");
const journal = JSON.parse(readFileSync(path.join(folder, "meta/_journal.json"), "utf8")) as { entries: { idx: number; tag: string }[] };
const statements = (tag: string) =>
  readFileSync(path.join(folder, `${tag}.sql`), "utf8")
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean);

let client: pg.PoolClient;
const all = async (sql: string, args: unknown[] = []) => (await client.query(sql, args)).rows;
const one = async (sql: string, args: unknown[] = []) => (await all(sql, args))[0];
const insert = async (table: string, row: Record<string, unknown>) => {
  const keys = Object.keys(row);
  return one(`insert into ${table} (${keys.join(",")}) values (${keys.map((_, i) => `$${i + 1}`).join(",")}) returning *`, Object.values(row));
};
const apply = async (tag: string) => {
  for (const s of statements(tag)) await client.query(s);
};

beforeAll(async () => {
  client = await pool.connect();
  await client.query("begin");
  await client.query("alter schema public rename to public_now");
  await client.query("create schema public");
  for (const e of journal.entries.filter((x) => x.idx < 2)) await apply(e.tag);
});

afterAll(async () => {
  await client.query("rollback");
  client.release();
});

describe("upgrading a database with data in it", () => {
  it("keeps every email, merges doubles and fills in the new columns", async () => {
    const user = await insert("users", { email: "u@x.dev", password_hash: "h", name: "U" });
    const other = await insert("users", { email: "o@x.dev", password_hash: "h", name: "O" });
    const org = await insert("organizations", { name: "College", invite_code: "c1" });
    const co = await insert("companies", { name: "Acme", domain: "acme.io" });
    const typed = await insert("contacts", { company_id: co.id, name: "Typed In", email: "Typed@Acme.io", source: "manual", created_by_user_id: user.id });
    const found = await insert("contacts", { company_id: co.id, name: "Found Person", email: "found@acme.io", source: "website", created_by_user_id: other.id, email_status: "valid", verified_at: new Date() });
    const boxOld = await insert("email_accounts", { user_id: user.id, provider: "gmail", email: "U@gmail.com", created_at: "2026-01-01" });
    const boxNew = await insert("email_accounts", { user_id: user.id, provider: "gmail", email: "u@gmail.com", created_at: "2026-02-01" });
    const outlook = await insert("email_accounts", { user_id: user.id, provider: "outlook", email: "u@outlook.com", sync_cursor: "sub-1" });
    const auto = await insert("campaigns", { user_id: user.id, name: "Auto", mode: "autopilot", sequence: "[]", send_window: JSON.stringify({ startHour: 9, endHour: 17, weekdaysOnly: true }), email_account_id: boxOld.id });
    const appEarly = await insert("applications", { user_id: user.id, company_id: co.id, role_title: "Engineer", stage: "emailed" });
    const appFar = await insert("applications", { user_id: user.id, company_id: co.id, role_title: "Engineer", stage: "interview" });
    const appOther = await insert("applications", { user_id: user.id, company_id: co.id, role_title: "Designer", stage: "found" });
    let n = 0;
    const msg = (m: Record<string, unknown>) => insert("messages", { user_id: user.id, to_email: "Found@acme.io", subject: "s", body: "b", tracking_id: `t${n++}`, contact_id: found.id, ...m });
    const first = await msg({ application_id: appEarly.id, body: "I wrote my idea down: https://miso.test/for/acme-x1Y_2-z. Worth a look?", status: "sent", sent_at: "2026-03-01", email_account_id: boxOld.id, campaign_id: auto.id });
    const followA = await msg({ application_id: appEarly.id, step: 1, status: "scheduled", created_at: "2026-03-01T01:00:00Z" });
    const followB = await msg({ application_id: appEarly.id, step: 1, status: "pending_approval", created_at: "2026-03-01T02:00:00Z" });
    const template = await msg({ application_id: appOther.id, status: "pending_approval", template_key: "fallback:casual:step0" });
    const own = await msg({ application_id: appFar.id, status: "scheduled", template_key: "manual:response" });
    const reply = await insert("replies", { user_id: user.id, message_id: first.id, application_id: appEarly.id, from_email: "found@acme.io", body: "hi", provider_message_id: "p1", handled: true });
    await insert("application_events", { application_id: appEarly.id, type: "note" });
    await insert("application_events", { application_id: appEarly.id, type: "reply", payload: JSON.stringify({ replyId: reply.id, category: "interested", summary: "They want to talk." }) });
    const job = (key: string, source: string) => insert("jobs", { source, url: `https://acme.io/${key}`, title: "Engineer", company_name: "Acme", dedupe_key: key });
    const [read, pasted, orphan] = [await job("read", "greenhouse"), await job("pasted", "linkedin"), await job("orphan", "manual")];
    await insert("job_matches", { user_id: other.id, job_id: pasted.id, score: 1, created_at: "2026-02-02" });
    await insert("job_matches", { user_id: user.id, job_id: pasted.id, score: 1, created_at: "2026-02-01" });
    await insert("job_matches", { user_id: user.id, job_id: read.id, score: 1 });
    await insert("suppressions", { user_id: user.id, email: "stop@acme.io", reason: "unsubscribe" });
    await insert("suppressions", { user_id: user.id, email: "bad@acme.io", reason: "bounce" });

    for (const e of journal.entries.filter((x) => x.idx >= 2 && x.idx < 6)) await apply(e.tag);
    // One posting under three titles, because the company changed it twice
    const titled = (title: string, created_at: string, closed_at: string | null = null) => insert("jobs", { source: "greenhouse", external_id: "gh:acme:7", url: "https://acme.io/7", title, company_name: "Acme", dedupe_key: `acme|${title}|`, created_at, closed_at });
    const titles = [await titled("Engineer I", "2026-01-01"), await titled("Engineer II", "2026-02-01"), await titled("Engineer III", "2026-03-01", "2026-03-05")];
    for (const e of journal.entries.filter((x) => x.idx >= 6)) await apply(e.tag);

    expect(await all("select id from messages")).toHaveLength(5);
    const get = (id: string) => one("select * from messages where id=$1", [id]);
    expect(await get(first.id)).toMatchObject({ kind: "cold", text_by: "ai", approved_by: "autopilot", to_email: "found@acme.io", email_account_id: boxNew.id, application_id: appFar.id });
    // What a text was needed for is known without it
    expect((await get(first.id)).proof_slug).toBe("acme-x1Y_2-z");
    expect(await one("select payload from application_events where type='reply'")).toEqual({ payload: { replyId: reply.id, category: "interested" } });
    expect((await one("select read_at from replies where id=$1", [reply.id])).read_at).not.toBeNull();
    expect(await get(followA.id)).toMatchObject({ kind: "followup", parent_id: first.id, status: "scheduled", approved_by: "user" });
    expect(await get(followB.id)).toMatchObject({ kind: "followup", status: "cancelled" });
    expect(await get(template.id)).toMatchObject({ kind: "cold", text_by: "template", approved_by: null });
    expect(await get(own.id)).toMatchObject({ kind: "reply", text_by: "user", approved_by: "user" });

    expect((await all("select id from email_accounts")).map((r) => r.id).sort()).toEqual([boxNew.id, outlook.id].sort());
    expect(await one("select * from email_accounts where id=$1", [outlook.id])).toMatchObject({ sync_cursor: null, subscription_expires_at: null });
    expect((await one("select email_account_id from campaigns")).email_account_id).toBe(boxNew.id);
    expect(await one("select * from replies where id=$1", [reply.id])).toMatchObject({ email_account_id: boxNew.id, application_id: appFar.id });

    expect((await all("select id from applications")).map((r) => r.id).sort()).toEqual([appFar.id, appOther.id].sort());
    expect((await one("select application_id from application_events")).application_id).toBe(appFar.id);

    expect(await one("select * from contacts where id=$1", [typed.id])).toMatchObject({ owner_user_id: user.id, email: "typed@acme.io", email_source: "guess" });
    expect(await one("select * from contacts where id=$1", [found.id])).toMatchObject({ owner_user_id: null, email_source: "smtp" });
    // A pasted job belongs to whoever had it first, and one that nobody has any more is closed
    expect(await one("select * from jobs where id=$1", [read.id])).toMatchObject({ added_by_user_id: null, closed_at: null });
    expect(await one("select * from jobs where id=$1", [pasted.id])).toMatchObject({ added_by_user_id: user.id, closed_at: null });
    const listed = await all("select user_id, status from job_matches where job_id=$1", [pasted.id]);
    expect(Object.fromEntries(listed.map((m) => [m.user_id, m.status]))).toEqual({ [user.id]: "new", [other.id]: "dismissed" });
    expect(await one("select * from jobs where id=$1", [orphan.id])).toMatchObject({ added_by_user_id: null, closed_at: expect.any(Date) });
    // The newest of them that's open is the posting, the others are closed
    const now: unknown[] = [];
    for (const t of titles) now.push(await one("select external_id, closed_at is null as open from jobs where id=$1", [t.id]));
    expect(now).toEqual([{ external_id: null, open: false }, { external_id: "gh:acme:7", open: true }, { external_id: null, open: false }]);
    expect((await one("select approved_at from organizations where id=$1", [org.id])).approved_at).not.toBeNull();
    expect((await all("select email, scope from suppressions order by email")).map((s) => `${s.email}:${s.scope}`)).toEqual(["bad@acme.io:user", "stop@acme.io:platform"]);
  });
});

describe("starting the API and the worker together", () => {
  it("applies each migration once", async () => {
    await Promise.all([runMigrations(), runMigrations(), runMigrations()]);
    const { rows } = await pool.query("select count(*)::int as n from drizzle.__drizzle_migrations");
    expect(rows[0].n).toBe(journal.entries.length);
  });
});
