/**
 * TEMPORARY: the test login, for looking at the signed-in pages where no API runs. It is on only in Vercel's
 * previews of a branch or with DEMO_LOGIN=1 (see next.config.ts), never on the live site by itself.
 * answers.json is what the real API answered for the seeded demo account. Nothing here is a real person's.
 */
import recording from "./answers.json";

type Item = Record<string, unknown>;
const DAY = 86_400_000;
const DATE = /\b\d{4}-\d{2}-\d{2}(?=T\d{2}:\d{2}|")/g;
const text = Object.fromEntries(Object.entries(recording.answers).map(([path, answer]) => [path, JSON.stringify(answer)]));

/** Moves every date by the days since the recording, so "2 days ago" stays 2 days ago. */
function today(json: string): unknown {
  const days = Math.floor((Date.now() - Date.parse(recording.recordedAt)) / DAY);
  return JSON.parse(json.replace(DATE, (d) => new Date(Date.parse(d) + days * DAY).toISOString().slice(0, 10)));
}

const has = (item: Item, q: string) => JSON.stringify([item.title, item.companyName, item.location, item.name, item.domain, item.skills]).toLowerCase().includes(q.toLowerCase());

/** The search box and filters of the jobs list. */
function jobs(query: URLSearchParams): unknown {
  const all = ["includeIneligible", "includeScams", "includeClosed"].some((p) => query.has(p));
  const list = today(text[all ? "/jobs?includeIneligible=true&includeScams=true&includeClosed=true" : "/jobs"]) as { items: (Item & { match?: { score?: number } | null })[] };
  const q = query.get("q") ?? "";
  const source = query.get("source");
  const items = list.items.filter((j) => has(j, q) && (!source || j.source === source) && (!query.has("remote") || j.remote) && (j.match?.score ?? 0) >= Number(query.get("minScore") ?? 0));
  return { ...list, items: Number(query.get("page") ?? 1) > 1 ? [] : items };
}

/** What the API answered to this address, or undefined if it was never asked. */
export function demoAnswer(path: string, query = new URLSearchParams()): unknown {
  if (path === "/jobs") return jobs(query);
  if (path === "/companies" && query.get("q")) {
    const list = today(text[path]) as { items: Item[] };
    return { items: list.items.filter((c) => has(c, query.get("q")!)) };
  }
  const json = text[`${path}?${query}`] ?? text[path];
  return json && today(json);
}
