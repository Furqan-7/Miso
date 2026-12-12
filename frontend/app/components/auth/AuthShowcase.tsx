"use client";

import { CalendarCheck, FileText, MailOpen, Reply } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { Sunrise } from "./Sunrise";

/** Illustrative feed of what lands in your inbox once Miso is running (sample data). */
const EVENTS = [
  { icon: Reply, title: "Riya Kapoor replied", meta: "PayNest · Interested", body: "“Would love to chat. Are you free Thursday?”" },
  { icon: FileText, title: "Sam Lee asked for your resume", meta: "Tallyhouse · Resume request", body: "Draft ready, with your resume attached." },
  { icon: CalendarCheck, title: "Interview booked", meta: "Lumen AI · Thu 11:00", body: "Prep pack built from your ChatDocs project." },
  { icon: MailOpen, title: "Follow-up sent", meta: "PixelCraft · Day 3", body: "Sent 10:04 their time, from your Gmail." },
];

/** The right half of sign in and sign up: the overnight feed over a dithered sunrise. */
export function AuthShowcase() {
  const reduce = useReducedMotion();
  const [count, setCount] = useState(2);
  useEffect(() => {
    if (reduce) return;
    const t = setInterval(() => setCount((c) => (c >= EVENTS.length ? 2 : c + 1)), 2600);
    return () => clearInterval(t);
  }, [reduce]);
  // With reduced motion the first two stay put (same as the server render, so nothing jumps).
  const visible = EVENTS.slice(0, count).reverse();

  return (
    <aside aria-hidden className="relative hidden overflow-hidden border-l border-[#191919] bg-[#0f0f0f] lg:block">
      <Sunrise className="absolute inset-x-0 bottom-0 h-[42%] w-full" />
      <div className="relative mx-auto flex h-full max-w-[440px] flex-col px-6 pt-[clamp(72px,11vh,128px)]">
        <p className="font-mono text-[11px] text-[#666]">While you were away</p>
        <h2 className="mt-4 text-[34px] font-medium leading-[40px] tracking-[-0.045em]">
          <span className="block text-white">Good morning.</span>
          <span className="block text-[#a9a9a9]">Two replies overnight.</span>
        </h2>
        <div className="mt-[44px] flex flex-col gap-2.5">
          <AnimatePresence initial={false} mode="popLayout">
            {visible.map((e) => (
              <motion.div
                key={e.title}
                layout
                initial={{ opacity: 0, y: -14, scale: 0.97, filter: "blur(4px)" }}
                animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
                exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.2 } }}
                transition={{ type: "spring", stiffness: 380, damping: 32 }}
                className="rounded-[10px] border border-[#232323] bg-[#141414]/95 p-4 shadow-[0_20px_60px_-20px_rgba(0,0,0,0.8)]"
              >
                <div className="flex items-start gap-3">
                  <span className="flex size-[28px] shrink-0 items-center justify-center rounded-full border border-[#333] text-[#e8e8e8]">
                    <e.icon className="size-[13px]" strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium tracking-[-0.01em] text-white">{e.title}</p>
                    <p className="mt-0.5 font-mono text-[10.5px] text-[#666]">{e.meta}</p>
                    <p className="mt-2 text-[13px] leading-[20px] text-[#a8a8a8]">{e.body}</p>
                  </div>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>
    </aside>
  );
}
