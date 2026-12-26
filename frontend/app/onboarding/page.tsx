"use client";

import { ArrowLeft, ArrowRight, Briefcase, Check, ChevronDown, FileUp, GraduationCap, Link2, Mail, MailCheck, PenLine, SlidersHorizontal, Sparkles, UploadCloud, UserRound } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge, Button, ErrorNote, Input, Loading, Note, plural, SwitchField, TagInput, Textarea, useToast } from "@/app/components/common";
import { Logo } from "@/app/components/Logo";
import { Field, PlaceFields, RoleFields } from "@/app/components/profile/PreferenceFields";
import { AiKey } from "@/app/components/settings/AiKey";
import { canConnect, ConnectEmail } from "@/app/components/settings/ConnectEmail";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/app/components/ui/collapsible";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { cn } from "@/app/lib/utils";
import { api, post, put } from "@/app/services/api";
import type { AiState, Mailboxes, Profile, User } from "@/app/types/api";

const ALL_STEPS = [
  { id: "You", hint: "Name and email", icon: UserRound },
  { id: "Your AI", hint: "The key it runs on", icon: Sparkles },
  { id: "Resume", hint: "Skills and projects", icon: FileUp },
  { id: "Links", hint: "GitHub and portfolio", icon: Link2 },
  { id: "Experience", hint: "Roles you want", icon: Briefcase },
  { id: "Preferences", hint: "Where and how", icon: SlidersHorizontal },
  { id: "Your voice", hint: "How you write", icon: PenLine },
  { id: "Your email", hint: "Where emails leave from", icon: Mail },
] as const;
/** Online, signing up has asked for the name already, and the AI comes with Miso. */
const LAPTOP_ONLY: readonly string[] = ["You", "Your AI"];
const EASE = [0.22, 1, 0.36, 1] as const;

function Heading({ title, body }: { title: string; body: string }) {
  return (
    <div>
      <h2 className="display text-[20px] text-foreground">{title}</h2>
      <p className="mt-1 text-[13px] text-muted-foreground">{body}</p>
    </div>
  );
}

function Setup({ user, saved, local }: { user: User; saved: Profile; local: boolean }) {
  const mail = useApi<Mailboxes>("/mailboxes");
  const STEPS = ALL_STEPS.filter((s) => (local || !LAPTOP_ONLY.includes(s.id)) && (s.id !== "Your email" || !mail.data || canConnect(mail.data)));
  const mailbox = mail.data?.items[0];
  const router = useRouter();
  const toast = useToast();
  const { busy, error, setError, run } = useAction();
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [you, setYou] = useState({ name: user.name, email: user.email });
  const ai = useApi<AiState>(local ? "/ai" : null);
  const [p, setP] = useState(saved);
  // Which links we already read, so going back and forth doesn't read them again
  const [read, setRead] = useState(saved.links);
  const [resumeText, setResumeText] = useState("");
  const set = (change: Partial<Profile>) => setP({ ...p, ...change });
  const now = STEPS[step].id;
  const go = (to: number) => {
    setError(null);
    setDir(to > step ? 1 : -1);
    setStep(to);
  };

  const readResume = (file?: File) =>
    run(
      "resume",
      async () => {
        const form = new FormData();
        if (file) form.append("file", file);
        else form.append("text", resumeText);
        const r = await api<{ profile: Profile }>("/profile/resume", { method: "POST", body: form });
        setP(r.profile);
        return r.profile;
      },
      (r) => `Found ${plural(r.skills.length, "skill")} and ${plural(r.projects.length, "project")}`,
    );

  const next = () =>
    run("next", async () => {
      if (now === "Your email") return router.push("/dashboard");
      if (now === "You") await put("/profile", you);
      else if (now === "Links") {
        const links = Object.fromEntries((["github", "portfolio", "linkedin"] as const).filter((k) => (p.links[k] ?? "") !== (read[k] ?? "")).map((k) => [k, p.links[k] ?? ""]));
        if (Object.keys(links).length) {
          const r = await post<{ profile: Profile; errors: string[] }>("/profile/enrich", links);
          setP(r.profile);
          setRead(r.profile.links);
          r.errors.forEach((e) => toast(e, "bad"));
        }
      } else if (now !== "Your AI") {
        const { skills, experienceLevel, yearsExperience, targetRoles, preferences, publicVisible } = p;
        const r = await put<{ profile: Profile }>("/profile", {
          ...{ skills, experienceLevel, yearsExperience, targetRoles, preferences, publicVisible },
          headline: p.headline ?? "",
          college: p.college ?? "",
          writingSample: p.writingSample ?? "",
        });
        setP(r.profile);
      }
      const after = STEPS.at(step + 1);
      // The setup is done before the mailbox: Google and Microsoft bring people back to a page that's only for who's done
      if (!after || after.id === "Your email") await post("/profile/complete-onboarding");
      if (after) go(step + 1);
      else router.push("/dashboard");
    });

  return (
    <div className="ui-type dot-grid relative min-h-dvh bg-background text-[13px]">
      <div className="mx-auto grid min-h-dvh max-w-5xl gap-8 px-4 py-8 md:grid-cols-[240px_1fr] md:gap-12 md:py-14">
        {/* stepper */}
        <aside className="md:sticky md:top-14 md:self-start">
          <Logo />
          <p className="mt-6 text-[11px] font-medium uppercase tracking-wide text-subtle-foreground">Set up your job search</p>
          <p className="mt-1 text-xs text-muted-foreground">About 3 minutes. You can change everything later in Settings.</p>
          <ol className="mt-6 hidden space-y-1 md:block" aria-label="Progress">
            {STEPS.map((s, i) => {
              const done = i < step;
              const current = i === step;
              return (
                <li key={s.id} className="relative">
                  {i < STEPS.length - 1 && <span className={cn("absolute left-[15px] top-9 h-[calc(100%-20px)] w-px", done ? "bg-foreground/40" : "bg-border")} aria-hidden />}
                  <button type="button" disabled={i > step || busy !== null} onClick={() => go(i)} aria-current={current ? "step" : undefined} className={cn("flex w-full items-center gap-3 rounded-lg px-1 py-2 text-left transition-colors disabled:cursor-default", current && "bg-accent/60")}>
                    <span className={cn("relative flex size-[30px] shrink-0 items-center justify-center rounded-full border transition-colors", done ? "border-foreground bg-foreground text-background" : current ? "border-foreground/60 bg-card text-foreground" : "bg-card text-subtle-foreground")}>
                      {done ? <Check className="size-3.5" strokeWidth={3} /> : <s.icon className="size-3.5" />}
                    </span>
                    <span>
                      <span className={cn("block text-[13px] font-medium", current || done ? "text-foreground" : "text-muted-foreground")}>{s.id}</span>
                      <span className="block text-[11px] text-subtle-foreground">{s.hint}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          {/* compact progress on phones */}
          <div className="mt-5 flex gap-1.5 md:hidden" aria-hidden>
            {STEPS.map((s, i) => (
              <span key={s.id} className={cn("h-1 flex-1 rounded-full", i <= step ? "bg-foreground" : "bg-border")} />
            ))}
          </div>
        </aside>

        {/* step content */}
        <main className="min-w-0">
          <div className="overflow-hidden rounded-2xl border bg-card shadow-2xl shadow-black/40">
            <div className="flex items-center justify-between border-b px-6 py-3 text-[11px] text-subtle-foreground">
              <span>
                Step {step + 1} of {STEPS.length}
              </span>
              <span>{now}</span>
            </div>
            <AnimatePresence mode="wait" custom={dir} initial={false}>
              <motion.div key={step} custom={dir} initial={{ opacity: 0, x: dir * 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: dir * -24 }} transition={{ duration: 0.25, ease: EASE }} className="space-y-6 p-6">
                {now === "You" && (
                  <>
                    <Heading title="Who are you?" body="Your name goes under your emails, and both go into the application forms and resumes Miso fills in. There's no account: Miso keeps them on this computer." />
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Input label="Name" required maxLength={80} autoComplete="name" value={you.name} onChange={(e) => setYou({ ...you, name: e.target.value })} />
                      <Input label="Email" type="email" required autoComplete="email" value={you.email} onChange={(e) => setYou({ ...you, email: e.target.value })} />
                    </div>
                  </>
                )}

                {now === "Your AI" && (
                  <>
                    <Heading title="Pick your AI" body="It reads your resume, looks at jobs and writes your emails. You use your own key and pay the company directly, usually a few cents an email. What it reads goes to that company and nobody else." />
                    {ai.data ? <AiKey ai={ai.data} onChange={ai.setData} /> : ai.error ? <ErrorNote>{ai.error}</ErrorNote> : <Loading />}
                  </>
                )}

                {now === "Resume" && (
                  <>
                    <Heading title="Upload your resume" body="PDF. We pull out your skills, projects, experience and education. LinkedIn's “Save to PDF” export works too." />
                    <label className="group flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border-strong bg-muted/30 px-6 py-10 text-center transition-colors hover:border-brand/60 hover:bg-brand/[0.04]">
                      <span className="flex size-10 items-center justify-center rounded-full border bg-card text-muted-foreground transition-colors group-hover:text-brand">
                        <UploadCloud className="size-4" />
                      </span>
                      <span className="text-[13px] font-medium text-foreground">{busy === "resume" ? "Reading your resume…" : p.resumeFileName ? `Uploaded: ${p.resumeFileName}` : "Choose a PDF"}</span>
                      <span className="text-[11px] text-subtle-foreground">Up to 8 MB</span>
                      <input
                        type="file"
                        accept="application/pdf,.pdf"
                        className="sr-only"
                        disabled={busy !== null}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = ""; // so the same file can be picked again
                          if (file) void readResume(file);
                        }}
                      />
                    </label>
                    <Collapsible>
                      <CollapsibleTrigger className="group flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
                        <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" />
                        Or paste resume text
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <div className="mt-3 space-y-2">
                          <Textarea aria-label="Resume text" rows={6} value={resumeText} onChange={(e) => setResumeText(e.target.value)} placeholder="Paste your resume…" />
                          <Button variant="secondary" size="sm" disabled={!resumeText.trim()} loading={busy === "resume"} onClick={() => readResume()}>
                            Parse text
                          </Button>
                        </div>
                      </CollapsibleContent>
                    </Collapsible>
                    {(p.skills.length > 0 || p.projects.length > 0) && (
                      <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="space-y-4 rounded-xl border bg-background/40 p-4">
                        <p className="flex items-center gap-1.5 text-xs font-medium text-success">
                          <Sparkles className="size-3.5" /> Here&apos;s what we found. You can correct your projects and jobs in Settings.
                        </p>
                        <Field label="Skills">
                          <TagInput value={p.skills} onChange={(skills) => set({ skills })} placeholder="Add a skill" />
                        </Field>
                        {p.projects.length > 0 && (
                          <Field label="Projects">
                            <ul className="grid gap-2 sm:grid-cols-2">
                              {p.projects.map((pr) => (
                                <li key={pr.name} className="rounded-lg border bg-card p-3">
                                  <p className="text-[13px] font-medium text-foreground">{pr.name}</p>
                                  <p className="mt-0.5 truncate text-[11px] text-subtle-foreground">{pr.technologies.slice(0, 4).join(" · ")}</p>
                                  {pr.description && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{pr.description}</p>}
                                </li>
                              ))}
                            </ul>
                          </Field>
                        )}
                        {p.education[0] && (
                          <p className="flex items-center gap-1.5 text-xs text-secondary-foreground">
                            <GraduationCap className="size-3.5 text-muted-foreground" /> {p.education[0].institution}
                          </p>
                        )}
                      </motion.div>
                    )}
                  </>
                )}

                {now === "Links" && (
                  <>
                    <Heading title="Connect your work" body="We read your public GitHub repos and portfolio to find more projects and skills." />
                    <div className="grid gap-4">
                      <Input label="GitHub" placeholder="https://github.com/you" value={p.links.github ?? ""} onChange={(e) => set({ links: { ...p.links, github: e.target.value } })} />
                      <Input label="Portfolio" placeholder="https://you.dev" value={p.links.portfolio ?? ""} onChange={(e) => set({ links: { ...p.links, portfolio: e.target.value } })} />
                      <Input label="LinkedIn" placeholder="https://linkedin.com/in/you" value={p.links.linkedin ?? ""} onChange={(e) => set({ links: { ...p.links, linkedin: e.target.value } })} hint="Saved as a link. LinkedIn doesn't allow profile reading, so upload its PDF export as your resume if you want those details." />
                    </div>
                  </>
                )}

                {now === "Experience" && (
                  <>
                    <Heading title="Where are you in your career?" body="We use this to score jobs and pick the right people to email." />
                    <RoleFields profile={p} onChange={setP} />
                    <div className="grid items-start gap-4 sm:grid-cols-2">
                      <Input label="Headline" placeholder="Full-stack developer (Next.js, Node.js)" value={p.headline ?? ""} onChange={(e) => set({ headline: e.target.value })} />
                      <Input label="College" value={p.college ?? ""} onChange={(e) => set({ college: e.target.value })} hint="Used to find alumni at companies for referrals" />
                    </div>
                  </>
                )}

                {now === "Preferences" && (
                  <>
                    <Heading title="Preferences" body="Jobs you can't take, because of where they are, stay out of your feed. The rest only changes the score." />
                    <PlaceFields profile={p} onChange={setP} />
                  </>
                )}

                {now === "Your voice" && (
                  <>
                    <Heading title="How do you write?" body="Paste an email or message you wrote. Drafts will match your greeting, rhythm and sign-off." />
                    <Textarea aria-label="Writing sample" rows={8} value={p.writingSample ?? ""} onChange={(e) => set({ writingSample: e.target.value })} placeholder={"Hi Priya,\n\nThanks for the quick reply! …\n\nCheers,\nAsha"} />
                    {!local && <div className="rounded-xl border bg-background/40 p-4">
                      <SwitchField label="Public profile page" description="A link you can put in emails and your bio. Shows your summary, projects, experience, education, links and your resume file, with the contact details that are in it." checked={p.publicVisible} onChange={(publicVisible) => set({ publicVisible })} />
                      {p.publicVisible && user.publicSlug && (
                        <div className="mt-3">
                          <Badge tone="brand">/p/{user.publicSlug}</Badge>
                        </div>
                      )}
                    </div>}
                  </>
                )}

                {now === "Your email" && (
                  <>
                    <Heading title="Connect your email" body={`Your emails leave from your own inbox, so people see your name and answer you there. Nothing goes out until you approve it. ${local ? "What Miso needs for this stays on this computer." : "We never see your password."}`} />
                    {mailbox ? (
                      <Note tone="ok" icon={<MailCheck />} title={`${mailbox.email} is connected`}>
                        You&apos;re ready to write your first email.
                      </Note>
                    ) : mail.data ? (
                      <ConnectEmail data={mail.data} start={you.email} next="/dashboard" onChanged={mail.reload} />
                    ) : mail.error ? (
                      <ErrorNote>{mail.error}</ErrorNote>
                    ) : (
                      <Loading />
                    )}
                  </>
                )}

                {error && <ErrorNote>{error}</ErrorNote>}
              </motion.div>
            </AnimatePresence>
            <div className="flex items-center justify-between border-t px-6 py-4">
              <Button variant="ghost" disabled={step === 0 || busy !== null} onClick={() => go(step - 1)}>
                <ArrowLeft /> Back
              </Button>
              <Button variant={now === "Your email" && !mailbox ? "secondary" : "primary"} loading={busy === "next"} onClick={next} disabled={busy !== null || (now === "Resume" && p.skills.length === 0 && !p.resumeFileName) || (now === "You" && !(you.name.trim() && you.email.trim()))}>
                {now === "Your email" && !mailbox ? "Later" : step === STEPS.length - 1 ? "Finish and see my matches" : now === "Your AI" && !ai.data?.model ? "Continue without AI" : "Continue"}
                {busy !== "next" && <ArrowRight />}
              </Button>
            </div>
          </div>
          {now === "Your AI" && !ai.data?.model && <p className="mt-3 text-center text-xs text-subtle-foreground">Without an AI, Miso writes from templates and reads your resume by simple rules. You can add a key later in Settings.</p>}
          {now === "Resume" && (
            <p className="mt-3 text-center text-xs text-subtle-foreground">
              No resume handy?{" "}
              <button className="text-muted-foreground underline underline-offset-4 hover:text-foreground" onClick={() => go(STEPS.findIndex((s) => s.id === "Experience"))}>
                Skip and add skills later
              </button>
            </p>
          )}
        </main>
      </div>
    </div>
  );
}

export default function Onboarding() {
  const { data, error, reload } = useApi<{ user: User; profile: Profile; local: boolean }>("/auth/me");
  if (data) return <Setup user={data.user} saved={data.profile} local={data.local} />;
  if (!error) return <Loading />;
  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-4 p-6">
      <ErrorNote>{error}</ErrorNote>
      <Button variant="secondary" onClick={reload}>
        Try again
      </Button>
    </div>
  );
}
