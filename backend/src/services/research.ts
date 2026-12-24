import { extractSkills, isTrouble, knownTimezone, newsIsAbout, normalizeSkills, pickTimezone, singleLine, type NewsItem } from "shared";
import { XMLParser } from "fast-xml-parser";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { aiStructured } from "../lib/llm";
import { db, schema } from "db";
import { getText, httpUrl, stripHtml, tagsOf } from "../lib/http";
import { logger } from "../lib/logger";
import { UNTRUSTED_RULE, untrusted } from "../lib/untrusted";
import { boardOwner, detectAts, fetchAts } from "../ingest/sources";
import { companyDomain, learnDomain, sameName, sizeFromTeam, type Company } from "./companies";

/** What a page loads or how it's built. A technology that is only mentioned in the text doesn't count. */
const HTML_TECH: [RegExp, string][] = [
  [/\/_next\/static\/|id="__NEXT_DATA__"/i, "Next.js"],
  [/data-reactroot|\/react-dom(?:@|\.|\/)/i, "React"],
  [/window\.__NUXT__|\/_nuxt\//i, "Nuxt"],
  [/\bng-version="/i, "Angular"],
  [/\bdata-v-[a-f0-9]{6,8}\b|\/vue(?:@[\d.]+)?(?:\.runtime)?(?:\.global)?(?:\.prod|\.min)?\.js/i, "Vue.js"],
  [/class="[^"]*\bsvelte-[a-z0-9]{5,}|__sveltekit/i, "Svelte"],
  [/--tw-[a-z]|cdn\.tailwindcss\.com|class="[^"]*\b(?:sm|md|lg):(?:flex|grid|hidden|block|text-|p[xy]-|w-)/i, "Tailwind CSS"],
  [/\/wp-(?:content|includes)\//i, "WordPress"],
  [/cdn\.shopify\.com/i, "Shopify"],
  [/\bdata-wf-(?:page|site)=|\.website-files\.com/i, "Webflow"],
  [/framerusercontent\.com|\bdata-framer-/i, "Framer"],
  [/\/_vercel\/(?:insights|speed-insights)|va\.vercel-scripts\.com/i, "Vercel"],
  [/\/cdn-cgi\/|static\.cloudflareinsights\.com/i, "Cloudflare"],
  [/cdn\.segment\.com/i, "Segment"],
  [/js\.stripe\.com/i, "Stripe"],
  [/widget\.intercom\.io|js\.intercomcdn\.com/i, "Intercom"],
  [/\.supabase\.co\b/i, "Supabase"],
  [/firebaseio\.com|gstatic\.com\/firebasejs/i, "Firebase"],
];

export function detectTechFromHtml(html: string): string[] {
  // Links lead to other sites, so what's in them isn't used here
  const own = html.replace(tagsOf("a"), "");
  return [...new Set(HTML_TECH.filter(([re]) => re.test(own)).map(([, t]) => t))];
}

const attribute = (tag: string, name: string) => {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"));
  return m?.[1] ?? m?.[2];
};

export function extractMeta(html: string) {
  const pick = (re: RegExp) => html.match(re)?.[1]?.trim();
  const text = (s?: string) => (s ? singleLine(stripHtml(s), 500) || undefined : undefined);
  const tags = html.match(tagsOf("meta")) ?? [];
  const meta = (key: string) => text(attribute(tags.find((t) => (attribute(t, "name") ?? attribute(t, "property"))?.toLowerCase() === key) ?? "", "content"));
  return {
    title: text(pick(/<title\b[^<>]*>([^<]*)<\/title>/i)),
    description: meta("description") ?? meta("og:description"),
    twitter: pick(/href=["'](https?:\/\/(?:twitter|x)\.com\/[A-Za-z0-9_]+)["']/i),
    linkedin: pick(/href=["'](https?:\/\/(?:www\.)?linkedin\.com\/company\/[^"'?]+)["']/i),
    github: pick(/href=["'](https?:\/\/github\.com\/[A-Za-z0-9-]+)["']/i),
    careers: pick(/href=["']([^"'\s<>]{0,300}\b(?:careers?|jobs|join-us|work-with-us|greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com)\b[^"'\s<>]{0,300})["']/i),
  };
}

const CardSchema = z.object({
  product: z.string().nullable().describe("One sentence: what the company sells and to whom. Null when the text doesn't say."),
  industry: z.string().nullable(),
  teamSize: z.number().int().positive().nullable().describe("Only when the text says how many people work there, otherwise null"),
});

export async function googleNews(company: string): Promise<NewsItem[]> {
  try {
    const xml = await getText(`https://news.google.com/rss/search?q=${encodeURIComponent(`"${company}"`)}&hl=en-US&gl=US&ceid=US:en`);
    const doc = new XMLParser().parse(xml);
    const items: { title?: string; link?: string; pubDate?: string }[] = [doc?.rss?.channel?.item ?? []].flat();
    return items.slice(0, 20).flatMap((i) => {
      const at = i.pubDate ? new Date(i.pubDate) : null;
      const title = singleLine(String(i.title ?? ""), 300);
      return title ? [{ title, url: httpUrl(String(i.link ?? "")), date: at && !Number.isNaN(at.getTime()) ? at.toISOString() : undefined }] : [];
    });
  } catch {
    return [];
  }
}

const read = async (url: string | null | undefined) => {
  if (!url) return "";
  try {
    return await getText(url, { timeoutMs: 10_000 });
  } catch (e) {
    logger.debug("page fetch failed", { url, error: String(e) });
    return "";
  }
};

/**
 * Their careers page and hiring board. A link on the site is a hint: the board has to carry the
 * company's name and belong to nobody else, or we'd show another company's jobs as theirs.
 */
async function findBoard(company: Company, html: string, site: string) {
  const link = extractMeta(html).careers;
  const url = link && URL.canParse(link, site) ? httpUrl(new URL(link, site).toString()) : undefined;
  if (!url || !(detectAts(url) || companyDomain(url, company.name) === company.domain)) return {};
  const careersUrl = url;
  if (company.atsToken) return { careersUrl };
  const page = detectAts(url) ? "" : await read(url);
  const ats = detectAts(url) ?? (page.match(/https?:\/\/[^"'\s<>]{0,200}(?:greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com)[^"'\s<>]{0,300}/gi) ?? []).map(detectAts).find(Boolean);
  if (!ats) return { careersUrl };
  const [taken] = await db.select({ id: schema.companies.id }).from(schema.companies).where(and(eq(schema.companies.atsType, ats.type), eq(schema.companies.atsToken, ats.token))).limit(1);
  const jobs = taken ? [] : await fetchAts(ats.type, ats.token).catch(() => []);
  return jobs[0] && sameName(jobs[0].company, company.name) ? { careersUrl, atsType: ats.type, atsToken: ats.token } : { careersUrl };
}

/** Builds the company research card: product, tech stack, news, team size, hiring board. Safe to call repeatedly. */
export async function researchCompany(companyId: string): Promise<Company> {
  let [company] = await db.select().from(schema.companies).where(eq(schema.companies.id, companyId));
  if (!company) throw new Error("company not found");
  if (!company.domain && company.atsType && company.atsToken) {
    const { domain } = await boardOwner(company.atsType, company.atsToken, company.name);
    if (domain) company = await learnDomain(company, domain);
  }
  const site = httpUrl(company.website) ?? (company.domain ? `https://${company.domain}` : null);
  const html = await read(site);
  const meta: Partial<ReturnType<typeof extractMeta>> = html ? extractMeta(html) : {};
  const pageText = html ? stripHtml(html).slice(0, 6000) : "";
  // Everybody reads this card, so it never says what one user typed in
  const jobs = await db.select({ title: schema.jobs.title, description: schema.jobs.description }).from(schema.jobs).where(and(eq(schema.jobs.companyId, companyId), isNull(schema.jobs.addedByUserId))).orderBy(desc(schema.jobs.createdAt)).limit(10);
  const jdText = jobs.map((j) => `${j.title}\n${j.description.slice(0, 3000)}`).join("\n\n");
  const [board, news, funding] = await Promise.all([
    html && site ? findBoard(company, html, site) : {},
    googleNews(company.name),
    db.select().from(schema.fundingEvents).where(eq(schema.fundingEvents.companyId, companyId)).orderBy(desc(schema.fundingEvents.announcedAt)).limit(3),
  ]);

  const nothingNew = { product: null, industry: null, teamSize: null };
  const { data } =
    pageText || jdText
      ? await aiStructured({
          task: "company_card",
          schema: CardSchema,
          system: `You write concise research cards about companies for job seekers. Use only the provided page text and job posts, not what you know from elsewhere. If the text doesn't say something, answer null. ${UNTRUSTED_RULE}`,
          prompt: `Company: ${company.name}${company.domain ? ` (${company.domain})` : ""}\n${untrusted("homepage", `${meta.title ?? ""}\n${meta.description ?? ""}\n${pageText}`)}\n${untrusted("job posts", jdText.slice(0, 6000))}`,
          effort: "low",
          fallback: () => ({ ...nothingNew, product: meta.description ?? null }),
        })
      : { data: nothingNew };

  const facts = {
    product: data.product ? singleLine(data.product, 400) : company.product,
    description: company.description ?? meta.description ?? null,
    industry: data.industry ? singleLine(data.industry, 80) : company.industry,
  };
  // Many companies share a name: a headline has to fit this one
  const about = { name: company.name, domain: company.domain, ...facts };
  const recentNews = [...funding.map((f) => ({ title: f.title, url: f.url, date: f.announcedAt?.toISOString() })), ...news, ...company.recentNews]
    .filter((n, i, all) => n.title && (newsIsAbout(n.title, about) || isTrouble(n.title, about)) && all.findIndex((x) => x.title === n.title) === i)
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))
    .slice(0, 10);
  const teamSize = company.teamSize ?? data.teamSize;
  const { atsType, atsToken, ...links } = { atsType: undefined, atsToken: undefined, ...board } as { careersUrl?: string; atsType?: string; atsToken?: string };
  const [updated] = await db
    .update(schema.companies)
    .set({
      ...facts,
      ...links,
      techStack: normalizeSkills([...detectTechFromHtml(html), ...extractSkills(jdText), ...(html || jdText ? [] : company.techStack)]),
      teamSize,
      size: company.size ?? sizeFromTeam(teamSize),
      recentNews,
      timezone: pickTimezone(company.timezone, knownTimezone(company.location)),
      researchedAt: new Date(),
    })
    .where(eq(schema.companies.id, companyId))
    .returning();
  if (!atsType || !atsToken) return updated;
  const [linked] = await db.update(schema.companies).set({ atsType, atsToken }).where(and(eq(schema.companies.id, companyId), isNull(schema.companies.atsToken))).returning();
  return linked ?? updated;
}
