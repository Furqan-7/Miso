"use client";

import { Check, CircleCheck, Clock, FileText, Globe, Mail, MailOpen, Reply, Send, ShieldCheck, Sparkles, UserRound } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { cn } from "@/app/lib/utils";
import { CountUp, EASE, Pill, Ring, Typed, useTyped } from "./shared";

/**
 * One animated scene per feature. Each scene plays once when mounted (parents remount them with a
 * key to replay). Sample data only.
 */

const rise = (delay = 0) => ({ initial: { opacity: 0, y: 10, filter: "blur(4px)" }, animate: { opacity: 1, y: 0, filter: "blur(0px)" }, transition: { duration: 0.55, delay, ease: EASE } });

/** Flip to true after `ms`. */
function useAfter(ms: number) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setOn(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return on;
}

// ------------------------------------------------------------------ 1. discover
const SOURCES = ["Greenhouse", "Lever", "Ashby", "Y Combinator", "HN · Who's hiring", "Remotive"];
const JOBS = [
  { score: 94, title: "Frontend Engineering Intern", co: "PayNest · Remote", tag: "Next.js" },
  { score: 88, title: "Full-stack Engineer", co: "Tallyhouse · Remote", tag: "PostgreSQL" },
  { score: 81, title: "AI Engineer (LLM apps)", co: "Lumen AI · Bangalore", tag: "Python" },
  { score: 63, title: "Software Engineer I", co: "Northwind · Hybrid", tag: "Java" },
];

export function DiscoverScene() {
  const scored = useAfter(1500);
  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[11px] text-subtle-foreground">Scanning</span>
        {SOURCES.map((s, i) => (
          <motion.span key={s} {...rise(0.08 * i)} className="relative overflow-hidden rounded-full border bg-background/60 px-2 py-0.5 text-[11px] text-secondary-foreground">
            {s}
            <motion.span aria-hidden className="absolute inset-y-0 w-8 bg-gradient-to-r from-transparent via-brand/30 to-transparent" initial={{ x: "-120%" }} animate={{ x: "420%" }} transition={{ duration: 1.1, delay: 0.3 + 0.08 * i, ease: "easeInOut" }} />
          </motion.span>
        ))}
      </div>
      <motion.p {...rise(0.5)} className="text-[12px] text-muted-foreground">
        <span className="font-semibold text-foreground">
          <CountUp to={2431} duration={1.4} delay={0.5} />
        </span>{" "}
        roles read · <span className="text-foreground">26 match you</span>
      </motion.p>
      <div className="flex flex-col overflow-hidden rounded-xl border bg-card">
        {JOBS.map((j, i) => (
          <motion.div key={j.title} {...rise(0.7 + i * 0.12)} className={cn("flex items-center gap-3 border-b px-3 py-2.5 last:border-0", i === 0 && "bg-success/[0.04]")}>
            <Ring value={scored ? j.score : "–"} frac={scored ? j.score / 100 : 0} color={j.score >= 80 ? "var(--success)" : j.score >= 70 ? "var(--warning)" : "var(--muted-foreground)"} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium text-foreground">{j.title}</p>
              <p className="truncate text-[11px] text-subtle-foreground">{j.co}</p>
            </div>
            <span className="hidden rounded border px-1.5 py-px text-[10px] text-muted-foreground sm:inline">{j.tag}</span>
            {i === 0 && scored && (
              <motion.span initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 400, damping: 22, delay: 0.6 }}>
                <Pill tone="bg-success">Best match</Pill>
              </motion.span>
            )}
          </motion.div>
        ))}
      </div>
      <AnimatePresence>
        {scored && (
          <motion.ul {...rise(0.9)} className="grid gap-1.5 text-[12px] text-secondary-foreground sm:grid-cols-3">
            {["Uses your Next.js + Postgres", "Remote, as you prefer", "Open to freshers"].map((r) => (
              <li key={r} className="flex items-center gap-1.5 rounded-lg border bg-background/60 px-2 py-1.5">
                <Check className="size-3.5 shrink-0 text-success" /> <span className="truncate">{r}</span>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

// ------------------------------------------------------------------ 2. people
const PEOPLE = [
  { n: "Dev Malhotra", r: "CTO", i: "DM" },
  { n: "Riya Kapoor", r: "Co-founder & CEO", i: "RK" },
  { n: "Ana Ruiz", r: "Recruiter", i: "AR" },
];
const GUESSES = ["r.kapoor@paynest.io", "kapoor@paynest.io", "riya@paynest.io"];

export function PeopleScene() {
  const [scan, setScan] = useState(0);
  const picked = useAfter(1900);
  const [guess, setGuess] = useState(0);
  useEffect(() => {
    const ts = [setTimeout(() => setScan(1), 500), setTimeout(() => setScan(2), 1000), setTimeout(() => setScan(1), 1500)];
    return () => ts.forEach(clearTimeout);
  }, []);
  useEffect(() => {
    if (!picked) return;
    const ts = [setTimeout(() => setGuess(1), 600), setTimeout(() => setGuess(2), 1200), setTimeout(() => setGuess(3), 1800)];
    return () => ts.forEach(clearTimeout);
  }, [picked]);

  return (
    <div className="flex h-full flex-col gap-3">
      <motion.div {...rise(0)} className="flex items-center gap-3 rounded-xl border bg-card px-3 py-2.5">
        <span className="flex size-9 items-center justify-center rounded-lg bg-brand/15 text-[13px] font-semibold text-brand">P</span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium text-foreground">PayNest</p>
          <p className="text-[11px] text-subtle-foreground">Fintech · Seed · 12 people · paynest.io</p>
        </div>
        <Pill tone="bg-brand">Hiring</Pill>
      </motion.div>

      <div className="relative grid gap-2">
        {PEOPLE.map((p, i) => {
          const active = picked ? i === 1 : scan === i;
          return (
            <motion.div
              key={p.n}
              {...rise(0.15 + i * 0.1)}
              className={cn("flex items-center gap-3 rounded-xl border bg-card px-3 py-2.5 transition-colors duration-300", active && "border-border-strong bg-accent", picked && i === 1 && "border-success/50 bg-success/[0.05]", picked && i !== 1 && "opacity-45")}
            >
              <span className="flex size-8 items-center justify-center rounded-full bg-muted text-[11px] font-semibold text-foreground">{p.i}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-foreground">{p.n}</p>
                <p className="text-[11px] text-subtle-foreground">{p.r}</p>
              </div>
              {picked && i === 1 && (
                <motion.span initial={{ opacity: 0, x: 6 }} animate={{ opacity: 1, x: 0 }} className="text-[11px] text-success">
                  Decision-maker
                </motion.span>
              )}
            </motion.div>
          );
        })}
      </div>

      <AnimatePresence>
        {picked && (
          <motion.div {...rise(0)} className="rounded-xl border border-dashed border-border-strong bg-background/60 p-3 font-mono text-[11px]">
            {GUESSES.map((g, i) => (
              <div key={g} className={cn("flex items-center gap-2 py-0.5", guess > i ? "" : "opacity-0")}>
                {i < 2 ? <span className="text-destructive">✕</span> : <CircleCheck className="size-3.5 text-success" />}
                <span className={i < 2 ? "text-subtle-foreground line-through" : "text-foreground"}>{g}</span>
                {i === 2 && guess > 2 && (
                  <motion.span initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 400, damping: 20 }} className="ml-auto font-sans">
                    <Pill tone="bg-success">Verified · 96%</Pill>
                  </motion.span>
                )}
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ------------------------------------------------------------------ 3. write
const BODY: { t: string; mark?: "brand" | "success" }[] = [
  { t: "Hi Riya, " },
  { t: "congrats on the seed round", mark: "brand" },
  { t: ". I built " },
  { t: "ShopSmart, a Stripe checkout in Next.js", mark: "success" },
  { t: ", which is close to what you're doing with invoicing. Would a 15-minute chat next week be useful?" },
];
const BODY_LEN = BODY.reduce((s, b) => s + b.t.length, 0);
const BODY_START = BODY.map((_, i) => BODY.slice(0, i).reduce((s, b) => s + b.t.length, 0));

export function WriteScene() {
  const n = useTyped(BODY_LEN, 70, 700);
  const done = n >= BODY_LEN;
  return (
    <div className="flex h-full flex-col gap-3">
      <motion.div {...rise(0)} className="flex flex-1 flex-col rounded-xl border bg-card">
        <div className="flex items-center gap-2 border-b px-3 py-2 text-[11px] text-subtle-foreground">
          <Mail className="size-3.5" /> To: <span className="text-secondary-foreground">Riya Kapoor · riya@paynest.io</span>
        </div>
        <div className="border-b px-3 py-2 text-[12px] text-foreground">
          <Typed text="Frontend intern, and a Stripe checkout I built" cps={60} caret={false} />
        </div>
        <p className="flex-1 px-3 py-3 text-[13px] leading-relaxed text-secondary-foreground">
          {BODY.map((b, i) => {
            const show = Math.max(0, Math.min(b.t.length, n - BODY_START[i]));
            if (!show) return null;
            const txt = b.t.slice(0, show);
            return b.mark ? (
              <mark key={i} className={cn("rounded-sm text-foreground transition-colors duration-700", done ? (b.mark === "brand" ? "bg-brand/20" : "bg-success/20") : "bg-transparent")}>
                {txt}
              </mark>
            ) : (
              <span key={i}>{txt}</span>
            );
          })}
          {!done && <span className="ml-px inline-block h-[1.05em] w-[1.5px] translate-y-[2px] animate-pulse bg-foreground/80" />}
        </p>
        <div className="flex flex-wrap items-center gap-1.5 border-t px-3 py-2">
          {["Casual", "Formal", "Founder-to-founder"].map((t, i) => (
            <span key={t} className={cn("rounded-full border px-2 py-0.5 text-[10px]", i === 0 ? "border-foreground/40 text-foreground" : "text-subtle-foreground")}>
              {t}
            </span>
          ))}
          <span className="ml-auto text-[10px] text-subtle-foreground">68 words</span>
        </div>
      </motion.div>
      <div className="grid grid-cols-2 gap-2">
        <motion.div {...rise(0.3)} className="rounded-xl border bg-card px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <ShieldCheck className="size-3.5" /> Spam risk
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
            <motion.div className="h-full rounded-full bg-success" initial={{ width: "0%" }} animate={{ width: done ? "88%" : "30%" }} transition={{ duration: 0.9, ease: EASE }} />
          </div>
          <p className="mt-1.5 text-[11px] text-success">{done ? "Good: no trigger words" : "Checking…"}</p>
        </motion.div>
        <motion.div {...rise(0.4)} className="rounded-xl border bg-card px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Sparkles className="size-3.5" /> Personal details
          </p>
          <p className="mt-2 text-[20px] font-semibold leading-none tabular text-foreground">{done ? 2 : n > 40 ? 1 : 0}</p>
          <p className="mt-1 text-[11px] text-subtle-foreground">funding news · your project</p>
        </motion.div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ 4. send + follow up
const STEPS = [
  { d: "Day 0", t: "First email · 10:00 her time" },
  { d: "Day 3", t: "Follow-up with a new detail" },
  { d: "Day 7", t: "Short bump" },
  { d: "Day 14", t: "Close the loop" },
];

export function SendScene() {
  const [at, setAt] = useState(0);
  const [minute, setMinute] = useState(57);
  useEffect(() => {
    const clock = setInterval(() => setMinute((m) => (m >= 60 ? 60 : m + 1)), 330);
    const ts = [setTimeout(() => setAt(1), 1400), setTimeout(() => setAt(2), 2500), setTimeout(() => setAt(3), 3600)];
    return () => {
      clearInterval(clock);
      ts.forEach(clearTimeout);
    };
  }, []);
  const time = minute >= 60 ? "10:00" : `09:${minute}`;
  const replied = at >= 3;

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="grid grid-cols-2 gap-2">
        <motion.div {...rise(0)} className="rounded-xl border bg-card px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Clock className="size-3.5" /> Riya&apos;s time · Bangalore
          </p>
          <p className="mt-1.5 text-[26px] font-semibold leading-none tracking-tight tabular text-foreground">{time}</p>
          <p className={cn("mt-1.5 text-[11px]", at >= 1 ? "text-success" : "text-subtle-foreground")}>{at >= 1 ? "Sent at the start of her day" : "Waiting for 10:00"}</p>
        </motion.div>
        <motion.div {...rise(0.1)} className="rounded-xl border bg-card px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Globe className="size-3.5" /> From your mailbox
          </p>
          <p className="mt-2 truncate text-[13px] font-medium text-foreground">asha.verma@gmail.com</p>
          <p className="mt-1.5 text-[11px] text-subtle-foreground">Not a shared server, ever</p>
        </motion.div>
      </div>

      <motion.div {...rise(0.2)} className="relative flex-1 rounded-xl border bg-card p-4">
        <ol className="relative space-y-4 pl-7">
          <span aria-hidden className="absolute bottom-3 left-[9px] top-3 w-px bg-border-strong" />
          <motion.span aria-hidden className="absolute left-[9px] top-3 w-px bg-brand" initial={{ height: 0 }} animate={{ height: replied ? "38%" : at >= 2 ? "34%" : at >= 1 ? "4%" : 0 }} transition={{ duration: 0.8, ease: EASE }} />
          {STEPS.map((s, i) => {
            const done = at > i && !(replied && i >= 2);
            const skipped = replied && i >= 2;
            return (
              <li key={s.d} className={cn("relative text-[12px] transition-opacity", skipped && "opacity-40")}>
                <motion.span className={cn("absolute -left-7 top-0 flex size-[19px] items-center justify-center rounded-full border-2 bg-card", done ? "border-brand bg-brand text-brand-foreground" : "border-border-strong")} animate={done ? { scale: [1, 1.25, 1] } : {}} transition={{ duration: 0.4 }}>
                  {done && <Check className="size-2.5" strokeWidth={3} />}
                </motion.span>
                <span className="font-medium text-foreground">{s.d}</span> <span className={cn("text-muted-foreground", skipped && "line-through")}>{s.t}</span>
              </li>
            );
          })}
        </ol>
        <AnimatePresence>
          {replied && (
            <motion.div initial={{ opacity: 0, y: 8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: "spring", stiffness: 380, damping: 28 }} className="mt-4 flex items-center gap-2 rounded-lg border border-success/40 bg-success/[0.07] px-3 py-2 text-[12px] text-success">
              <Reply className="size-3.5" /> Riya replied on day 4 · remaining follow-ups cancelled
            </motion.div>
          )}
        </AnimatePresence>
        {/* the email flying out */}
        <AnimatePresence>
          {at === 1 && (
            <motion.span aria-hidden className="absolute right-6 top-4 text-brand" initial={{ opacity: 0, x: -40, y: 10, rotate: -10 }} animate={{ opacity: [0, 1, 0], x: 30, y: -14, rotate: 0 }} transition={{ duration: 1, ease: "easeOut" }}>
              <Send className="size-5" />
            </motion.span>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}

// ------------------------------------------------------------------ 5. inbox
const REPLIES = [
  { who: "Riya Kapoor", co: "PayNest", text: "Would love to chat. Are you free Thursday?", tag: "Interested", tone: "bg-success", icon: Reply, iconTone: "text-success bg-success/12" },
  { who: "Sam Lee", co: "Tallyhouse", text: "Could you send over your CV?", tag: "Resume request", tone: "bg-violet", icon: FileText, iconTone: "text-violet bg-violet/12" },
  { who: "Marco Bell", co: "Lumen AI", text: "Not me, but reach out to maria@lumen.ai", tag: "Referral", tone: "bg-brand", icon: UserRound, iconTone: "text-brand bg-brand/12" },
  { who: "Auto-reply", co: "Northwind", text: "I'm out of office until the 18th.", tag: "Out of office", tone: "bg-muted-foreground", icon: MailOpen, iconTone: "text-muted-foreground bg-muted" },
];

export function InboxScene() {
  const [count, setCount] = useState(0);
  const [tagged, setTagged] = useState(0);
  useEffect(() => {
    const ts = REPLIES.flatMap((_, i) => [setTimeout(() => setCount(i + 1), 250 + i * 750), setTimeout(() => setTagged(i + 1), 750 + i * 750)]);
    return () => ts.forEach(clearTimeout);
  }, []);
  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex items-center justify-between px-0.5 text-[11px] text-subtle-foreground">
        <span>
          Inbox · <span className="text-foreground">{count} new</span>
        </span>
        <span className="flex items-center gap-1">
          <Sparkles className="size-3 text-brand" /> Sorted automatically
        </span>
      </div>
      <div className="flex flex-col gap-2">
        <AnimatePresence initial={false}>
          {REPLIES.slice(0, count).map((r, i) => (
            <motion.div key={r.who} layout initial={{ opacity: 0, y: -14, scale: 0.97, filter: "blur(4px)" }} animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }} transition={{ type: "spring", stiffness: 380, damping: 32 }} className="rounded-xl border bg-card p-3">
              <div className="flex items-start gap-3">
                <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", r.iconTone)}>
                  <r.icon className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-[13px] font-medium text-foreground">{r.who}</p>
                    <p className="truncate text-[11px] text-subtle-foreground">{r.co}</p>
                    <span className="ml-auto">
                      {tagged > i ? (
                        <motion.span initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 420, damping: 22 }} className="inline-block">
                          <Pill tone={r.tone}>{r.tag}</Pill>
                        </motion.span>
                      ) : (
                        <span className="inline-block h-3 w-14 animate-pulse rounded-full bg-muted" />
                      )}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-[12px] text-secondary-foreground">“{r.text}”</p>
                  {i === 0 && tagged > 0 && (
                    <motion.p initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} className="mt-2 text-[11px] text-brand">
                      Draft ready: “Thursday works. 11:00?” · Review →
                    </motion.p>
                  )}
                </div>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ 6. track
const STAGES = [
  { label: "Found", v: 26, color: "var(--muted-foreground)" },
  { label: "Emailed", v: 18, color: "var(--chart-1)" },
  { label: "Replied", v: 7, color: "var(--success)" },
  { label: "Interview", v: 3, color: "var(--warning)" },
  { label: "Offer", v: 1, color: "var(--violet)" },
];
const BARS = [
  { label: "Founders", v: 0.41, color: "var(--chart-3)" },
  { label: "Startups", v: 0.34, color: "var(--chart-1)" },
  { label: "Scale-ups", v: 0.21, color: "var(--chart-2)" },
  { label: "MNCs", v: 0.09, color: "var(--chart-4)" },
];

export function TrackScene() {
  const go = useAfter(200);
  return (
    <div className="flex h-full flex-col gap-3">
      <motion.div {...rise(0)} className="grid grid-cols-5 divide-x overflow-hidden rounded-xl border bg-card">
        {STAGES.map((s, i) => (
          <div key={s.label} className="flex flex-col items-center gap-1.5 px-1 py-3">
            <Ring value={go ? <CountUp to={s.v} delay={0.1 * i} /> : 0} frac={go ? Math.max(0.08, s.v / 26) : 0} color={s.color} />
            <p className="text-[11px] text-secondary-foreground">{s.label}</p>
          </div>
        ))}
      </motion.div>
      <motion.div {...rise(0.2)} className="flex flex-1 flex-col rounded-xl border bg-card p-3">
        <div className="flex items-center justify-between">
          <p className="text-[13px] font-semibold text-foreground">Reply rate by who you emailed</p>
          <span className="text-[11px] text-subtle-foreground">Last 30 days</span>
        </div>
        <div className="mt-3 flex min-h-[110px] flex-1 items-end gap-3">
          {BARS.map((b, i) => (
            <div key={b.label} className="flex h-full flex-1 flex-col items-center gap-1.5">
              <div className="hatch relative flex w-full flex-1 items-end overflow-hidden rounded-md">
                <motion.div className="w-full rounded-md" style={{ background: b.color }} initial={{ height: 0 }} animate={{ height: `${(b.v / 0.45) * 100}%` }} transition={{ duration: 0.9, delay: 0.4 + i * 0.1, ease: EASE }} />
                <motion.span className="absolute inset-x-0 top-1 text-center text-[11px] font-semibold tabular text-foreground" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1 + i * 0.1 }}>
                  {Math.round(b.v * 100)}%
                </motion.span>
              </div>
              <span className="text-[10px] text-subtle-foreground">{b.label}</span>
            </div>
          ))}
        </div>
      </motion.div>
      <motion.div {...rise(0.5)} className="rounded-xl border border-dashed border-border-strong bg-background/60 px-3 py-2 text-[12px] text-secondary-foreground">
        <span className="font-medium text-foreground">Weekly recap · </span>
        <Typed text="Founders reply 4.5× more than MNCs for you. Next week leans startups." cps={55} delay={1400} />
      </motion.div>
    </div>
  );
}

export const SCENES = [DiscoverScene, PeopleScene, WriteScene, SendScene, InboxScene, TrackScene];
export const SCENE_CRUMBS = ["Jobs", "Companies / PayNest", "Outreach / Draft", "Outreach / Sequence", "Inbox", "Tracker"];
