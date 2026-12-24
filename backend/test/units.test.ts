import { describe, expect, it } from "vitest";
import { analyzeDmarc, analyzeSpf } from "../src/services/deliverability";
import { heuristicStyle } from "../src/services/enrich";
import { buildMime, textToHtml } from "../src/services/mail/mime";
import { extractPeopleFromText, fromJobText, worksElsewhere } from "../src/services/people";
import { bouncedRecipient, readBounce } from "../src/services/replies";
import { detectTechFromHtml, extractMeta } from "../src/services/research";
import { decrypt, encrypt } from "../src/lib/crypto";
import { inSteps } from "../src/lib/async";
import { stripHtml } from "../src/lib/http";
import { parseHnComment } from "../src/ingest/hackerNews";
import { parseSalary } from "../src/ingest/pay";

describe("a long calculation", () => {
  it("lets others go first now and then, and keeps the order", async () => {
    const busy = (ms: number) => {
      const until = performance.now() + ms;
      while (performance.now() < until);
    };
    let turns = 0;
    const others = setInterval(() => turns++, 1);
    const out = await inSteps([1, 2, 3, 4, 5, 6], (n) => (busy(12), n * 2));
    clearInterval(others);
    expect(out).toEqual([2, 4, 6, 8, 10, 12]);
    expect(turns).toBeGreaterThanOrEqual(4);
    expect(await inSteps([], String)).toEqual([]);
  });
});

describe("people + research helpers", () => {
  it.each(["Head of Recruiting", "Member of Technical Staff", "Vice President of Engineering", "VP of Customer Success", "Founder of Acme", "Recruiter @ Acme"])("%s works here", (title) => {
    expect(worksElsewhere(title, "Acme")).toBe(false);
  });
  it.each(["CTO at Globex", "Head of People at Globex", "Founder of Globex", "Engineer @Globex"])("%s doesn't work here", (title) => {
    expect(worksElsewhere(title, "Acme")).toBe(true);
  });

  it("extracts people from team pages and job posts", () => {
    const people = extractPeopleFromText("Our team\nRiya Kapoor\nCo-founder & CEO\nDev Malhotra - CTO\nRandom text");
    expect(people.map((p) => p.name)).toEqual(["Riya Kapoor", "Dev Malhotra"]);
    expect(fromJobText("Questions? Reach out to Jane Doe (jane@acme.io)")[0]).toMatchObject({ name: "Jane Doe", email: "jane@acme.io" });
  });
  it("detects tech and meta from html", () => {
    const html = `<html><head><title>Acme</title><meta name="description" content="Payments for stores"></head><body><script src="/_next/static/x.js"></script><a href="https://github.com/acme">gh</a></body></html>`;
    expect(detectTechFromHtml(html)).toContain("Next.js");
    expect(extractMeta(html)).toMatchObject({ title: "Acme", description: "Payments for stores", github: "https://github.com/acme" });
  });
});

describe("mail", () => {
  it("builds valid MIME with threading headers and tracking pixel", () => {
    const raw = buildMime({ from: "a@x.com", fromName: "Asha Verma", to: "b@y.com", subject: "Héllo", text: "Hi\n\nhttps://asha.dev", html: textToHtml("Hi", "https://api/t/o/abc.gif"), messageId: "<1@x.com>", inReplyTo: "<0@x.com>", references: ["<0@x.com>"], headers: { "List-Unsubscribe": "<https://api/t/u/abc>" } });
    expect(raw).toContain("Subject: =?UTF-8?B?");
    expect(raw).toContain("In-Reply-To: <0@x.com>");
    expect(raw).toContain("List-Unsubscribe:");
    expect(raw).toContain("multipart/alternative");
    const html = Buffer.from(raw.split("text/html")[1].split("\r\n\r\n")[1].split("--")[0].replace(/\r\n/g, ""), "base64").toString();
    expect(html).toContain("t/o/abc.gif");
  });
  it("finds bounced recipients", () => {
    expect(bouncedRecipient("Final-Recipient: rfc822; jane@acme.io\nAction: failed")).toBe("jane@acme.io");
    expect(bouncedRecipient("Your message wasn't delivered to bob@acme.io because the address couldn't be found")).toBe("bob@acme.io");
  });
  it("analyzes SPF and DMARC", () => {
    expect(analyzeSpf(["v=spf1 include:_spf.google.com ~all"], "google").ok).toBe(true);
    expect(analyzeSpf(["v=spf1 ~all", "v=spf1 -all"], "google").issues).toContain("Multiple SPF records (only one is allowed)");
    expect(analyzeDmarc(["v=DMARC1; p=none; rua=mailto:x@y.com"])).toMatchObject({ ok: true, policy: "none" });
    expect(analyzeDmarc([]).ok).toBe(false);
  });
});

/** Pages, emails and comments come from strangers. However odd the text, reading it may not hold up everybody else. */
describe("odd texts from elsewhere", () => {
  const cases: Record<string, () => unknown> = {
    "a page of unclosed tags": () => ["<", "<a", "<li", "<script", "<!--", "<a '"].map((s) => stripHtml(s.repeat(300_000 / s.length))),
    "a page of unclosed links and meta tags": () => ["<a ", "<meta ", "<title", 'href="jobs'].map((s) => [extractMeta(s.repeat(300_000 / s.length)), detectTechFromHtml(s.repeat(300_000 / s.length))]),
    "a bounce of empty lines": () => ["\n", " \n", "\t"].map((s) => readBounce({ subject: "Undelivered", body: `${s.repeat(100_000)}!` })),
    "a bounce of one long word": () => [bouncedRecipient("a".repeat(100_000)), bouncedRecipient("<a@b".repeat(25_000))],
    "a link that ends in dots": () => textToHtml(`See http://acme.dev${".".repeat(50_000)}/x`),
    "a comment without end": () => ["(", ",", " ", "a|"].map((s) => parseHnComment({ id: 1, text: `Acme | ${s.repeat(60_000)} | Remote`, created_at: "2026-11-01T00:00:00Z" })),
    "people on a page of names": () => ["Bo ", "A", "a@", "Bo Li, "].map((s) => [extractPeopleFromText(s.repeat(40_000 / s.length)), fromJobText(s.repeat(30_000 / s.length))]),
    "pay in brackets": () => ["(", "$1 ", "10k ", "1,"].map((s) => parseSalary(`$100k ${s.repeat(30_000 / s.length)}`)),
  };
  it.each(Object.entries(cases))("%s", (_n, read) => {
    const at = performance.now();
    read();
    expect(performance.now() - at).toBeLessThan(2500); // a few milliseconds each, with room for a busy computer
  });
});

describe("misc", () => {
  it("encrypts tokens round-trip", () => {
    const enc = encrypt("ya29.secret");
    expect(enc).not.toContain("secret");
    expect(decrypt(enc)).toBe("ya29.secret");
  });
  it("strips html", () => {
    expect(stripHtml("<p>Hello&nbsp;<b>world</b></p><script>x</script>")).toBe("Hello world");
  });
  it.each([
    ["We&rsquo;re hiring R&amp;D &ndash; caf&eacute;, Z&uuml;rich &amp; &Oslash;rsted", "We\u2019re hiring R&D – café, Zürich & Ørsted"],
    ["Zepto&#8217;s &#x2018;big&#x2019; round &#8212; &#8377;500", "Zepto\u2019s \u2018big\u2019 round — ₹500"],
    ["don&#146;t &#147;move&#148;", "don\u2019t \u201cmove\u201d"], // old Windows numbers
    ["a&#160;b&#xa0;c\u00a0d", "a b c d"],
    ["&amp;lt;b&amp;gt; stays &amp;copy;", "&lt;b&gt; stays &copy;"], // decoded once, not twice
    ["https://x.dev/?a=1&copy=2 &toString; &nothing; &#0;&#xD800;&#99999999;", "https://x.dev/?a=1&copy=2 &toString; &nothing; &#99999999;"],
  ])("reads characters written as codes: %s", (html, text) => expect(stripHtml(html)).toBe(text));
  it.each([
    ['<html><head><link rel="icon" href="/x"><title>Acme</title></head><ul><li>One</li><li class="a">Two</li></ul>', "Acme • One\n• Two"], // a <link> isn't a list
    ['<button class="[&>svg]:w-4 a" title=\'x > y\'>Apply</button> now', "Apply now"], // a ">" in quotes doesn't end the tag
    ['<a href="/x"">Jobs</a> <p title="it\'s">open</p>', "Jobs open"], // a quote too many
    ["5 < 6 and 7 > 2, i <3 maps", "5 < 6 and 7 > 2, i <3 maps"],
    ["Hello<!-- a > b --> there<script>if (a < b) x('</p>')</script >!<style>p{}", "Hello there !"],
    ["Seen<script>never closed <p>so this isn't shown either", "Seen"],
    ["<p>a</p>\n\n\n  \n<div>b</div>\t c", "a\n\nb\nc"],
  ])("reads a page the way a browser shows it: %s", (html, text) => expect(stripHtml(html)).toBe(text));
  it("infers writing style without AI", () => {
    expect(heuristicStyle("Hey! Super excited about this. Thanks,\nAsha").formality).toBe("casual");
  });
});
