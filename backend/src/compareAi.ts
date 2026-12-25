/**
 * The same emails from every AI that has a key in backend/.env, next to each other, with what each one cost.
 *
 *   pnpm ai:compare                                   the recommended model of each company
 *   pnpm ai:compare claude:claude-haiku-5-5 openai    these ones
 *
 * The people, companies and jobs are made up. It costs a few cents and writes ai-comparison.html.
 */
import { writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { AI_COMPANIES, AI_PROVIDERS, checkFacts, checkSpam, priceOf, type AiProvider } from "shared";
import { config } from "./config";
import { AiError, ask, withoutBlanks, type Connection } from "./lib/ai";
import { emailQuestion, type LoadedContext } from "./services/writer";
import { escapeHtml } from "./services/mail/mime";

const KEYS: Record<AiProvider, string | undefined> = { claude: config.ANTHROPIC_API_KEY, openai: config.OPENAI_API_KEY, gemini: config.GEMINI_API_KEY };

// ---------------------------------------------------------------- What they write about
const kiran: LoadedContext["sender"] = {
  name: "Kiran Rao",
  headline: "Frontend developer, final-year student",
  skills: ["TypeScript", "React", "Next.js", "Tailwind CSS", "Node.js", "PostgreSQL"],
  projects: [
    { name: "PayLite", description: "Checkout page builder for small shops. 40 shops in my town use it, and it takes card and UPI payments.", technologies: ["Next.js", "TypeScript", "Stripe"], url: "https://paylite.example.com" },
    { name: "Notebound", description: "Study notes that sync between phone and laptop, also without internet.", technologies: ["React", "IndexedDB"] },
  ],
  experience: [{ company: "Lumen Labs", title: "Frontend intern", start: "2026-05", end: "2026-07", description: "Rebuilt the onboarding screens and cut their load time from 4.1 to 1.6 seconds." }],
  education: [{ institution: "VIT Vellore", degree: "B.Tech, Computer Science", end: "2027" }],
  yearsExperience: 0,
  links: { github: "https://github.com/example-kiran" },
  experienceLevel: "fresher",
  targetRoles: ["frontend"],
};
const maya: LoadedContext["sender"] = {
  name: "Maya Lindqvist",
  headline: "Backend engineer, payments and data",
  skills: ["Go", "Kafka", "PostgreSQL", "Kubernetes", "AWS"],
  projects: [{ name: "Ledgerline", description: "Open-source double-entry ledger that reconciles bank files.", technologies: ["Go", "PostgreSQL"], url: "https://ledgerline.example.com" }],
  experience: [{ company: "Norrpay", title: "Senior backend engineer", start: "2021-02", description: "Owns the payout service: 1.2 million payouts a month. Led the move from nightly batches to a Kafka pipeline." }],
  education: [{ institution: "KTH Stockholm", degree: "MSc, Computer Science", end: "2018" }],
  yearsExperience: 8,
  links: {},
  experienceLevel: "experienced",
  targetRoles: ["backend"],
};
const FRONTEND = "We're a team of nine and we need a frontend intern for six months, on site in Bengaluru. You'll work on our merchant dashboard in React and TypeScript, next to a designer and two engineers. You've built something real that people use, you care about loading times, and you can explain your choices. Stipend of ₹40,000 a month.";
const BACKEND = "As a Staff Engineer (m/f/d) you'll own how money moves through Tallywise: payouts, refunds and the ledger behind them. Our services are in Go on Kubernetes. You've run systems where a lost message is lost money, and you like writing things down. Remote in Europe.";

export const CASES: { name: string; ctx: LoadedContext }[] = [
  {
    name: "A student writes to a founder about an internship",
    ctx: { sender: kiran, recipient: { name: "Riya Kapoor", firstName: "Riya", title: "Co-founder and CTO", role: "founder", recentPosts: [{ title: "Why our merchants hate slow dashboards" }] }, company: { name: "ShopSmart", product: "A dashboard where small shops see their sales, stock and payments", industry: "Retail software", techStack: ["React", "TypeScript"], recentNews: [{ title: "ShopSmart raises $3M to bring small shops online" }] }, job: { title: "Frontend Engineer Intern (6 months) - Bengaluru [IN-204]", description: FRONTEND }, tone: "casual", step: 0 },
  },
  {
    name: "An experienced engineer writes to a CTO",
    ctx: { sender: maya, recipient: { name: "Dr. Jonas Weber", firstName: "Jonas", title: "CTO", role: "cto", recentPosts: [] }, company: { name: "Tallywise", product: "Accounting that closes itself every night", industry: "Fintech", techStack: ["Go", "Kubernetes"], recentNews: [] }, job: { title: "Staff Engineer (m/f/d), Payments", description: BACKEND }, tone: "formal", step: 0 },
  },
  {
    name: "Nothing is advertised, so it's a question to a recruiter",
    ctx: { sender: kiran, recipient: { name: "Sam Ortega", firstName: "Sam", title: "Talent partner", role: "recruiter", recentPosts: [] }, company: { name: "Fernwood Robotics", product: "Robots that weed vegetable fields without chemicals", industry: "Agriculture", techStack: [], recentNews: [] }, tone: "casual", step: 0 },
  },
  {
    name: "A first follow-up, three days later",
    ctx: { sender: maya, recipient: { name: "Dr. Jonas Weber", firstName: "Jonas", title: "CTO", role: "cto", recentPosts: [] }, company: { name: "Tallywise", product: "Accounting that closes itself every night", industry: "Fintech", techStack: ["Go", "Kubernetes"], recentNews: [] }, job: { title: "Staff Engineer (m/f/d), Payments", description: BACKEND }, tone: "formal", step: 1, previous: { subject: "Payouts at Tallywise", body: "Hello Jonas,\n\nTallywise closes the books every night, and I own a payout service that has to be right every night too: 1.2 million payouts a month at Norrpay.\n\nCould we talk for 15 minutes about the Staff Engineer role?\n\nMaya Lindqvist" } },
  },
];

// ---------------------------------------------------------------- Asking
export interface Answer {
  subject: string;
  body: string;
  words: number;
  /** Sentences that say something neither the resume nor a page backs up. Miso takes these out before anybody sees them. */
  madeUp: string[];
  spam: string;
  usd: number;
  seconds: number;
  /** Instead of an email. */
  failed?: string;
}

export async function compare(to: Connection, ctx: LoadedContext): Promise<Answer> {
  const start = Date.now();
  const nothing = { subject: "", body: "", words: 0, madeUp: [], spam: "", usd: 0, seconds: 0 };
  try {
    const q = emailQuestion(ctx);
    const { text, why, tokens } = await ask(to, { ...q, effort: q.effort ?? "low", maxTokens: 16_000 });
    const price = priceOf(to.provider, to.model);
    const [usd, seconds] = [(tokens.input * price.input + tokens.output * price.output) / 1e6, (Date.now() - start) / 1000];
    if (text === null) return { ...nothing, usd, seconds, failed: why ?? "No usable answer" };
    const { subjects, body } = q.schema.parse(withoutBlanks(q.schema, JSON.parse(text)));
    const subject = ctx.previous ? `Re: ${ctx.previous.subject}` : (subjects[0] ?? "");
    return { subject, body, words: body.split(/\s+/).filter(Boolean).length, madeUp: checkFacts(body, ctx).flatMap((e) => (e.status === "not_found" ? [e.sentence] : [])), spam: checkSpam(subject, body).level, usd, seconds };
  } catch (e) {
    return { ...nothing, seconds: (Date.now() - start) / 1000, failed: e instanceof AiError ? e.advice : String(e) };
  }
}

const cents = (usd: number) => (usd < 0.0005 ? "under 0.05¢" : `${(usd * 100).toFixed(usd < 0.01 ? 2 : 1)}¢`);

export function page(ais: Connection[], rows: { name: string; answers: Answer[] }[]): string {
  const h = escapeHtml;
  const cell = (a: Answer) => {
    if (a.failed) return `<td><p class="bad">${h(a.failed)}</p></td>`;
    const doubts = a.madeUp.length ? `<p class="bad">No source for: ${a.madeUp.map((s) => `“${h(s)}”`).join(" ")}</p>` : "";
    return `<td><h3>${h(a.subject)}</h3><p class="mail">${h(a.body)}</p>${doubts}<p class="about">${a.words} words · spam risk ${h(a.spam)} · ${cents(a.usd)} · ${a.seconds.toFixed(1)} s</p></td>`;
  };
  const total = (i: number) => cents(rows.reduce((sum, r) => sum + r.answers[i].usd, 0) / rows.length);
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Miso: the same emails from ${ais.length} AIs</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:32px;background:#fff;color:#1a1a1a}table{border-collapse:collapse;width:100%;table-layout:fixed}td,th{border:1px solid #ddd;padding:14px;vertical-align:top;text-align:left}h2{font-size:17px;margin:32px 0 8px}h3{font-size:14px;margin:0 0 8px}.mail{white-space:pre-wrap;margin:0}.about{color:#666;font-size:12.5px;margin:12px 0 0}.bad{color:#a01c1c;font-size:13px}</style>
<h1>The same emails from ${ais.length} AIs</h1><p>Made-up people and companies. An email's cost here is for writing it; Miso's check of every sentence comes on top.</p>
${rows.map((r) => `<h2>${h(r.name)}</h2><table><tr>${ais.map((a, i) => `<th>${h(AI_COMPANIES[a.provider].label)} <small>${h(a.model)}, ${total(i)} an email</small></th>`).join("")}</tr><tr>${r.answers.map(cell).join("")}</tr></table>`).join("\n")}</html>`;
}

async function main(wanted: string[]) {
  const picked = wanted.length ? wanted.map((w) => w.split(":") as [AiProvider, string?]) : AI_PROVIDERS.filter((p) => KEYS[p]).map((p): [AiProvider, string?] => [p]);
  const ais = picked.flatMap(([provider, model]): Connection[] => {
    if (!AI_PROVIDERS.includes(provider)) throw new Error(`I don't know "${provider}". Use ${AI_PROVIDERS.join(", ")}, with a model behind a colon if you like.`);
    const key = KEYS[provider];
    if (!key) throw new Error(`There's no key for ${AI_COMPANIES[provider].label} in backend/.env.`);
    return [{ provider, key, model: model ?? AI_COMPANIES[provider].recommended }];
  });
  if (!ais.length) throw new Error("Put at least one of ANTHROPIC_API_KEY, OPENAI_API_KEY and GEMINI_API_KEY into backend/.env first.");
  console.log(`Asking ${ais.map((a) => a.model).join(", ")} for ${CASES.length} emails each…`);
  const rows = await Promise.all(CASES.map(async (c) => ({ name: c.name, answers: await Promise.all(ais.map((a) => compare(a, c.ctx))) })));
  ais.forEach((a, i) => {
    const all = rows.map((r) => r.answers[i]);
    const wrote = all.filter((x) => !x.failed);
    console.log(`${a.model}: ${wrote.length} of ${all.length} written, ${cents(all.reduce((s, x) => s + x.usd, 0) / all.length)} each, ${(all.reduce((s, x) => s + x.seconds, 0) / all.length).toFixed(1)} s each, ${all.reduce((s, x) => s + x.madeUp.length, 0)} sentences without a source${all.find((x) => x.failed) ? `. ${all.find((x) => x.failed)!.failed}` : ""}`);
  });
  const file = fileURLToPath(new URL("../../ai-comparison.html", import.meta.url));
  await writeFile(file, page(ais, rows));
  console.log(`Side by side: ${file}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    () => process.exit(0),
    (e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    },
  );
}
