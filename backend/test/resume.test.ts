import PDFDocument from "pdfkit";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { pool } from "db";
import { newUser, quiet } from "./helpers";
import { makePdf } from "./pdf";

/** Set to answer for the AI. Null = the AI is off. */
const ai = vi.hoisted(() => ({ answer: null as null | (() => unknown), asked: "" }));
vi.mock("../src/lib/llm", async (original) => {
  const real = await original<typeof import("../src/lib/llm")>();
  const aiStructured: typeof real.aiStructured = async (req) => {
    if (!ai.answer) return real.aiStructured(req);
    ai.asked = JSON.stringify(req.prompt);
    return { data: ai.answer() as never, source: "ai" };
  };
  return { ...real, aiStructured };
});

const { createApp } = await import("../src/app");
const { readPdf } = await import("../src/lib/pdf");
const app = createApp();

beforeEach(async () => {
  await quiet();
  ai.answer = null;
});
afterAll(() => pool.end());

type Drawing = (at: (text: string, x: number, y: number, o?: { size?: number; bold?: boolean; link?: string }) => void) => void;
/** A page where every piece of text stands where the drawing puts it, as in a real PDF. */
const draw = (drawing: Drawing) =>
  new Promise<Buffer>((done) => {
    const doc = new PDFDocument({ size: "A4", margin: 0 });
    const parts: Buffer[] = [];
    doc.on("data", (p: Buffer) => parts.push(p)).on("end", () => done(Buffer.concat(parts)));
    drawing((text, x, y, o = {}) => doc.font(o.bold ? "Helvetica-Bold" : "Helvetica").fontSize(o.size ?? 10).text(text, x, y, { lineBreak: false, ...(o.link ? { link: o.link } : {}) }));
    doc.end();
  });
const upload = async (pdf: Buffer) => {
  const user = await newUser(app, { name: "Rohan Kulkarni" });
  const res = await user.agent.post("/api/profile/resume?mode=replace").attach("file", pdf, { filename: "resume.pdf", contentType: "application/pdf" });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as { source: string; profile: { headline: string | null; skills: string[]; links: Record<string, string>; college: string | null; experience: Record<string, unknown>[]; projects: { name: string; description: string; technologies: string[]; url?: string }[]; education: Record<string, unknown>[]; yearsExperience: number } };
};

/** Dates on the right, lists without a sign, a line that goes on below, and links behind words. */
const RESUME = () =>
  draw((at) => {
    at("Rohan Kulkarni", 40, 40, { size: 22, bold: true });
    at("Pune, India", 40, 70);
    at("rohan@kulkarni-mail.com", 130, 70);
    at("GitHub", 290, 70, { link: "https://github.com/rohank-dev" });
    at("LinkedIn", 350, 70, { link: "https://www.linkedin.com/in/rohan-kulkarni" });
    at("EXPERIENCE", 40, 100, { size: 12, bold: true });
    at("Software Engineer Intern", 40, 120, { bold: true });
    at("Jan 2024 - May 2024", 460, 120);
    at("Meesho, Bengaluru", 40, 134);
    at("Cut the response time of the catalogue service from 420 ms to 180 ms with Redis, and wrote a load", 58, 150);
    at("test that runs every night", 58, 163);
    at("Wrote tests in Selenium for 12 pages", 58, 178);
    at("PROJECTS", 40, 205, { size: 12, bold: true });
    at("Rate Limiter", 40, 225, { bold: true });
    at("Code", 120, 225, { link: "https://github.com/rohank-dev/limiter" });
    at("Built a rate limiter in Go that handles 20k requests per second on one machine", 58, 240);
    at("EDUCATION", 40, 270, { size: 12, bold: true });
    at("Pune Institute of Computer Technology", 40, 290, { bold: true });
    at("2021 - 2025", 500, 290);
    at("B.E. in Computer Engineering, CGPA: 8.9/10", 40, 304);
    at("SKILLS", 40, 330, { size: 12, bold: true });
    at("Go, Redis, Selenium, React, PostgreSQL, Docker", 130, 330);
  });

describe("uploading a resume", () => {
  it("reads the page the way it looks, without AI", async () => {
    const { source, profile } = await upload(await RESUME());
    expect(source).toBe("fallback");
    expect(profile.experience).toEqual([expect.objectContaining({ company: "Meesho", title: "Software Engineer Intern", start: "Jan 2024", end: "May 2024", description: "Cut the response time of the catalogue service from 420 ms to 180 ms with Redis, and wrote a load test that runs every night. Wrote tests in Selenium for 12 pages." })]);
    expect(profile.projects).toEqual([expect.objectContaining({ name: "Rate Limiter", url: "https://github.com/rohank-dev/limiter", description: expect.stringContaining("20k requests per second"), technologies: ["Go"] })]);
    expect(profile.education[0]).toMatchObject({ institution: "Pune Institute of Computer Technology", start: "2021", end: "2025" });
    expect(profile.college).toBe("Pune Institute of Computer Technology");
    expect(profile.skills).toEqual(["Go", "Redis", "Selenium", "React", "PostgreSQL", "Docker"]); // and no rival in Selenium's place
    // The address behind a word counts, the domain of an email address doesn't
    expect(profile.links).toEqual({ github: "https://github.com/rohank-dev", linkedin: "https://www.linkedin.com/in/rohan-kulkarni" });
    expect(profile.yearsExperience).toBe(0);
  });

  it("tells a line that goes on from a sentence that is over", async () => {
    const pdf = await draw((at) => {
      at("Sneha Iyer", 40, 40, { size: 22, bold: true });
      at("EXPERIENCE", 40, 80, { size: 12, bold: true });
      at("Data Scientist, Swiggy", 40, 100, { bold: true });
      at("Aug 2022 - Present", 465, 100);
      at("Trained the delivery time model that 200k orders a day depend on", 58, 115); // a sentence can end on "on"
      at("Reduced the cost of a forecast by 35% with a smaller model, a shorter list of features and", 58, 130);
      at("Redis in front of it", 58, 143);
    });
    const { profile } = await upload(pdf);
    expect(profile.experience[0].description).toBe("Trained the delivery time model that 200k orders a day depend on. Reduced the cost of a forecast by 35% with a smaller model, a shorter list of features and Redis in front of it.");
  });

  it("keeps only what the resume says when the AI reads it", async () => {
    ai.answer = () => ({
      name: "Rohan Kulkarni",
      headline: "Software engineer",
      skills: ["Go", "Selenium", "Kubernetes"],
      projects: [{ name: "Rate Limiter", description: "Handles 20k requests per second.", technologies: ["Go", "Kafka"], url: "https://github.com/rohank-dev/limiter" }, { name: "Weather App", description: "Made up.", technologies: [] }],
      experience: [{ company: "Meesho", title: "Software Engineer Intern", start: "Jan 2024", end: "May 2024", description: "Wrote tests in Selenium for 12 pages.", technologies: ["Selenium", "Java"] }, { company: "Google", title: "Engineer" }],
      education: [{ institution: "Pune Institute of Computer Technology" }, { institution: "Stanford University" }],
      links: { portfolio: "https://kulkarni-mail.com", github: "https://github.com/rohank-dev" },
      yearsExperience: 0,
    });
    const { source, profile } = await upload(await RESUME());
    expect(source).toBe("ai");
    expect(profile.skills).toEqual(["Go", "Selenium"]);
    expect(profile.projects.map((p) => [p.name, p.technologies])).toEqual([["Rate Limiter", ["Go"]]]);
    expect(profile.experience.map((e) => [e.company, e.technologies])).toEqual([["Meesho", ["Selenium"]]]);
    expect(profile.education).toHaveLength(1);
    // LinkedIn stands behind a word, so it comes from the page. The site of the email address isn't Rohan's
    expect(profile.links).toEqual({ github: "https://github.com/rohank-dev", linkedin: "https://www.linkedin.com/in/rohan-kulkarni" });
    expect(ai.asked).toContain("https://github.com/rohank-dev/limiter");
  });

  it("shows one date once, on the resume it makes", async () => {
    const { fromTo } = await import("shared");
    expect([fromTo("Jan 2024", "May 2024"), fromTo("Summer 2023", "Summer 2023"), fromTo(undefined, "2025"), fromTo()]).toEqual(["Jan 2024 to May 2024", "Summer 2023", "2025", ""]);
  });
});

describe("reading PDFs", () => {
  const small = (n: number) => makePdf([`Person ${n}`, "SKILLS", "Go, Redis"]);

  it("reads many at once, each on its own", async () => {
    const all = await Promise.all([1, 2, 3, 4, 5].map((n) => readPdf(small(n))));
    expect(all.map((r) => r.text.split("\n")[0])).toEqual([1, 2, 3, 4, 5].map((n) => `Person ${n}`));
  });

  it("stops one that takes too long or too much memory, and reads the next", async () => {
    await expect(readPdf(small(1), { time: 1, memory: 400e6 })).rejects.toThrow("too long");
    await expect(readPdf(small(2), { time: 20_000, memory: -1e9 })).rejects.toThrow("too much memory");
    expect((await readPdf(small(3))).text).toContain("Person 3");
  });

  it("says so when a file isn't a PDF, and goes on", async () => {
    await expect(readPdf(Buffer.from("%PDF-1.4 nothing here"))).rejects.toThrow();
    expect((await readPdf(small(4))).text).toContain("Person 4");
  });

  it("leaves everybody else alone meanwhile", async () => {
    let turns = 0;
    const others = setInterval(() => turns++, 5);
    const pages = await draw((at) => Array.from({ length: 3000 }, (_, i) => at(`word${i}`, 30 + (i % 8) * 65, 20 + ((i / 8) | 0) * 2)));
    turns = 0;
    const started = Date.now();
    await readPdf(pages);
    clearInterval(others);
    expect(turns).toBeGreaterThan((Date.now() - started) / 5 / 4);
  });
});
