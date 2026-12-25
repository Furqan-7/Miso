import { describe, expect, it } from "vitest";
import { checkFacts, checkSpam, classifyReplyHeuristic, detectScam, greetedName, MAX_CONNECTIONS, parseConnections, parseCsv, parseResumeText, placesIn, readJob, readTitle, spokenRole, stripQuoted, tailorResume, tidyText, withinReason, workModeFromText, type EmailContext } from "../src/index";

/** Posts, emails and names come from strangers. However odd the text, reading it may not hold up everybody else. */
const quick = (name: string, read: () => unknown) =>
  it(name, () => {
    const at = Date.now();
    read();
    expect(Date.now() - at).toBeLessThan(1500); // a few milliseconds, with room for a busy computer
  });

const post = (description: string, title = "Backend Engineer") => ({ title, company: "Acme", description, location: "Remote" }) as Parameters<typeof readJob>[0];

describe("odd titles", () => {
  const titles = { ranks: `VP/${"VP  ".repeat(17)}\u0001`, places: `Engineer - based in z${"\t$i".repeat(29)}|`, levels: `Engineer, LEAD${"IIILEAD".repeat(25)}S`, brackets: `Engineer ${"(".repeat(180)}`, dashes: `Engineer ${"- ".repeat(90)}x` };
  for (const [name, title] of Object.entries(titles)) quick(name, () => [spokenRole(title), readTitle(title), readJob(post("We use Go.", title))]);
});

describe("odd job posts", () => {
  const seeds = { "blank lines": "\n", "lines of blanks": " \n", tabs: "\t", "unclosed brackets": "(", words: "remote ", years: "5 ", dashes: "- ", "and and and": "and " };
  for (const [name, seed] of Object.entries(seeds)) {
    const text = `${seed.repeat(30_000 / seed.length)}Remotely, US only!`;
    quick(name, () => [readJob(post(text)), detectScam(post(text)), placesIn(text)]);
    quick(`${name}, how people work there`, () => workModeFromText(text.slice(-4000)));
  }
});

describe("odd emails", () => {
  const ctx: EmailContext = {
    sender: { name: "Asha Rao", skills: ["React"], projects: [{ name: "Shop", description: "A shop with React and Redis. ".repeat(50), technologies: ["React"] }], links: {}, experienceLevel: "fresher" },
    recipient: { name: "Bo Li" },
    company: { name: "Acme" },
    job: { title: "Engineer", company: "Acme", description: "We use React and Node.js. ".repeat(1000), skills: ["React"] },
    tone: "casual",
  } as unknown as EmailContext;
  const seeds = { "blank lines": "\n", "odd characters": "\n\u0000", "one long word": "a", tools: "Go ", numbers: "1 ", "short lines": "a\n", "full stops": ".", quotes: "\n>" };
  for (const [name, seed] of Object.entries(seeds)) {
    const text = `Hi Bo${seed.repeat(20_000 / seed.length)}!`;
    quick(name, () => [stripQuoted(text), classifyReplyHeuristic("Re: hello", text), checkSpam("Hi", text), checkFacts(text, ctx), greetedName(text)]);
  }
  quick("a greeting that never comes", () => greetedName(`hi${" ".repeat(20_000)}x`));
});

describe("odd resumes", () => {
  for (const seed of ["\n", " ", "a ", "A", "- ", "2024 ", "|", "("]) {
    const text = `Experience\nAcme\n${seed.repeat(60_000 / seed.length)}\nSkills: React`;
    quick(JSON.stringify(seed), () => parseResumeText(withinReason(text)));
  }
  quick("a project of empty lines", () => tailorResume({ skills: ["React"], experience: [{ company: "Acme", title: "Dev", description: `Built it.${"\r\n".repeat(20_000)}Ran it.` }], projects: [], education: [] } as unknown as Parameters<typeof tailorResume>[0], { title: "Dev", company: "B", description: "React" }));
});

describe("cleaning a text", () => {
  it("keeps the lines and drops what nobody sees", () => {
    expect(tidyText(" a \t b\r\n\r\n \r\n\n c\u200bd\u00a0e \r f ", 100)).toBe("a b\n\ncd e\nf");
    expect(tidyText("abc def", 5)).toBe("abc d");
    expect(tidyText("a\n\n\n", 2)).toBe("a");
  });

  it("cuts a resume to a length a person could read", () => {
    const out = withinReason(`${"x".repeat(5000)}\nSkills\n${"y\n".repeat(50_000)}`);
    expect(out.split("\n")[0]).toHaveLength(2000);
    expect(out.split("\n")[1]).toBe("Skills");
    expect(out.length).toBeLessThanOrEqual(60_000);
  });
});

describe("lists of people", () => {
  it("skips empty rows and reads quotes, commas and line breaks inside them", () => {
    expect(parseCsv('\uFEFFName,Company\r\n\r\n,,\n"Doe, ""JJ"" Jane","Acme\nLabs"\r\n\n"Bo",Beta')).toEqual([["Name", "Company"], ['Doe, "JJ" Jane', "Acme\nLabs"], ["Bo", "Beta"]]);
  });

  it("stops at LinkedIn's own limit", () => {
    expect(parseConnections(`Name,Company\n${"Asha Rao,Acme\n\n".repeat(MAX_CONNECTIONS + 5000)}`).length).toBeLessThan(MAX_CONNECTIONS + 20);
  });
  quick("a file of empty lines", () => parseConnections("\n".repeat(12_000_000)));
});
