"use client";

import { BarChart3, Briefcase, CircleCheck, Inbox, LayoutDashboard, Plus, Reply, Search, Send, Settings, Sparkles, SquareKanban, UserRound, Zap } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { cn } from "@/app/lib/utils";
import { LogoMark } from "../Logo";
import { buttonVariants } from "../ui/button";
import { Backdrop, BRAND, CountUp, EASE, FEATURES, LivePill, Pill, Ring, Typed, useStepper } from "./shared";

/**
 * Option B · "Live dashboard". Centered copy over a faithful replica of the app shell (rail,
 * sidebar, top bar, stat cards, pipeline). A cursor walks through one job's journey and a numbered
 * callout explains each feature as the dashboard reacts.
 */
const DURATIONS = [4200, 4000, 5200, 4200, 4400, 4600] as const;
const W = 1120;
const H = 660;

const BASE_MATCHES = [
  { score: 88, title: "Full-stack Engineer", co: "Tallyhouse · Remote" },
  { score: 81, title: "AI Engineer (LLM apps)", co: "Lumen AI · Bangalore" },
  { score: 74, title: "Product Engineer", co: "Quill · Remote" },
];
const BASE_ACTIVITY = [
  { id: "a1", who: "Sam L.", what: "asked for your resume", pill: "Resume", tone: "bg-violet" },
  { id: "a2", who: "Tallyhouse", what: "follow-up 1 scheduled", pill: "Scheduled", tone: "bg-brand" },
  { id: "a3", who: "Lumen AI", what: "opened your email twice", pill: "Opened", tone: "bg-muted-foreground" },
];

function useScale(ref: RefObject<HTMLDivElement | null>) {
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // 18px = the frame's p-2 padding plus its border
    const ro = new ResizeObserver(() => setScale(Math.min(1, (el.clientWidth - 18) / W)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return scale;
}

export function HeroB() {
  const s = useStepper(DURATIONS);
  const step = s.step;
  const outer = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const scale = useScale(outer);

  // targets the cursor visits, one per feature
  const tMatch = useRef<HTMLDivElement>(null);
  const tPerson = useRef<HTMLDivElement>(null);
  const tDraft = useRef<HTMLDivElement>(null);
  const tSent = useRef<HTMLDivElement>(null);
  const tToast = useRef<HTMLDivElement>(null);
  const tPipe = useRef<HTMLDivElement>(null);
  const targets = [tMatch, tPerson, tDraft, tSent, tToast, tPipe];

  const [pos, setPos] = useState<{ x: number; y: number; box: DOMRect | null }>({ x: W * 0.6, y: H * 0.7, box: null });
  useEffect(() => {
    const measure = () => {
      const el = targets[step].current;
      const f = frame.current;
      if (!el || !f) return;
      const fr = f.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const k = fr.width / W;
      const box = new DOMRect((r.left - fr.left) / k, (r.top - fr.top) / k, r.width / k, r.height / k);
      setPos({ x: box.left + Math.min(box.width * 0.7, 120), y: box.top + box.height * 0.55, box });
    };
    const t = setTimeout(measure, 380);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, scale, s.round]);

  const sent = 47 + (step >= 3 ? 1 : 0);
  const replies = 8 + (step >= 4 ? 1 : 0);
  const matches = 25 + 1;
  const stages = [
    { label: "Found", v: 26, color: "var(--muted-foreground)" },
    { label: "Emailed", v: 17 + (step >= 3 ? 1 : 0), color: "var(--chart-1)" },
    { label: "Replied", v: 6 + (step >= 4 ? 1 : 0), color: "var(--success)" },
    { label: "Interview", v: 2 + (step >= 5 ? 1 : 0), color: "var(--warning)" },
    { label: "Offer", v: 1, color: "var(--violet)" },
  ];
  const activity = [
    ...(step >= 5 ? [{ id: "e3", who: "PayNest", what: "moved to Interview", pill: "Interview", tone: "bg-warning" }] : []),
    ...(step >= 4 ? [{ id: "e2", who: "Riya K.", what: "replied: “free Thursday?”", pill: "Interested", tone: "bg-success" }] : []),
    ...(step >= 3 ? [{ id: "e1", who: "Riya K.", what: "emailed at 10:00 her time", pill: "Sent", tone: "bg-brand" }] : []),
    ...BASE_ACTIVITY,
  ].slice(0, 4);

  const box = pos.box;
  const calloutLeft = box ? (box.left + box.width / 2 > W * 0.55 ? Math.max(12, box.left - 262) : Math.min(W - 262, box.left + box.width + 14)) : 0;
  const calloutTop = box ? Math.min(H - 150, Math.max(12, box.top - 6)) : 0;
  const f = FEATURES[step];

  return (
    <section className="relative overflow-hidden pb-24 pt-32 sm:pt-40">
      <Backdrop />
      <div className="relative mx-auto max-w-6xl px-6 text-center">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE }} className="inline-flex items-center gap-2 rounded-full border border-border-strong bg-card/70 py-1 pl-1 pr-3 text-[12px] text-secondary-foreground backdrop-blur">
          <span className="rounded-full bg-success/15 px-2 py-0.5 font-medium text-success">Live</span>
          Watch one application go from match to interview
        </motion.div>
        <motion.h1 className="display mx-auto mt-7 max-w-4xl text-[44px] text-foreground sm:text-[68px] lg:text-[80px]" initial={{ opacity: 0, y: 24, filter: "blur(10px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} transition={{ duration: 0.9, delay: 0.05, ease: EASE }}>
          The job search
          <br />
          <span className="bg-gradient-to-b from-foreground via-foreground/80 to-foreground/35 bg-clip-text text-transparent">that runs itself.</span>
        </motion.h1>
        <motion.p className="mx-auto mt-6 max-w-xl text-[16px] leading-relaxed text-muted-foreground sm:text-[17px]" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.15, ease: EASE }}>
          Upload your resume once. {BRAND} finds the role, the person and the words, sends from your own inbox, and tells you who replied.
        </motion.p>
        <motion.div className="mt-9 flex flex-wrap items-center justify-center gap-3" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.25, ease: EASE }}>
          <Link href="/auth/signup" className={cn(buttonVariants({ size: "lg" }), "rounded-full px-6")}>
            Start free with your resume
          </Link>
          <Link href="/auth/signin" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "rounded-full bg-transparent px-5")}>
            Sign in
          </Link>
        </motion.div>

        {/* feature tabs, synced with the tour */}
        <motion.div className="mx-auto mt-14 flex max-w-3xl flex-wrap justify-center gap-1 rounded-full border bg-card/60 p-1 backdrop-blur" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 }}>
          {FEATURES.map((ft, i) => (
            <button key={ft.id} onClick={() => s.go(i)} className={cn("relative rounded-full px-3 py-1.5 text-[12px] transition-colors", step === i ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
              {step === i && <motion.span layoutId="b-tab" className="absolute inset-0 rounded-full bg-primary" transition={{ type: "spring", stiffness: 400, damping: 34 }} />}
              <span className="relative">
                <span className="tabular opacity-60">{i + 1}</span> {ft.short}
              </span>
            </button>
          ))}
        </motion.div>
      </div>

      {/* the dashboard */}
      <div className="relative mx-auto mt-6 max-w-6xl px-4 sm:px-6">
        <motion.div ref={outer} initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1, delay: 0.3, ease: EASE }} style={{ height: H * scale + 18 }} className="relative">
          <div aria-hidden className="absolute -inset-x-10 -top-10 bottom-10 rounded-[40px] bg-[radial-gradient(60%_60%_at_50%_30%,rgba(76,141,255,0.18),transparent_70%)] blur-2xl" />
          <div className="relative rounded-[20px] border border-border-strong bg-card/60 p-2 shadow-[0_40px_120px_-30px_rgba(0,0,0,0.9)] backdrop-blur" style={{ height: H * scale + 18 }}>
            <div style={{ width: W, height: H, transform: `scale(${scale})`, transformOrigin: "0 0" }}>
              <div ref={frame} aria-hidden className="relative grid h-full grid-cols-[52px_208px_1fr] overflow-hidden rounded-[14px] border border-border-strong bg-background text-left text-[13px]">
                {/* rail */}
                <div className="flex flex-col items-center gap-1 border-r bg-sidebar py-3">
                  <LogoMark className="mb-3 size-7" />
                  {[LayoutDashboard, Briefcase, Send, Inbox, SquareKanban, BarChart3].map((I, i) => (
                    <span key={i} className={cn("relative flex size-9 items-center justify-center rounded-lg text-muted-foreground", i === 0 && "bg-accent text-foreground")}>
                      <I className="size-[18px]" />
                      {i === 3 && step >= 4 && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} className="absolute right-1.5 top-1.5 size-2 rounded-full bg-destructive ring-2 ring-sidebar" />}
                    </span>
                  ))}
                  <Settings className="mt-auto size-[18px] text-muted-foreground" />
                  <span className="mt-2 flex size-8 items-center justify-center rounded-full border border-border-strong bg-muted text-[11px] font-semibold text-foreground">AV</span>
                </div>
                {/* sidebar */}
                <div className="flex flex-col border-r bg-sidebar">
                  <div className="flex h-12 items-center justify-between px-3">
                    <p className="font-semibold text-foreground">Workspace</p>
                    <span className="text-[11px] text-subtle-foreground">Personal</span>
                  </div>
                  <div className="flex-1 px-2">
                    <span className={cn(buttonVariants({ variant: "outline" }), "mb-3 w-full justify-start gap-2 bg-transparent")}>
                      <Plus /> New campaign
                    </span>
                    {[
                      ["Home", LayoutDashboard, 0, true],
                      ["Jobs", Briefcase, 0],
                      ["Needs approval", Send, step === 2 ? 1 : 0],
                      ["Inbox", Inbox, step >= 4 ? 4 : 3],
                      ["Tracker", SquareKanban, 0],
                    ].map(([label, Icon, count, active]) => {
                      const I = Icon as typeof Send;
                      return (
                        <div key={label as string} className={cn("flex h-8 items-center gap-2.5 rounded-md px-2 text-sidebar-foreground", active ? "bg-accent font-medium text-foreground" : "")}>
                          <I className="size-4 text-muted-foreground" />
                          {label as string}
                          {!!count && (
                            <motion.span key={count as number} initial={{ scale: 1.6, color: "var(--foreground)" }} animate={{ scale: 1, color: "var(--muted-foreground)" }} className="ml-auto text-[11px] tabular">
                              {count as number}
                            </motion.span>
                          )}
                        </div>
                      );
                    })}
                    <p className="mt-5 px-2 pb-1.5 text-[11px] font-medium uppercase tracking-wide text-subtle-foreground">Pipeline</p>
                    {stages.map((st) => (
                      <div key={st.label} className="flex h-8 items-center gap-2.5 rounded-md px-2 text-sidebar-foreground">
                        <span className="size-2 rounded-full" style={{ background: st.color }} />
                        {st.label}
                        <span className="ml-auto text-[11px] tabular text-muted-foreground">{st.v}</span>
                      </div>
                    ))}
                  </div>
                  <div className="m-2 rounded-xl border bg-card p-3">
                    <p className="flex items-center gap-1.5 text-[12px] font-medium text-foreground">
                      <Zap className="size-3.5 text-warning" /> {11 + (step >= 3 ? 1 : 0)} of 40 sends today
                    </p>
                    <div className="mt-2.5 h-1.5 rounded-full bg-muted">
                      <motion.div className="h-full rounded-full bg-foreground" animate={{ width: `${((11 + (step >= 3 ? 1 : 0)) / 40) * 100}%` }} transition={{ duration: 0.6, ease: EASE }} />
                    </div>
                  </div>
                </div>
                {/* main */}
                <div className="relative flex min-w-0 flex-col">
                  <div className="flex h-12 items-center gap-3 border-b px-4">
                    <span className="text-muted-foreground">{BRAND}</span>
                    <span className="text-subtle-foreground">/</span>
                    <span className="font-medium text-foreground">Dashboard</span>
                    <span className="mx-auto flex h-8 w-[300px] items-center gap-2 rounded-lg border bg-card px-2.5 text-subtle-foreground">
                      <Search className="size-3.5" /> Search jobs, companies, people
                    </span>
                    <span className={buttonVariants()}>
                      <Plus /> New campaign
                    </span>
                  </div>
                  <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
                    <div className="flex items-center gap-2">
                      <UserRound className="size-4 text-muted-foreground" />
                      <p className="text-[15px] font-semibold text-foreground">Good to see you, Asha</p>
                      <span className="ml-auto">
                        <LivePill />
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                      <Stat refEl={tSent} title="Emails sent" value={sent} footer={<span className="text-success">+12 vs previous week</span>} tone="bg-chart-1/15 text-chart-1" icon={<Send className="size-4" />} flash={step === 3} />
                      <Stat title="Replies" value={replies} footer={<span className="text-warning">{step >= 4 ? 4 : 3} waiting for you</span>} tone="bg-success/15 text-success" icon={<Inbox className="size-4" />} flash={step === 4} />
                      <Stat title="New matches" value={matches} footer={<span className="text-success">+8 in the last 24 hours</span>} tone="bg-violet/15 text-violet" icon={<Sparkles className="size-4" />} flash={step === 0} />
                    </div>
                    <div ref={tPipe} className={cn("grid grid-cols-5 divide-x overflow-hidden rounded-xl border bg-card transition-colors", step === 5 && "border-warning/40")}>
                      {stages.map((st) => (
                        <div key={st.label} className="flex items-center gap-3 px-3.5 py-2.5">
                          <Ring value={st.v} frac={Math.max(0.08, st.v / 26)} color={st.color} />
                          <div>
                            <p className="font-medium text-foreground">{st.label}</p>
                            <p className="text-[11px] text-subtle-foreground">{st.label === "Interview" && step >= 5 ? "just now" : "today"}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="grid min-h-0 flex-1 grid-cols-[1.25fr_1fr] gap-3">
                      <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border bg-card">
                        <p className="flex items-center justify-between border-b px-3 py-2 font-semibold text-foreground">
                          Today&apos;s matches <span className="text-[11px] font-normal text-subtle-foreground">sorted by fit</span>
                        </p>
                        <motion.div ref={tMatch} key={`m-${s.round}`} initial={{ opacity: 0, height: 0, backgroundColor: "rgba(62,207,142,0.12)" }} animate={{ opacity: 1, height: "auto", backgroundColor: "rgba(62,207,142,0.03)" }} transition={{ duration: 0.7, delay: 0.4, ease: EASE }} className="border-b">
                          <div className="flex items-center gap-3 px-3 py-2.5">
                            <Ring value={94} frac={0.94} color="var(--success)" />
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-medium text-foreground">Frontend Engineering Intern</p>
                              <p className="truncate text-[11px] text-subtle-foreground">PayNest · Remote · posted 2h ago</p>
                            </div>
                            <Pill tone="bg-success">New</Pill>
                          </div>
                          <AnimatePresence>
                            {step >= 1 && (
                              <motion.div ref={tPerson} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} transition={{ duration: 0.45, ease: EASE }} className="overflow-hidden">
                                <div className="mx-3 mb-2.5 flex items-center gap-2 rounded-lg border bg-background/60 px-2.5 py-1.5 text-[12px]">
                                  <span className="flex size-6 items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-foreground">RK</span>
                                  <span className="text-foreground">Riya Kapoor</span>
                                  <span className="text-subtle-foreground">· Co-founder</span>
                                  <span className="ml-auto flex items-center gap-1 text-success">
                                    <CircleCheck className="size-3.5" /> riya@paynest.io
                                  </span>
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </motion.div>
                        {BASE_MATCHES.map((m) => (
                          <div key={m.title} className="flex items-center gap-3 border-b px-3 py-2.5 last:border-0">
                            <Ring value={m.score} frac={m.score / 100} color={m.score >= 80 ? "var(--success)" : "var(--warning)"} />
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-medium text-foreground">{m.title}</p>
                              <p className="truncate text-[11px] text-subtle-foreground">{m.co}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border bg-card">
                        <p className="border-b px-3 py-2 font-semibold text-foreground">Activity</p>
                        <ul className="flex flex-col">
                          <AnimatePresence initial={false}>
                            {activity.map((a) => (
                              <motion.li key={a.id} layout initial={{ opacity: 0, y: -12, backgroundColor: "rgba(76,141,255,0.10)" }} animate={{ opacity: 1, y: 0, backgroundColor: "rgba(76,141,255,0)" }} exit={{ opacity: 0 }} transition={{ duration: 0.6, ease: EASE }} className="flex items-center gap-2 border-b px-3 py-2.5 text-[12px] last:border-0">
                                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] text-foreground">{a.who[0]}</span>
                                <span className="min-w-0 truncate text-secondary-foreground">
                                  <span className="text-foreground">{a.who}</span> {a.what}
                                </span>
                                <span className="ml-auto">
                                  <Pill tone={a.tone}>{a.pill}</Pill>
                                </span>
                              </motion.li>
                            ))}
                          </AnimatePresence>
                        </ul>
                      </div>
                    </div>
                  </div>

                  {/* draft sheet (step 3: write) */}
                  <AnimatePresence>
                    {step === 2 && (
                      <motion.div ref={tDraft} initial={{ opacity: 0, y: 40, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 20, scale: 0.98 }} transition={{ type: "spring", stiffness: 320, damping: 30 }} className="absolute bottom-4 right-4 w-[400px] rounded-xl border border-border-strong bg-popover p-3.5 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)]">
                        <div className="flex items-center justify-between text-[11px] text-subtle-foreground">
                          <span>
                            Draft to <span className="text-secondary-foreground">Riya Kapoor</span>
                          </span>
                          <Pill tone="bg-success">Spam risk: good</Pill>
                        </div>
                        <p className="mt-2.5 min-h-[88px] text-[13px] leading-relaxed text-secondary-foreground">
                          <Typed text="Hi Riya, congrats on the seed round. I built ShopSmart, a Stripe checkout in Next.js, which is close to what you're doing with invoicing. Open to a 15-minute chat?" cps={75} delay={300} />
                        </p>
                        <div className="mt-2 flex justify-end gap-2">
                          <span className={buttonVariants({ variant: "outline", size: "sm" })}>Edit</span>
                          <span className={buttonVariants({ size: "sm" })}>Approve &amp; schedule</span>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* reply toast (step 5: inbox) */}
                  <AnimatePresence>
                    {step === 4 && (
                      <motion.div ref={tToast} initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 30 }} transition={{ type: "spring", stiffness: 360, damping: 30 }} className="absolute right-4 top-16 w-[320px] rounded-xl border border-border-strong bg-popover p-3 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)]">
                        <div className="flex items-start gap-3">
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-success/12 text-success">
                            <Reply className="size-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium text-foreground">Riya Kapoor replied</p>
                            <p className="text-[11px] text-subtle-foreground">PayNest · tagged Interested</p>
                            <p className="mt-1.5 text-[12px] text-secondary-foreground">“Would love to chat. Are you free Thursday?”</p>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* callout */}
                <AnimatePresence mode="wait">
                  {box && (
                    <motion.div key={`${s.key}`} initial={{ opacity: 0, y: 8, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ duration: 0.35, delay: 0.55, ease: EASE }} style={{ left: calloutLeft, top: calloutTop }} className="pointer-events-none absolute z-20 w-[250px] rounded-xl border border-brand/40 bg-[#0f1420]/95 p-3 shadow-[0_20px_60px_-15px_rgba(76,141,255,0.35)] backdrop-blur">
                      <p className="flex items-center gap-2 text-[11px] font-medium text-brand">
                        <span className="flex size-4 items-center justify-center rounded-full bg-brand text-[10px] text-brand-foreground">{step + 1}</span>
                        {f.title}
                      </p>
                      <p className="mt-1.5 text-[12px] leading-relaxed text-secondary-foreground">{f.body}</p>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* cursor */}
                <motion.div className="pointer-events-none absolute left-0 top-0 z-30" animate={{ x: pos.x, y: pos.y }} transition={{ type: "spring", stiffness: 70, damping: 16, mass: 0.9 }}>
                  <motion.span key={s.key} className="absolute -left-3 -top-3 size-6 rounded-full border-2 border-brand/70" initial={{ scale: 0.3, opacity: 0 }} animate={{ scale: [0.3, 1.4], opacity: [0, 0.9, 0] }} transition={{ duration: 0.6, delay: 0.9 }} />
                  <svg width="20" height="22" viewBox="0 0 20 22" className="drop-shadow-[0_4px_8px_rgba(0,0,0,0.6)]">
                    <path d="M2 1.5 17.5 11l-7.2 1.4L6.6 19.5 2 1.5Z" fill="#F4F4F5" stroke="#0A0A0B" strokeWidth="1.2" strokeLinejoin="round" />
                  </svg>
                </motion.div>
              </div>
            </div>
          </div>
        </motion.div>
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-background to-transparent" />
      </div>
    </section>
  );
}

function Stat({ title, value, footer, tone, icon, flash, refEl }: { title: string; value: number; footer: ReactNode; tone: string; icon: ReactNode; flash?: boolean; refEl?: RefObject<HTMLDivElement | null> }) {
  return (
    <div ref={refEl} className={cn("rounded-xl border bg-card p-3.5 transition-colors duration-500", flash && "border-border-strong bg-accent/60")}>
      <div className="flex items-center justify-between">
        <span className="text-secondary-foreground">{title}</span>
        <span className={cn("flex size-7 items-center justify-center rounded-md", tone)}>{icon}</span>
      </div>
      <p className="mt-3 text-[30px] font-semibold leading-none tracking-tight text-foreground">
        <CountUp to={value} duration={0.8} />
      </p>
      <p className="mt-2 text-xs">{footer}</p>
    </div>
  );
}
