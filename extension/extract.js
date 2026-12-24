/**
 * Runs inside the page (chrome.scripting.executeScript), when the user clicks the Miso icon. It must stand
 * on its own: no imports, nothing from outside. It reads what the user can already see and changes nothing.
 */
export function extractPage() {
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const text = (...selectors) => selectors.map((s) => clean(document.querySelector(s)?.textContent)).find(Boolean) || "";
  const host = location.hostname;
  const isOn = (...sites) => sites.some((s) => host === s || host.endsWith(`.${s}`));
  const page = { url: location.href, title: document.title.slice(0, 900) };

  if (isOn("linkedin.com")) {
    if (/^\/in\//.test(location.pathname)) {
      const headline = text(".text-body-medium", "[data-generated-suggestion-target]");
      const [title, employer = ""] = headline.split(/ at | @ ?/i);
      const company = text('[aria-label^="Current company"]') || clean(employer.split(/[|•·,]/)[0]);
      return { ...page, kind: "profile", person: { name: text("h1"), title: clean(title), company: company || undefined } };
    }
    const top = ".job-details-jobs-unified-top-card__";
    const title = text(`${top}job-title h1`, `${top}job-title`, "h1");
    if (/^\/jobs\//.test(location.pathname) && title) {
      const id = new URLSearchParams(location.search).get("currentJobId"); // open next to a list of others
      return {
        ...page,
        url: id ? `https://www.linkedin.com/jobs/view/${id}` : page.url,
        kind: "job",
        job: { title, company: text(`${top}company-name`) || undefined, location: text(`${top}primary-description-container span`), description: text("#job-details", ".jobs-description__content").slice(0, 50_000) },
      };
    }
  }

  // Many careers sites show another company's form in a frame, which has an address of its own
  const boards = ["greenhouse.io", "lever.co", "ashbyhq.com", "workable.com"];
  const formUrl = [...document.querySelectorAll("iframe[src]")].map((f) => f.src).find((src) => /^https:/.test(src) && boards.some((b) => new URL(src).hostname.endsWith(`.${b}`)) && /job_app|\/apply|\/application|\/j\/|[0-9a-f]{8}-[0-9a-f]{4}-/i.test(src));
  if (formUrl) page.formUrl = formUrl;

  // What the site itself tells search engines about the posting
  const toText = (html) => {
    let out = String(html ?? "");
    // Twice, because some sites escape the tags as well
    for (let i = 0; i < 2 && /<\/?\w+[^<>]*>|&(?:\w+|#\d+);/.test(out); i++) out = new DOMParser().parseFromString(out.replace(/<(?:br|\/p|\/li|\/h\d|\/div)\b[^<>]*>/gi, "$&\n"), "text/html").body.textContent;
    return out.replace(/[^\S\n]+/g, " ").replace(/ ?\n[\n ]*/g, "\n").trim();
  };
  const postings = [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => {
    try {
      return [JSON.parse(s.textContent)].flat().flatMap((d) => [d, ...[d?.["@graph"] ?? []].flat()]).filter((d) => [d?.["@type"]].flat().includes("JobPosting"));
    } catch {
      return [];
    }
  });
  const main = (document.querySelector("main") ?? document.body)?.innerText.slice(0, 50_000) ?? "";
  if (postings.length === 1 && postings[0].title) {
    const p = postings[0];
    const org = typeof p.hiringOrganization === "string" ? { name: p.hiringOrganization } : (p.hiringOrganization ?? {});
    const place = [p.jobLocation ?? []].flat()[0]?.address;
    const where = typeof place === "string" ? place : [place?.addressLocality, place?.addressRegion, place?.addressCountry?.name ?? place?.addressCountry].filter(Boolean).join(", ");
    return {
      ...page,
      kind: "job",
      companyWebsite: [org.sameAs, org.url].flat().find((u) => /^https?:/.test(u)),
      job: { title: clean(toText(p.title)).slice(0, 400), company: clean(toText(org.name)).slice(0, 200) || undefined, location: clean([p.jobLocationType === "TELECOMMUTE" ? "Remote" : "", where].filter(Boolean).join(", ")).slice(0, 300) || undefined, description: (toText(p.description) || main).slice(0, 50_000) },
    };
  }

  // Otherwise the address says whether this is one posting, a list of them, or just a site
  const title = text("h1", ".posting-headline h2", ".posting-header h2"); // Lever has no h1, and another heading above its form
  const onBoard = isOn(...boards) && location.pathname.split("/").filter(Boolean).length > 1;
  const byAddress = /\/(?:jobs?|careers?|positions?|openings?|vacanc(?:y|ies)|roles?)\/[^/]+/i.test(location.pathname) || /[?&](?:gh_jid|ashby_jid|job_?id|jid)=/i.test(location.search);
  const onePosting = onBoard || Boolean(formUrl) || (byAddress && /\bappl(?:y|ication)\b|\b(?:cv|resume)\b/i.test(main));
  const listHeading = /^(?:careers?|jobs?|all jobs|open (?:roles|positions|jobs)|openings|current openings|join (?:us|our)|work (?:with|at|for)|we.?re hiring|life at)\b/i;
  const named = title && !listHeading.test(title);
  if (postings.length < 2 && onePosting && (named || formUrl)) {
    const site = clean(document.querySelector('meta[property="og:site_name"]')?.content).replace(/\s*[|–-]?\s*\b(?:careers?|jobs?)$/i, "");
    return { ...page, kind: "job", job: { title: named ? title.slice(0, 400) : undefined, company: site || undefined, description: main } };
  }
  const canonical = document.querySelector('link[rel="canonical"]')?.href; // always a full address, or empty
  return { ...page, kind: "company", companyWebsite: /^https?:/.test(canonical ?? "") ? new URL(canonical).origin : location.origin };
}
