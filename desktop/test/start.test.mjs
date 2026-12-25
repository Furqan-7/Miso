// Starts what build.mjs made, the way people will: node --test desktop/test/
// With MISO_PROGRAM and MISO_PARTS it's the program and the parts of a finished installer instead.
import assert from "node:assert/strict";
import { fork, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";

const PROGRAM = process.env.MISO_PROGRAM;
const RUN = path.join(import.meta.dirname, "..", "app", "run.mjs");
// A name with a space, an accent and letters that many Windows computers have no character set for
const home = path.join(mkdtempSync(path.join(tmpdir(), "miso ")), "Zoë 李's Miso");
const running = new Set();
afterEach(() => running.forEach((p) => p.kill("SIGKILL"))); // of a test that broke off

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, seconds = 30) {
  for (const end = Date.now() + seconds * 1000; ; await sleep(100)) {
    const it = await Promise.resolve().then(what).catch(() => null);
    if (it) return it;
    if (Date.now() > end) throw new Error(`Waited too long for ${what}`);
  }
}
const settings = () => JSON.parse(readFileSync(path.join(home, "settings.json"), "utf8"));
const answers = (url) => fetch(url, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);

/** Starts Miso and waits for its link, or for the reason why there's none. */
async function start() {
  const p = fork(RUN, { stdio: ["ignore", "pipe", "pipe", "ipc"], env: { ...process.env, MISO_HOME: home, ...(PROGRAM ? { ELECTRON_RUN_AS_NODE: "1" } : {}) }, ...(PROGRAM ? { execPath: PROGRAM } : {}) });
  running.add(p);
  let said = "";
  for (const s of [p.stdout, p.stderr]) s.on("data", (d) => (said += d));
  const ended = new Promise((r) => p.once("exit", (code) => (running.delete(p), r(code))));
  await until(() => /Chrome extension: /.test(said) || p.exitCode !== null, 180);
  const link = /http:\/\/localhost:(\d+)\/open#(\S+)/.exec(said);
  return { p, said: () => said, ended, url: link && `http://localhost:${link[1]}`, code: link?.[2] };
}
async function stop(m) {
  m.p.send({ type: "stop" });
  assert.equal(await m.ended, 0, m.said());
}

/** A resume of one page, as small as a PDF can be. */
function pdf(lines) {
  const text = `BT /F1 11 Tf 50 780 Td 14 TL ${lines.map((l) => `(${l}) Tj T*`).join(" ")} ET`;
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>", `<< /Length ${text.length} >>\nstream\n${text}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let out = "%PDF-1.4\n";
  const at = objects.map((o, i) => {
    const where = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return where;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([out], { type: "application/pdf" });
}

let cookie = "";
const call = (m, where, o = {}) => fetch(`${m.url}/backend${where}`, { ...o, headers: { cookie, origin: m.url, ...(typeof o.body === "string" ? { "content-type": "application/json" } : {}), ...o.headers } });

test("the first start makes everything, and one link signs in once", async () => {
  const m = await start();
  assert.ok(m.url, m.said());
  assert.deepEqual([(await (await fetch(`${m.url}/api/health`)).json()).edition, m.url], ["local", "http://localhost:6476"]);
  // The pages come from the same address, with their styles and scripts
  const page = await (await fetch(`${m.url}/open`)).text();
  const files = [...page.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)].map((x) => x[1]);
  assert.ok(files.length > 3);
  for (const f of files) assert.ok(await answers(`${m.url}${f}`), f);
  for (const where of ["/onboarding", "/dashboard", "/jobs", "/jobs/x", "/companies/x", "/campaigns", "/campaigns/new", "/campaigns/x", "/outreach", "/inbox", "/tracker", "/network", "/settings", "/terms", "/privacy"]) assert.ok(await answers(`${m.url}${where}`), where);
  assert.equal((await fetch(`${m.url}/p/x`)).status, 404); // public pages are only online
  const signIn = () => call(m, "/auth/open", { method: "POST", body: JSON.stringify({ code: m.code }) });
  const first = await signIn();
  assert.equal(first.status, 200, await first.clone().text());
  cookie = first.headers.getSetCookie()[0].split(";")[0];
  assert.equal((await signIn()).status, 400);
  // Reading a resume needs its own process, the fonts and the folder for files
  const form = new FormData();
  form.append("file", pdf(["Asha Verma", "asha@example.com", "SKILLS", "TypeScript, React, PostgreSQL", "PROJECTS", "ShopSmart - a price tracker used by 400 students, built with React and Node.js"]), "resume.pdf");
  const read = await call(m, "/profile/resume", { method: "POST", body: form });
  assert.equal(read.status, 200, await read.clone().text());
  assert.match(JSON.stringify(await read.json()), /TypeScript/);
  // Writing a PDF needs the fonts: a page for a company, and a resume for one job
  const json = async (where, body, method = "POST") => {
    const res = await call(m, where, { method, body: JSON.stringify(body) });
    assert.ok(res.ok, `${where} ${res.status} ${await res.clone().text()}`);
    return res.json();
  };
  const isPdf = async (where) => assert.equal(Buffer.from(await (await call(m, where)).arrayBuffer()).subarray(0, 5).toString(), "%PDF-", where);
  const { company } = await json("/companies", { name: "Tinker Labs" });
  const { page: idea } = await json("/proof", { companyId: company.id, kind: "idea", notes: "A reminder before a trial ends" });
  await isPdf(`/proof/${idea.id}/page.pdf`);
  const { jobs } = await json("/jobs/import", { title: "Frontend Engineer", company: "Tinker Labs", url: "https://tinkerlabs.example/jobs/1", description: "We need somebody who knows React and TypeScript." });
  await json(`/jobs/${jobs[0].id}/resume`, {});
  await isPdf(`/jobs/${jobs[0].id}/resume.pdf`);
  // Chrome finds the extension, and the extension finds this Miso
  assert.match(readFileSync(path.join(home, "Chrome extension", "config.js"), "utf8"), /"http:\/\/localhost:6476"/);
  // A second one doesn't touch the first one's data
  const second = await start();
  assert.equal(await second.ended, 1);
  assert.match(second.said(), /already running/);
  assert.ok(await answers(`${m.url}/api/health`));
  await stop(m);
  assert.equal(await answers(`${m.url}/api/health`), false);
  assert.equal(existsSync(path.join(home, "database", "postmaster.pid")), false);
});

test("the next start has the same data, even after the power went off", async () => {
  const m = await start();
  assert.match(JSON.stringify(await (await call(m, "/profile")).json()), /TypeScript/);
  m.p.kill("SIGKILL");
  await m.ended;
  await until(async () => !(await answers(`${m.url}/api/health`)), 20); // its server doesn't stay behind
  const again = await start();
  assert.ok(again.url, again.said());
  assert.equal((await call(again, "/profile")).status, 200);
  await stop(again);
});

test("another program has the port: Miso takes the next one, and says so", async () => {
  const other = createServer().listen(6476, "127.0.0.1");
  await new Promise((r) => other.once("listening", r));
  const m = await start();
  other.close();
  assert.equal(m.url, "http://localhost:6477", m.said());
  assert.match(m.said(), /at http:\/\/localhost:6477 now/);
  assert.match(readFileSync(path.join(home, "Chrome extension", "config.js"), "utf8"), /6477/);
  await stop(m);
});

test("a new version keeps a copy of the data first", async () => {
  const s = settings();
  writeFileSync(path.join(home, "settings.json"), JSON.stringify({ ...s, version: "0.0.1" }));
  const m = await start();
  assert.ok(m.url, m.said());
  await stop(m);
  assert.equal(readFileSync(path.join(home, "backup", "VERSION"), "utf8").trim(), "0.0.1");
  assert.ok(existsSync(path.join(home, "backup", "database", "PG_VERSION")));
  assert.notEqual(settings().version, "0.0.1");
});

test("without its keys it stops and says so, and makes no new ones", async () => {
  const file = path.join(home, "settings.json");
  const kept = readFileSync(file, "utf8");
  writeFileSync(file, "{ damaged");
  const m = await start();
  assert.equal(await m.ended, 1);
  assert.match(m.said(), /damaged/);
  assert.equal(readFileSync(file, "utf8"), "{ damaged");
  writeFileSync(file, kept);
  const well = await start();
  assert.ok(well.url, well.said());
  await stop(well);
});

/** The window itself, when there's an installer to try. */
test("the program with its icon starts and stops", { skip: !process.env.MISO_WINDOW }, async () => {
  const go = (arg) => spawn(process.env.MISO_WINDOW, [arg, ...(process.env.MISO_ARGS?.split(" ") ?? [])], { stdio: "ignore", env: { ...process.env, MISO_HOME: home } });
  const p = go("--hidden");
  running.add(p);
  const { port } = settings();
  await until(() => answers(`http://localhost:${port}/api/health`), 120);
  await until(() => /Miso is running/.test(readFileSync(path.join(home, "logs", "window.log"), "utf8")), 60);
  const ended = new Promise((r) => p.once("exit", r));
  go("--quit");
  await ended;
  running.delete(p);
  assert.equal(await answers(`http://localhost:${port}/api/health`), false);
  assert.equal(existsSync(path.join(home, "database", "postmaster.pid")), false);
});
