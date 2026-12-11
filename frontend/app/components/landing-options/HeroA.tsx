"use client";

import { ArrowRight, BarChart3, CircleCheck, Mail, MailOpen, Reply, Search, Send, UsersRound } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { cn } from "@/app/lib/utils";
import { buttonVariants } from "../ui/button";
import { CountUp, EASE, FEATURES, Grain, Pill, Ring, Stars, Typed, useStepper } from "./shared";

/**
 * Option A · "Eclipse". A cinematic hero: star field, a planet horizon with a blue rim light, and a
 * 3D carousel of glass cards rising from it, one per feature. The front card plays its motion.
 */
const DURATIONS = [3800, 3800, 4400, 3800, 3800, 3800] as const;
const ICONS = [Search, UsersRound, Mail, Send, MailOpen, BarChart3];

export function HeroA() {
  const s = useStepper(DURATIONS);
  const n = FEATURES.length;

  return (
    <section className="relative isolate min-h-[1040px] overflow-hidden bg-[#050506] pt-36 sm:pt-44">
      <Stars count={70} className="[mask-image:linear-gradient(to_bottom,black,transparent_70%)]" />
      {/* soft aurora above the horizon */}
      <motion.div aria-hidden className="pointer-events-none absolute left-1/2 top-[300px] h-[520px] w-[1100px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(76,141,255,0.22),rgba(164,139,255,0.10)_55%,transparent)] blur-3xl" animate={{ opacity: [0.7, 1, 0.7], scale: [1, 1.05, 1] }} transition={{ duration: 8, repeat: Infinity, ease: "easeInOut" }} />

      {/* the planet: a large dark disc with a blue rim light, cards sit on its horizon */}
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-[880px] size-[1900px] -translate-x-1/2">
        <motion.div className="absolute inset-x-[15%] -top-24 h-48 rounded-[100%] bg-[radial-gradient(closest-side,rgba(120,170,255,0.5),rgba(76,141,255,0.15)_55%,transparent)] blur-2xl" animate={{ opacity: [0.65, 1, 0.65] }} transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }} />
        <div className="absolute inset-0 rounded-full bg-[radial-gradient(55%_30%_at_50%_0%,#101a30,#060608_75%)] shadow-[inset_0_2px_1px_rgba(210,225,255,0.75),inset_0_40px_90px_-40px_rgba(76,141,255,0.6),0_-30px_140px_-20px_rgba(76,141,255,0.45)]" />
      </div>

      <Grain />

      <div className="relative z-10 mx-auto max-w-6xl px-6 text-center">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE }}>
          <Link href="/auth/signup" className="group inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] py-1 pl-1 pr-3 text-[12px] text-secondary-foreground backdrop-blur-md transition hover:border-white/20">
            <span className="rounded-full bg-brand/15 px-2 py-0.5 font-medium text-brand">New</span>
            Replies sorted in Gmail and Outlook
            <ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </motion.div>
        <motion.h1 className="display mx-auto mt-7 max-w-4xl text-[48px] text-foreground sm:text-[76px] lg:text-[92px]" initial={{ opacity: 0, y: 24, filter: "blur(12px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} transition={{ duration: 1, delay: 0.05, ease: EASE }}>
          <span className="bg-gradient-to-b from-white to-white/70 bg-clip-text text-transparent">Your job search,</span>
          <br />
          <span className="bg-gradient-to-b from-white via-[#c9d7ff] to-[#6e8fd6] bg-clip-text text-transparent">handled.</span>
        </motion.h1>
        <motion.p className="mx-auto mt-6 max-w-xl text-[16px] leading-relaxed text-muted-foreground sm:text-[17px]" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.15, ease: EASE }}>
          Miso finds the role, the person and the words, sends from your own inbox, and follows up until they reply.
        </motion.p>
        <motion.div className="mt-9 flex flex-wrap items-center justify-center gap-3" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.25, ease: EASE }}>
          <Link href="/auth/signup" className={cn(buttonVariants({ size: "lg" }), "rounded-full px-6 shadow-[0_0_40px_-8px_rgba(255,255,255,0.45)]")}>
            Start free with your resume
          </Link>
          <a href="#how" className={cn(buttonVariants({ variant: "ghost", size: "lg" }), "rounded-full border border-white/10 bg-white/[0.03] px-5 backdrop-blur-md")}>
            See how it works
          </a>
        </motion.div>

        {/* 3D card carousel sitting on the horizon */}
        <motion.div className="relative mx-auto mt-20 h-[300px] [perspective:1400px]" initial={{ opacity: 0, y: 60 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1.2, delay: 0.35, ease: EASE }}>
          {FEATURES.map((f, i) => {
            let d = i - s.step;
            if (d > n / 2) d -= n;
            if (d < -n / 2) d += n;
            const abs = Math.abs(d);
            const Icon = ICONS[i];
            return (
              <motion.button
                key={f.id}
                onClick={() => s.go(i)}
                aria-label={f.title}
                className="absolute left-1/2 top-0 w-[300px] text-left [transform-style:preserve-3d]"
                animate={{ x: `calc(-50% + ${d * 250}px)`, rotateY: d * -22, z: -abs * 140, opacity: abs > 2 ? 0 : 1 - abs * 0.28, filter: `blur(${abs * 1.2}px)` }}
                transition={{ type: "spring", stiffness: 120, damping: 20 }}
                style={{ zIndex: 10 - abs, pointerEvents: abs > 2 ? "none" : "auto" }}
              >
                <div className={cn("relative h-[250px] overflow-hidden rounded-2xl border bg-[linear-gradient(180deg,rgba(255,255,255,0.06),rgba(255,255,255,0.015))] p-4 backdrop-blur-xl transition-colors duration-500", d === 0 ? "border-white/20 shadow-[0_30px_80px_-20px_rgba(76,141,255,0.45)]" : "border-white/[0.07]")}>
                  <div aria-hidden className="absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent" />
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-[13px] font-medium text-foreground">
                      <span className={cn("flex size-7 items-center justify-center rounded-lg", d === 0 ? "bg-brand/20 text-brand" : "bg-white/5 text-muted-foreground")}>
                        <Icon className="size-3.5" />
                      </span>
                      {f.title}
                    </span>
                    <span className="text-[10px] tabular text-subtle-foreground">0{i + 1}</span>
                  </div>
                  <div className="mt-4">
                    <CardVisual i={i} active={d === 0} k={`${s.key}-${i}`} />
                  </div>
                </div>
              </motion.button>
            );
          })}
        </motion.div>

        {/* caption + progress */}
        <div className="relative mx-auto -mt-2 max-w-md">
          <AnimatePresence mode="wait">
            <motion.p key={s.step} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.3 }} className="min-h-[44px] text-[13px] leading-relaxed text-muted-foreground">
              {FEATURES[s.step].body}
            </motion.p>
          </AnimatePresence>
          <div className="mt-4 flex justify-center gap-1.5">
            {FEATURES.map((f, i) => (
              <button key={f.id} onClick={() => s.go(i)} aria-label={f.title} className="relative h-1 w-8 overflow-hidden rounded-full bg-white/10">
                {i === s.step && <motion.span key={s.key} className="absolute inset-y-0 left-0 bg-white/80" initial={{ width: "0%" }} animate={{ width: "100%" }} transition={{ duration: s.paused ? 0 : DURATIONS[i] / 1000, ease: "linear" }} />}
                {i < s.step && <span className="absolute inset-0 bg-white/40" />}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-32 bg-gradient-to-t from-background to-transparent" />
    </section>
  );
}

/** Compact visual for each feature card. Plays its motion only when it is the front card. */
function CardVisual({ i, active, k }: { i: number; active: boolean; k: string }) {
  const rise = (delay: number) => (active ? { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.45, delay, ease: EASE } } : {});
  switch (i) {
    case 0:
      return (
        <div key={k} className="space-y-2">
          {[
            [94, "Frontend Intern", "PayNest"],
            [88, "Full-stack Engineer", "Tallyhouse"],
            [81, "AI Engineer", "Lumen AI"],
          ].map(([sc, t, c], j) => (
            <motion.div key={t as string} {...rise(0.15 + j * 0.15)} className="flex items-center gap-2.5 rounded-lg border border-white/[0.06] bg-black/30 px-2.5 py-2">
              <Ring value={sc} frac={active ? (sc as number) / 100 : (sc as number) / 100} color={(sc as number) >= 85 ? "var(--success)" : "var(--warning)"} size={30} />
              <div className="min-w-0">
                <p className="truncate text-[12px] text-foreground">{t}</p>
                <p className="text-[10px] text-subtle-foreground">{c} · Remote</p>
              </div>
            </motion.div>
          ))}
        </div>
      );
    case 1:
      return (
        <div key={k} className="space-y-2">
          {[
            ["DM", "Dev Malhotra", "CTO", false],
            ["RK", "Riya Kapoor", "Co-founder", true],
          ].map(([ini, n, r, pick], j) => (
            <motion.div key={n as string} {...rise(0.15 + j * 0.2)} className={cn("flex items-center gap-2.5 rounded-lg border px-2.5 py-2", pick ? "border-success/40 bg-success/[0.06]" : "border-white/[0.06] bg-black/30")}>
              <span className="flex size-7 items-center justify-center rounded-full bg-white/10 text-[10px] font-semibold text-foreground">{ini}</span>
              <div className="min-w-0">
                <p className="text-[12px] text-foreground">{n}</p>
                <p className="text-[10px] text-subtle-foreground">{r}</p>
              </div>
            </motion.div>
          ))}
          <motion.div {...rise(0.8)} className="flex items-center gap-1.5 rounded-lg border border-dashed border-white/10 px-2.5 py-2 font-mono text-[11px] text-foreground">
            <CircleCheck className="size-3.5 text-success" /> riya@paynest.io
            <span className="ml-auto font-sans">
              <Pill tone="bg-success">96%</Pill>
            </span>
          </motion.div>
        </div>
      );
    case 2:
      return (
        <div key={k} className="rounded-lg border border-white/[0.06] bg-black/30 p-3 text-[12px] leading-relaxed text-secondary-foreground">
          <p className="text-[10px] text-subtle-foreground">To: Riya Kapoor</p>
          <p className="mt-1.5 min-h-[96px]">
            {active ? <Typed text="Hi Riya, congrats on the seed round. I built ShopSmart, a Stripe checkout in Next.js, close to what you're doing with invoicing…" cps={60} delay={300} /> : "Hi Riya, congrats on the seed round. I built ShopSmart, a Stripe checkout in Next.js…"}
          </p>
          <div className="mt-1 flex items-center gap-1.5">
            <Pill tone="bg-success">Spam risk: good</Pill>
            <Pill tone="bg-brand">2 personal details</Pill>
          </div>
        </div>
      );
    case 3:
      return (
        <div key={k}>
          <div className="flex items-baseline gap-2">
            <p className="text-[34px] font-semibold leading-none tracking-tight tabular text-foreground">10:00</p>
            <p className="text-[11px] text-subtle-foreground">her time · from your Gmail</p>
          </div>
          <div className="relative mt-5 flex items-center justify-between px-1">
            <span className="absolute inset-x-2 top-1/2 h-px bg-white/10" />
            <motion.span className="absolute left-2 top-1/2 h-px bg-brand" initial={{ width: active ? "0%" : "33%" }} animate={{ width: "33%" }} transition={{ duration: 1.4, delay: 0.3, ease: EASE }} />
            {["Day 0", "Day 3", "Day 7", "Day 14"].map((d, j) => (
              <span key={d} className="relative flex flex-col items-center gap-1.5">
                <span className={cn("size-2.5 rounded-full border-2", j < 2 ? "border-brand bg-brand" : "border-white/20 bg-[#0b0b0d]")} />
                <span className="text-[10px] text-subtle-foreground">{d}</span>
              </span>
            ))}
          </div>
          <motion.p {...rise(1.4)} className="mt-4 flex items-center gap-1.5 text-[11px] text-success">
            <Reply className="size-3" /> Replied on day 4 · follow-ups stopped
          </motion.p>
        </div>
      );
    case 4:
      return (
        <div key={k} className="space-y-2">
          {[
            ["Riya Kapoor", "Free Thursday?", "Interested", "bg-success"],
            ["Sam Lee", "Send your CV?", "Resume", "bg-violet"],
            ["Marco Bell", "Try maria@…", "Referral", "bg-brand"],
          ].map(([n, t, tag, tone], j) => (
            <motion.div key={n} {...rise(0.15 + j * 0.25)} className="flex items-center gap-2 rounded-lg border border-white/[0.06] bg-black/30 px-2.5 py-2 text-[12px]">
              <span className="truncate text-foreground">{n}</span>
              <span className="truncate text-subtle-foreground">“{t}”</span>
              <span className="ml-auto">
                <Pill tone={tone}>{tag}</Pill>
              </span>
            </motion.div>
          ))}
        </div>
      );
    default:
      return (
        <div key={k}>
          <p className="text-[11px] text-subtle-foreground">Reply rate · this month</p>
          <p className="mt-1 text-[30px] font-semibold leading-none tracking-tight text-foreground">{active ? <CountUp to={31} /> : 31}%</p>
          <div className="mt-3 flex h-[84px] items-end gap-1.5">
            {[0.2, 0.32, 0.28, 0.45, 0.4, 0.62, 0.58, 0.8, 0.74, 1].map((v, j) => (
              <motion.span key={j} className="flex-1 rounded-sm bg-gradient-to-t from-brand/30 to-brand" initial={{ height: active ? 0 : `${v * 100}%` }} animate={{ height: `${v * 100}%` }} transition={{ duration: 0.7, delay: 0.1 + j * 0.06, ease: EASE }} />
            ))}
          </div>
        </div>
      );
  }
}
