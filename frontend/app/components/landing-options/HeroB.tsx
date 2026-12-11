"use client";

import { BarChart3, Mail, MailOpen, Search, Send, UsersRound } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { cn } from "@/app/lib/utils";
import { LogoMark } from "../Logo";
import { buttonVariants } from "../ui/button";
import { EASE, FEATURES, Grain, useStepper } from "./shared";

/**
 * Option B · "Beam". A spotlight beam falls from the top onto a glowing Miso core; six curved
 * light paths fan out to the six features, and a pulse travels down the active one. A perspective
 * grid floor scrolls slowly underneath.
 */
const DURATIONS = [3200, 3200, 3200, 3200, 3200, 3600] as const;
const ICONS = [Search, UsersRound, Mail, Send, MailOpen, BarChart3];
const RESULT = ["26 roles match you", "Riya Kapoor · verified", "Draft ready · 68 words", "Sent 10:00 her time", "Riya: “Free Thursday?”", "Reply rate up to 31%"];

// SVG space: 1000 × 440, core at (500, 70)
const CORE = { x: 500, y: 70 };
const NODES = [
  { x: 95, y: 255 },
  { x: 245, y: 345 },
  { x: 410, y: 395 },
  { x: 590, y: 395 },
  { x: 755, y: 345 },
  { x: 905, y: 255 },
];
const path = (n: { x: number; y: number }) => `M ${CORE.x} ${CORE.y + 34} C ${CORE.x} ${CORE.y + 190}, ${n.x} ${n.y - 190}, ${n.x} ${n.y - 26}`;

export function HeroB() {
  const s = useStepper(DURATIONS);

  return (
    <section className="relative isolate overflow-hidden bg-[#050506] pb-28 pt-36 sm:pt-44">
      {/* spotlight cone */}
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-0 h-[900px] w-[900px] -translate-x-1/2 bg-[conic-gradient(from_180deg_at_50%_0%,transparent_160deg,rgba(120,160,255,0.16)_175deg,rgba(200,215,255,0.22)_180deg,rgba(120,160,255,0.16)_185deg,transparent_200deg)] blur-xl" />
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-0 h-[300px] w-[600px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(120,160,255,0.25),transparent)] blur-2xl" />
      {/* grid floor */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[460px] [perspective:600px]">
        <motion.div
          className="absolute inset-x-[-50%] bottom-[-40%] h-[200%] [transform:rotateX(68deg)] [background-image:linear-gradient(rgba(255,255,255,0.07)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.07)_1px,transparent_1px)] [background-size:56px_56px] [mask-image:linear-gradient(to_top,black_10%,transparent_70%)]"
          animate={{ backgroundPositionY: ["0px", "56px"] }}
          transition={{ duration: 3, repeat: Infinity, ease: "linear" }}
        />
      </div>
      <Grain />

      <div className="relative z-10 mx-auto max-w-6xl px-6 text-center">
        <motion.p initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE }} className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-[12px] text-secondary-foreground backdrop-blur-md">
          <span className="size-1.5 rounded-full bg-brand shadow-[0_0_8px_2px_rgba(76,141,255,0.8)]" /> One resume. Six jobs done for you.
        </motion.p>
        <motion.h1 className="display mx-auto mt-7 max-w-4xl text-[46px] sm:text-[72px] lg:text-[86px]" initial={{ opacity: 0, y: 24, filter: "blur(12px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} transition={{ duration: 1, ease: EASE }}>
          <span className="bg-gradient-to-b from-white via-white to-white/50 bg-clip-text text-transparent">The engine behind</span>
          <br />
          <span className="bg-gradient-to-b from-white via-white to-white/50 bg-clip-text text-transparent">your next offer.</span>
        </motion.h1>
        <motion.p className="mx-auto mt-6 max-w-xl text-[16px] leading-relaxed text-muted-foreground sm:text-[17px]" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.15, ease: EASE }}>
          Drop in your resume. Miso finds roles, people and words, sends from your own inbox, and keeps going until someone says yes.
        </motion.p>
        <motion.div className="mt-9 flex flex-wrap items-center justify-center gap-3" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.25, ease: EASE }}>
          <Link href="/auth/signup" className={cn(buttonVariants({ size: "lg" }), "rounded-full px-6 shadow-[0_0_40px_-8px_rgba(255,255,255,0.45)]")}>
            Start free with your resume
          </Link>
          <Link href="/auth/signin" className={cn(buttonVariants({ variant: "ghost", size: "lg" }), "rounded-full border border-white/10 bg-white/[0.03] px-5 backdrop-blur-md")}>
            Sign in
          </Link>
        </motion.div>

        {/* the hub (desktop) */}
        <motion.div className="relative mx-auto mt-28 hidden aspect-[1000/440] w-full max-w-5xl md:block" initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1.1, delay: 0.35, ease: EASE }}>
          {/* beam into the core */}
          <motion.div aria-hidden className="absolute left-1/2 top-[-64px] h-[80px] w-px -translate-x-1/2 bg-gradient-to-b from-transparent via-[#9ab8ff] to-white" animate={{ opacity: [0.6, 1, 0.6] }} transition={{ duration: 2.4, repeat: Infinity }} />
          <svg viewBox="0 0 1000 440" className="absolute inset-0 size-full overflow-visible" aria-hidden>
            <defs>
              <linearGradient id="beam" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="60%" stopColor="#4c8dff" />
                <stop offset="100%" stopColor="#a48bff" />
              </linearGradient>
              <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="4" result="b" />
                <feMerge>
                  <feMergeNode in="b" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>
            {NODES.map((n, i) => (
              <path key={`base-${i}`} d={path(n)} fill="none" stroke={i < s.step ? "rgba(76,141,255,0.35)" : "rgba(255,255,255,0.08)"} strokeWidth="1.2" style={{ transition: "stroke 0.6s" }} />
            ))}
            {NODES.map((n, i) =>
              i === s.step ? (
                <motion.path key={`pulse-${s.key}`} d={path(n)} fill="none" stroke="url(#beam)" strokeWidth="2.5" strokeLinecap="round" filter="url(#glow)" initial={{ pathLength: 0.18, pathOffset: 0, opacity: 0 }} animate={{ pathOffset: [0, 0.82], opacity: [0, 1, 1] }} transition={{ duration: 1.1, ease: "easeInOut" }} />
              ) : null,
            )}
            {NODES.map((n, i) =>
              i === s.step ? <motion.path key={`trail-${s.key}`} d={path(n)} fill="none" stroke="rgba(76,141,255,0.55)" strokeWidth="1.4" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.1, ease: "easeInOut" }} /> : null,
            )}
          </svg>

          {/* core */}
          <div className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${CORE.x / 10}%`, top: `${(CORE.y / 440) * 100}%` }}>
            <motion.span key={`ring-${s.key}`} aria-hidden className="absolute inset-0 rounded-[22px] border border-brand/60" initial={{ scale: 1, opacity: 0.8 }} animate={{ scale: 1.9, opacity: 0 }} transition={{ duration: 1.4, ease: "easeOut" }} />
            <span aria-hidden className="absolute -inset-8 rounded-full bg-[radial-gradient(closest-side,rgba(76,141,255,0.55),transparent)] blur-xl" />
            <div className="relative flex size-[72px] items-center justify-center rounded-[22px] border border-white/20 bg-[linear-gradient(180deg,#1a1d27,#0b0c10)] shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_20px_50px_-10px_rgba(76,141,255,0.6)]">
              <LogoMark className="size-10" />
            </div>
          </div>

          {/* nodes */}
          {NODES.map((n, i) => {
            const Icon = ICONS[i];
            const active = i === s.step;
            const done = i < s.step;
            return (
              <button key={FEATURES[i].id} onClick={() => s.go(i)} className="absolute w-[170px] text-left" style={{ left: `${n.x / 10}%`, top: `${(n.y / 440) * 100}%`, transform: "translate(-50%, -26px)" }}>
                <motion.div
                  animate={active ? { y: [0, -4, 0] } : { y: 0 }}
                  transition={{ duration: 0.6, delay: 1 }}
                  className={cn("rounded-xl border p-3 backdrop-blur-xl transition-[border-color,background-color,box-shadow] duration-500", active ? "border-brand/50 bg-[#0e1526]/90 shadow-[0_0_0_1px_rgba(76,141,255,0.2),0_20px_50px_-12px_rgba(76,141,255,0.6)]" : done ? "border-white/10 bg-white/[0.04]" : "border-white/[0.06] bg-white/[0.02]")}
                >
                  <div className="flex items-center gap-2">
                    <span className={cn("flex size-6 items-center justify-center rounded-md transition-colors duration-500", active ? "bg-brand text-white" : done ? "bg-brand/15 text-brand" : "bg-white/5 text-muted-foreground")}>
                      <Icon className="size-3.5" />
                    </span>
                    <span className={cn("text-[12px] font-medium", active || done ? "text-foreground" : "text-muted-foreground")}>{FEATURES[i].short}</span>
                  </div>
                  <AnimatePresence>
                    {(active || done) && (
                      <motion.p initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} transition={{ duration: 0.4, delay: active ? 1 : 0, ease: EASE }} className={cn("overflow-hidden text-[11px]", active ? "text-secondary-foreground" : "text-subtle-foreground")}>
                        <span className="block pt-2">{RESULT[i]}</span>
                      </motion.p>
                    )}
                  </AnimatePresence>
                </motion.div>
              </button>
            );
          })}
        </motion.div>

        {/* mobile: stacked list */}
        <ol className="mx-auto mt-12 grid max-w-sm gap-2 text-left md:hidden">
          {FEATURES.map((f, i) => {
            const Icon = ICONS[i];
            const active = i === s.step;
            return (
              <li key={f.id} className={cn("flex items-center gap-3 rounded-xl border p-3 transition-colors duration-500", active ? "border-brand/50 bg-[#0e1526]" : "border-white/[0.06] bg-white/[0.02]")}>
                <span className={cn("flex size-7 items-center justify-center rounded-md", active ? "bg-brand text-white" : "bg-white/5 text-muted-foreground")}>
                  <Icon className="size-3.5" />
                </span>
                <span className="text-[13px] text-foreground">{f.title}</span>
                {active && <span className="ml-auto text-[11px] text-secondary-foreground">{RESULT[i]}</span>}
              </li>
            );
          })}
        </ol>

        {/* active feature caption */}
        <div className="mx-auto mt-10 max-w-lg">
          <AnimatePresence mode="wait">
            <motion.div key={s.step} initial={{ opacity: 0, y: 8, filter: "blur(4px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.35 }}>
              <p className="text-[15px] font-medium text-foreground">{FEATURES[s.step].title}</p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{FEATURES[s.step].body}</p>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
