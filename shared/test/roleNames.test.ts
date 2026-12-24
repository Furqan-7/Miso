import { describe, expect, it } from "vitest";
import { checkFacts, possessive, roleInWords, shortRole, spokenRole, subjectLines, templateCoverLetter, templateEmail, templateIntroAsk, templateLinkedInNote, TONES, type EmailContext, type TargetRole } from "../src/index";

describe("what to call a job", () => {
  it.each([
    ["Software Engineer (L4)", "Software Engineer"],
    ["Senior Staff Software Engineer (R14418)", "Senior Staff Software Engineer"],
    ["SecOps Engineer (New Zealand/Australia/Japan)", "SecOps Engineer"],
    ["Support Engineer (APAC - Weekends)", "Support Engineer"],
    ["Forward Deployed Engineer - Munich", "Forward Deployed Engineer"],
    ["Account Director, Large Enterprise | France", "Account Director, Large Enterprise"],
    ["AI Support Engineer, Ads - San Francisco (Weekend Shift)", "AI Support Engineer, Ads"],
    ["Frontend Intern - Summer 2027 - Remote", "Frontend Intern"],
    ["Talent Acquisition Specialist (Fixed term contract 12 months) - Based in Germany", "Talent Acquisition Specialist"],
    ["Full Stack Developer | 2-5 years | Pune", "Full Stack Developer"],
    ["Senior Backend Engineer - ₹25-40 LPA", "Senior Backend Engineer"],
    ["Softwareentwickler (m/w/d) - Berlin", "Softwareentwickler"],
    ["Développeur Full Stack (H/F)", "Développeur Full Stack"],
    ["[Expression of Interest] Research Manager, Interpretability", "Research Manager, Interpretability"],
    ["We're hiring a React Developer", "React Developer"],
    ["Urgent: Java Developer (Immediate Joiner)", "Java Developer"],
    ["Senior Backend Engineers", "Senior Backend Engineer"],
    ["Backend Engineer role", "Backend Engineer"],
  ])("%s", (title, said) => expect(spokenRole(title)).toBe(said));

  it("keeps what says which job it is", () => {
    for (const title of ["Backend Engineer", "Senior Software Engineer (Backend)", "Senior Backend Engineer (Go)", "AI Engineer (LLM applications)", "Engineering Manager, Accounting Products", "Systems / Security Engineer", "Software Engineer - Infrastructure", "Forward Deployed Software Engineer, New Grad", "Deployment Strategist - US Government", "Product Designer, Internship", "Head of Customer Success", "SDE-2", "SDE II", "C++ Developer", ".NET Developer", "iOS Engineer"]) expect(spokenRole(title), title).toBe(title);
  });

  it("leaves out the company's own name, not its products", () => {
    expect(spokenRole("Backend Engineer at Acme", [], "Acme")).toBe("Backend Engineer");
    expect(spokenRole("Acme | Backend Engineer", [], "Acme")).toBe("Backend Engineer");
    expect(spokenRole("Software Engineer, Acme Pay", [], "Acme")).toBe("Software Engineer, Acme Pay");
    expect(spokenRole("Year at Acme - Forward Deployed Software Engineer, Internship - Commercial", [], "Acme")).toBe("Forward Deployed Software Engineer, Internship");
  });

  it("of several jobs in one title it names the one that fits", () => {
    const several = "Technical CSMs, SRE, PM (Observability), AI Research Engineer, Technical Support Engineers, Motion Graphics Designer";
    const fits = (title: string, ...targets: TargetRole[]) => spokenRole(title, targets);
    expect(fits(several, "ai_engineer")).toBe("AI Research Engineer");
    expect(fits(several, "devops")).toBe("SRE");
    expect(fits(several, "designer")).toBe("Motion Graphics Designer");
    expect(fits("Two roles: Senior Mobile Engineer (React Native/Expo) + Senior Backend Engineer (Supabase/Postgres)", "backend")).toBe("Senior Backend Engineer (Supabase/Postgres)");
    expect(fits("Two roles: Senior Mobile Engineer + Senior Backend Engineer", "designer")).toBeNull();
    expect(fits("Engineers, Designers, PMs", "designer")).toBe("Designer");
    // What a manager manages, and what a product is called, are no jobs of their own
    expect(fits("Manager, Strategic Account Executive, Tech", "sde")).toBe("Manager, Strategic Account Executive, Tech");
    expect(fits("Staff Product Manager, Secrets Manager", "product")).toBe("Staff Product Manager");
  });

  it("an invitation to write names no job", () => {
    for (const title of ["Open roles", "Engineering roles (hiring)", "Multiple Roles", "Various Software Engineering Roles", "4 roles - Cloud, Frontend/Apps, Device Firmware", "General application", "Talent Pool", "Hiring post", "Manager", "New grads who've shipped AI features + Principal engineers for net-new products", ""]) expect(spokenRole(title), title).toBeNull();
  });

  it("shortens a long name without losing the job", () => {
    expect(spokenRole("Senior Full-Stack Software Engineer, Storage Management Platform - DGX Cloud")).toBe("Senior Full-Stack Software Engineer");
    expect(spokenRole("Senior Software Engineer (Go), Security Platform: Secrets Manager")).toBe("Senior Software Engineer (Go), Security Platform");
    expect(shortRole("Software Engineer, Payments", 20)).toBe("Software Engineer");
    expect(shortRole("Senior Manager, Global Trade Compliance", 20)).toBe("Senior Manager, Global Trade Compliance");
  });
});

const asha: EmailContext["sender"] = { name: "Asha Verma", skills: ["TypeScript", "React"], projects: [{ name: "ShopSmart", description: "A storefront with payments.", technologies: ["React"] }], links: {}, experienceLevel: "experienced", targetRoles: ["frontend"] };
const context = (o: { title?: string; company?: string; sender?: Partial<EmailContext["sender"]> } = {}): EmailContext => ({
  sender: { ...asha, ...o.sender },
  recipient: { name: "Priya Sharma" },
  company: { name: o.company ?? "Tidewater" },
  ...(o.title ? { job: { title: o.title, description: "You know React." } } : {}),
  tone: "casual",
});

describe("a job in our own sentences", () => {
  it("goes by a name people would say, in every email, note and letter", () => {
    for (const title of ["Open roles", "Engineering roles (hiring)", "Senior Backend Engineers (APAC - Weekends) [R14418]", "Technical CSMs, SRE, PM (Observability), AI Research Engineer, Technical Support Engineers, Motion Graphics Designer", "Senior Full-Stack Software Engineer, Child Safety Tools & Systems (London)"]) {
      for (const applied of [false, true]) {
        const ctx = { ...context({ title }), applied };
        const emails = TONES.flatMap((tone) => [0, 1, 2, 3].map((step) => templateEmail({ ...ctx, tone, step })));
        const subjects = [...emails.flatMap((e) => e.subjects), ...subjectLines(ctx)];
        const texts = [...emails.map((e) => e.body), templateCoverLetter(ctx), templateLinkedInNote(ctx), templateIntroAsk(ctx, { worksThere: true })];
        for (const t of [...subjects, ...texts]) {
          expect(t).not.toContain(title);
          expect(t).not.toMatch(/open roles|\(hiring\)|weekends|R14418|CSMs|\bnull\b|undefined|the an? |role role/i);
        }
        // What we call the job counts as known, even where the post writes it another way
        for (const t of texts) expect(checkFacts(t, ctx).filter((x) => x.status === "not_found"), t).toEqual([]);
        for (const s of subjects) expect(s.length > 70 || s.endsWith("..."), s).toBe(false);
      }
    }
  });

  it("says that a company is hiring when the post names no job", () => {
    const e = templateEmail(context({ title: "Engineering roles (hiring)" }));
    expect(e.body).toContain("I saw that Tidewater is hiring.");
    expect(e.body).toContain("I'd love to be considered for an engineering role.");
    expect(e.subjects).toContain("Engineering role at Tidewater");
    expect(templateEmail(context({ title: "Frontend Engineer (m/w/d)" })).body).toContain("I saw the Frontend Engineer opening at Tidewater.");
  });

  it("a thin profile leaves no gap in the text", () => {
    const thin = { skills: [], projects: [], headline: undefined, experience: undefined };
    const all = (sender: Partial<EmailContext["sender"]>) => {
      const ctx = context({ title: "Product Designer", sender: { ...thin, ...sender } });
      const emails = TONES.flatMap((tone) => [0, 1, 2, 3].map((step) => templateEmail({ ...ctx, tone, step }).body));
      for (const t of [...emails, templateCoverLetter(ctx), templateLinkedInNote(ctx), templateIntroAsk(ctx, { worksThere: false })]) {
        expect(t).not.toMatch(/ [.,:]|[:,]\s*\n\n\n|with \.|: ?\.|\.\.|undefined/);
        expect(checkFacts(t, ctx).filter((x) => x.status === "not_found"), t).toEqual([]);
      }
      return emails[0];
    };
    all({});
    expect(all({ headline: "Product designer with 4 years at fintechs." })).toContain("I'm Asha Verma, Product designer with 4 years at fintechs.");
    expect(all({ experience: [{ company: "Razorpay", title: "Designer", description: "" }] })).toContain("I've worked at Razorpay.");
    expect(all({ skills: ["Figma"] })).toContain("I work mostly with Figma.");
  });

  it("a designer isn't an engineer, and a name that ends in s gets no second one", () => {
    const e = templateEmail(context({ company: "Grist Labs", sender: { targetRoles: ["designer", "frontend"], skills: ["Figma"] } }));
    expect(e.subject).toBe("Designer who built ShopSmart");
    expect(e.body).toContain("for a design role");
    expect(e.subjects).toContain("Question about Grist Labs' team");
    expect(`${e.body}${e.subjects.join()}`).not.toMatch(/engineer/i);
    expect(roleInWords(undefined, { targetRoles: ["product"] }).role).toBe("a product role");
    expect(roleInWords(undefined, { experienceLevel: "fresher", targetRoles: ["designer"] }).role).toBe("an internship or junior role");
    expect(possessive("Acme")).toBe("Acme's");
  });
});
