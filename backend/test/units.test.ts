import { describe, expect, it } from "vitest";
import { analyzeDmarc, analyzeSpf } from "../src/services/deliverability";
import { heuristicStyle } from "../src/services/enrich";
import { buildMime, textToHtml } from "../src/services/mail/mime";
import { extractPeopleFromText, fromJobText, worksElsewhere } from "../src/services/people";
import { bouncedRecipient } from "../src/services/replies";
import { detectTechFromHtml, extractMeta } from "../src/services/research";
import { decrypt, encrypt } from "../src/lib/crypto";
import { inSteps } from "../src/lib/async";
import { stripHtml } from "../src/lib/http";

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
  it("infers writing style without AI", () => {
    expect(heuristicStyle("Hey! Super excited about this. Thanks,\nAsha").formality).toBe("casual");
  });
});
