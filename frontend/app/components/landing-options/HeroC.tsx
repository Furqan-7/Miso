"use client";

import { ArrowUpRight, BarChart3, CalendarCheck, CircleCheck, FileText, MailOpen, PenLine, Reply, Search, Send, Sparkles, UsersRound } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { cn } from "@/app/lib/utils";
import { buttonVariants } from "../ui/button";
import { Backdrop, BRAND, CountUp, EASE, FEATURES, Pill, useStepper } from "./shared";

/**
 * Option C · "Flow map". Copy on the left, the sign-in page's live event feed on the right, and a
 * full-width lane below where one application travels through all six features as a glowing token.
 */
const DURATIONS = [3400, 3400, 3600, 3400, 3400, 3800] as const;
const ICONS = [Search, UsersRound, PenLine, Send, MailOpen, BarChart3];
const TOKEN = ["Match · 94", "Riya Kapoor ✓", "Draft ready", "Sent 10:00 IST", "Replied · Interested", "Interview Thu"];

const EVENTS = [
  { icon: Sparkles, tone: "text-violet bg-violet/12", title: "26 new matches", meta: "Best: PayNest · 94", body: "Frontend Engineering Intern, remote, open to freshers." },
  { icon: UsersRound, tone: "text-brand bg-brand/12", title: "Found Riya Kapoor", meta: "PayNest · Co-founder", body: "riya@paynest.io · verified 96%" },
  { icon: FileText, tone: "text-secondary-foreground bg-muted", title: "Draft ready for PayNest", meta: "Needs approval", body: "Mentions the seed round and your ShopSmart project." },
  { icon: Send, tone: "text-brand bg-brand/12", title: "Email sent", meta: "PayNest · Day 0", body: "Sent 10:00 her time, from your Gmail." },
  { icon: Reply, tone: "text-success bg-success/12", title: "Riya Kapoor replied", meta: "PayNest · Interested", body: "“Would love to chat. Are you free Thursday?”" },
  { icon: CalendarCheck, tone: "text-warning bg-warning/12", title: "Interview booked", meta: "PayNest · Thu 11:00", body: "Moved to Interview in your tracker." },
];

export function HeroC() {
  const s = useStepper(DURATIONS);
  const step = s.step;
  const feed = EVENTS.slice(0, step + 1).reverse().slice(0, 3);
  const center = (i: number) => `${((i + 0.5) / 6) * 100}%`;

  return (
    <section className="relative overflow-hidden pb-24 pt-28 sm:pt-36">
      <Backdrop />
      <div className="relative mx-auto max-w-6xl px-6">
        <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
          <div>
            <motion.p initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE }} className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-card/70 px-2.5 py-1 text-[12px] text-secondary-foreground backdrop-blur">
              <Sparkles className="size-3 text-brand" /> Resume in, interviews out
            </motion.p>
            <motion.h1 className="display mt-6 text-[44px] text-foreground sm:text-[64px] lg:text-[72px]" initial={{ opacity: 0, y: 24, filter: "blur(10px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} transition={{ duration: 0.9, delay: 0.05, ease: EASE }}>
              From resume
              <br />
              to reply, <span className="bg-gradient-to-b from-foreground via-foreground/80 to-foreground/35 bg-clip-text text-transparent">on its own.</span>
            </motion.h1>
            <motion.p className="mt-6 max-w-lg text-[16px] leading-relaxed text-muted-foreground sm:text-[17px]" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.15, ease: EASE }}>
              {BRAND} runs the six slow parts of a job search for you, from finding the role to booking the interview. You approve what goes out. It handles the rest.
            </motion.p>
            <motion.div className="mt-8 flex flex-wrap items-center gap-3" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.25, ease: EASE }}>
              <Link href="/auth/signup" className={cn(buttonVariants({ size: "lg" }), "rounded-full px-6")}>
                Start free with your resume
              </Link>
              <a href="#how" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "rounded-full bg-transparent px-5")}>
                See how it works <ArrowUpRight />
              </a>
            </motion.div>
            <p className="mt-4 text-[12px] text-subtle-foreground">Free plan · No card · Every email goes from your own Gmail or Outlook</p>
          </div>

          {/* live feed, same component language as the sign-in showcase */}
          <motion.aside aria-label="Live activity (sample)" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, delay: 0.3, ease: EASE }} className="relative">
            <div aria-hidden className="absolute inset-0 -z-10 rounded-[28px] bg-[radial-gradient(closest-side,rgba(76,141,255,0.18),transparent)] blur-2xl" />
            <p className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-card/70 px-2.5 py-1 text-[11px] text-secondary-foreground">
              <span className="relative flex size-1.5">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />
                <span className="relative inline-flex size-1.5 rounded-full bg-success" />
              </span>
              While you were away
            </p>
            <div className="mt-4 flex min-h-[318px] flex-col gap-3">
              <AnimatePresence initial={false} mode="popLayout">
                {feed.map((e) => (
                  <motion.div
                    key={`${s.round}-${e.title}`}
                    layout
                    initial={{ opacity: 0, y: -16, scale: 0.97, filter: "blur(4px)" }}
                    animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
                    exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.2 } }}
                    transition={{ type: "spring", stiffness: 380, damping: 32 }}
                    className="rounded-xl border border-border-strong bg-card/90 p-4 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.8)] backdrop-blur"
                  >
                    <div className="flex items-start gap-3">
                      <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", e.tone)}>
                        <e.icon className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13px] font-medium text-foreground">{e.title}</p>
                        <p className="text-[11px] text-subtle-foreground">{e.meta}</p>
                        <p className="mt-2 text-[13px] text-secondary-foreground">{e.body}</p>
                      </div>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          </motion.aside>
        </div>

        {/* the flow lane */}
        <motion.div id="product" initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1, delay: 0.45, ease: EASE }} className="relative mt-16 rounded-[22px] border border-border-strong bg-card/40 p-4 backdrop-blur sm:p-6">
          <div className="flex items-center justify-between text-[12px]">
            <p className="font-medium text-foreground">One application, start to finish</p>
            <p className="text-subtle-foreground">
              Step <span className="tabular text-foreground">{step + 1}</span> of 6
            </p>
          </div>

          {/* rail + token (desktop) */}
          <div className="relative mt-12 hidden h-6 lg:block">
            <div className="absolute top-1/2 h-px -translate-y-1/2 bg-border-strong" style={{ left: center(0), right: `${(0.5 / 6) * 100}%` }} />
            <motion.div className="absolute top-1/2 h-[2px] -translate-y-1/2 bg-gradient-to-r from-brand/30 via-brand to-violet shadow-[0_0_12px_rgba(76,141,255,0.8)]" style={{ left: center(0) }} animate={{ width: `${(step / 6) * 100}%` }} transition={{ duration: 0.9, ease: EASE }} />
            {FEATURES.map((f, i) => (
              <span key={f.id} className={cn("absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-colors duration-500", i <= step ? "border-brand bg-brand" : "border-border-strong bg-background")} style={{ left: center(i) }} />
            ))}
            <motion.div className="absolute top-1/2 z-10 -translate-y-1/2" animate={{ left: center(step) }} transition={{ type: "spring", stiffness: 90, damping: 18 }}>
              <span className="absolute left-0 top-0 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand shadow-[0_0_24px_6px_rgba(76,141,255,0.55)]" />
              <span className="absolute bottom-3 left-0 -translate-x-1/2 whitespace-nowrap">
                <AnimatePresence mode="wait">
                  <motion.span key={step} initial={{ opacity: 0, y: 6, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25 }} className="flex items-center gap-1.5 rounded-full border border-brand/40 bg-[#0f1420] px-2.5 py-1 text-[11px] text-foreground shadow-[0_10px_30px_-10px_rgba(76,141,255,0.6)]">
                    <span className="flex size-4 items-center justify-center rounded-full bg-brand/20 text-[9px] font-semibold text-brand">P</span>
                    PayNest · {TOKEN[step]}
                  </motion.span>
                </AnimatePresence>
              </span>
            </motion.div>
          </div>

          {/* token (mobile) */}
          <div className="mt-4 flex justify-center lg:hidden">
            <AnimatePresence mode="wait">
              <motion.span key={step} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="rounded-full border border-brand/40 bg-[#0f1420] px-2.5 py-1 text-[11px] text-foreground">
                PayNest · {TOKEN[step]}
              </motion.span>
            </AnimatePresence>
          </div>

          <ol className="mt-5 grid gap-3 sm:grid-cols-2 lg:mt-4 lg:grid-cols-6">
            {FEATURES.map((f, i) => {
              const Icon = ICONS[i];
              const active = step === i;
              const done = i < step;
              return (
                <li key={f.id}>
                  <button
                    onClick={() => s.go(i)}
                    className={cn(
                      "relative flex h-full w-full flex-col rounded-xl border p-3.5 text-left transition-[border-color,background-color,opacity] duration-500",
                      active ? "border-brand/50 bg-card shadow-[0_0_0_1px_rgba(76,141,255,0.15),0_20px_50px_-20px_rgba(76,141,255,0.45)]" : done ? "bg-card/80" : "bg-card/40 opacity-60 hover:opacity-90",
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className={cn("flex size-7 items-center justify-center rounded-md transition-colors", active ? "bg-brand/15 text-brand" : done ? "bg-success/12 text-success" : "bg-muted text-muted-foreground")}>
                        {done ? <CircleCheck className="size-4" /> : <Icon className="size-4" />}
                      </span>
                      <span className="text-[10px] tabular text-subtle-foreground">0{i + 1}</span>
                    </div>
                    <p className="mt-3 text-[13px] font-semibold text-foreground">{f.title}</p>
                    <div className="mt-2.5 h-[58px]">
                      <Micro i={i} active={active} done={done} k={`${s.round}-${i}-${active}`} />
                    </div>
                    <p className="mt-2.5 text-[12px] leading-relaxed text-muted-foreground">{f.body}</p>
                  </button>
                </li>
              );
            })}
          </ol>
        </motion.div>
      </div>
    </section>
  );
}

/** Tiny per-feature visuals that play when their card becomes active and rest in the done state. */
function Micro({ i, active, done, k }: { i: number; active: boolean; done: boolean; k: string }) {
  const on = active || done;
  switch (i) {
    case 0:
      return (
        <div key={k} className="flex h-full flex-col justify-center">
          <p className="text-[22px] font-semibold leading-none tracking-tight text-foreground">{active ? <CountUp to={2431} duration={1.6} /> : on ? "2,431" : "0"}</p>
          <p className="mt-1.5 text-[11px] text-subtle-foreground">roles read · 26 fit</p>
        </div>
      );
    case 1:
      return (
        <div key={k} className="flex h-full items-center">
          {["DM", "RK", "AR"].map((p, j) => (
            <motion.span key={p} className={cn("-ml-1.5 flex size-8 items-center justify-center rounded-full border-2 border-card bg-muted text-[10px] font-semibold text-foreground first:ml-0", j === 1 && on && "z-10 ring-2 ring-success")} animate={active && j === 1 ? { y: [0, -6, 0], scale: [1, 1.12, 1] } : {}} transition={{ duration: 0.6, delay: 0.8 }}>
              {p}
            </motion.span>
          ))}
          {on && (
            <motion.span initial={active ? { opacity: 0, x: -4 } : false} animate={{ opacity: 1, x: 0 }} transition={{ delay: active ? 1.2 : 0 }} className="ml-2">
              <Pill tone="bg-success">96%</Pill>
            </motion.span>
          )}
        </div>
      );
    case 2:
      return (
        <div key={k} className="flex h-full flex-col justify-center gap-1.5">
          {[0.92, 0.75, 0.85, 0.5].map((w, j) => (
            <div key={j} className="h-1.5 rounded-full bg-muted">
              <motion.div className={cn("h-full rounded-full", j === 1 ? "bg-brand/70" : j === 2 ? "bg-success/70" : "bg-foreground/40")} initial={{ width: active ? "0%" : on ? `${w * 100}%` : "0%" }} animate={{ width: on ? `${w * 100}%` : "0%" }} transition={{ duration: 0.6, delay: active ? 0.3 + j * 0.45 : 0, ease: "linear" }} />
            </div>
          ))}
        </div>
      );
    case 3:
      return (
        <div key={k} className="relative flex h-full items-center gap-2">
          <p className="text-[22px] font-semibold leading-none tracking-tight tabular text-foreground">10:00</p>
          <span className="text-[11px] leading-tight text-subtle-foreground">
            her time
            <br />
            from Gmail
          </span>
          {active && (
            <motion.span className="absolute right-0 text-brand" initial={{ opacity: 0, x: -30, y: 8 }} animate={{ opacity: [0, 1, 0], x: 10, y: -10 }} transition={{ duration: 1.2, delay: 0.6, repeat: 1, repeatDelay: 0.4 }}>
              <Send className="size-4" />
            </motion.span>
          )}
        </div>
      );
    case 4:
      return (
        <div key={k} className="flex h-full flex-col justify-center gap-1">
          {[
            ["Interested", "bg-success"],
            ["Resume request", "bg-violet"],
          ].map(([t, c], j) => (
            <motion.span key={t} initial={active ? { opacity: 0, x: 10 } : false} animate={{ opacity: on ? 1 : 0.3, x: 0 }} transition={{ delay: active ? 0.4 + j * 0.5 : 0, type: "spring", stiffness: 380, damping: 26 }}>
              <Pill tone={c}>{t}</Pill>
            </motion.span>
          ))}
        </div>
      );
    default:
      return (
        <div key={k} className="flex h-full items-end gap-1.5">
          {[0.41, 0.34, 0.21, 0.09].map((v, j) => (
            <div key={j} className="hatch flex h-full flex-1 items-end overflow-hidden rounded-[4px]">
              <motion.div className="w-full rounded-[4px]" style={{ background: `var(--chart-${[3, 1, 2, 4][j]})` }} initial={{ height: active ? 0 : on ? `${(v / 0.45) * 100}%` : 0 }} animate={{ height: on ? `${(v / 0.45) * 100}%` : 0 }} transition={{ duration: 0.8, delay: active ? 0.2 + j * 0.1 : 0, ease: EASE }} />
            </div>
          ))}
        </div>
      );
  }
}
