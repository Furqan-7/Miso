"use client";

import { useEffect, useRef, useState } from "react";

/*
 * Section 6, how it works: the copy, the small product visuals and a reveal hook shared by every
 * layout option. Monochrome like the rest of the page.
 */

export const STEPS = [
  {
    key: "resume",
    title: "Upload your resume",
    body: "Skills, projects and experience are pulled out in seconds. Add GitHub and your portfolio for more.",
    seconds: 40,
  },
  {
    key: "inbox",
    title: "Connect your inbox",
    body: "Gmail or Outlook. Every email goes from your own address, after Miso checks it's set up to land.",
    seconds: 50,
  },
  {
    key: "pace",
    title: "Choose your pace",
    body: "Approve each email yourself, or put a campaign on autopilot with a safe daily limit.",
    seconds: 90,
  },
] as const;

/** Where each step starts, in seconds from the beginning. */
export const STARTS = STEPS.map((_, i) => STEPS.slice(0, i).reduce((n, s) => n + s.seconds, 0));

export const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export function SetupHeading({ center = false }: { center?: boolean }) {
  return (
    <div className={center ? "text-center" : ""}>
      <h2 className="text-[34px] font-medium leading-[40px] tracking-[-0.045em]">
        <span className="block text-white">Set up in three minutes.</span>
        <span className="block text-[#a9a9a9]">Then it runs on its own.</span>
      </h2>
      <p className="mt-[24px] text-[14.5px] leading-5 tracking-[-0.01em] text-[#bcbcbc]">
        Upload once, connect your inbox and choose how hands-on you want to be.
      </p>
    </div>
  );
}

/** True once the element has scrolled into view. */
export function useInView<T extends Element>(threshold = 0.35) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [threshold]);
  return [ref, seen] as const;
}

export const STAGE_BG = [
  "radial-gradient(60% 55% at 50% 100%, rgba(255,255,255,0.07), rgba(255,255,255,0) 100%)",
  "radial-gradient(rgba(255,255,255,0.07) 1px, transparent 1px)",
].join(",");

const CARD = "rounded-[10px] border border-[#232323] bg-[#141414] shadow-[0_20px_60px_-20px_rgba(0,0,0,0.8)]";

function Check() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
      <path d="M2.5 6.2 5 8.5l4.5-5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function UploadMock() {
  return (
    <div className={`${CARD} w-full max-w-[300px] p-4`}>
      <div className="flex items-center gap-3 rounded-[8px] border border-dashed border-[#333] px-3 py-3">
        <span className="flex h-[34px] w-[28px] items-center justify-center rounded-[4px] border border-[#3a3a3a] text-[8px] font-semibold text-[#bdbdbd]">PDF</span>
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-medium text-white">resume.pdf</p>
          <p className="text-[10.5px] text-[#6b6b6b]">182 KB · read in 4 seconds</p>
        </div>
        <span className="text-[#e8e8e8]">
          <Check />
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {["Next.js", "PostgreSQL", "TypeScript", "3 projects", "2 internships"].map((t) => (
          <span key={t} className="rounded-full border border-[#2e2e2e] px-2 py-[3px] text-[10.5px] text-[#bdbdbd]">
            {t}
          </span>
        ))}
      </div>
    </div>
  );
}

export function InboxMock() {
  return (
    <div className={`${CARD} w-full max-w-[300px] p-4`}>
      <div className="flex items-center justify-between rounded-[8px] border border-[#3a3a3a] bg-[#1c1c1c] px-3 py-2.5">
        <div>
          <p className="text-[12px] font-medium text-white">Gmail</p>
          <p className="font-mono text-[10.5px] text-[#8a8a8a]">you@gmail.com</p>
        </div>
        <span className="flex items-center gap-1 text-[11px] text-[#e8e8e8]">
          <Check />
          Connected
        </span>
      </div>
      <div className="mt-1.5 flex items-center justify-between rounded-[8px] border border-[#1f1f1f] px-3 py-2.5">
        <p className="text-[12px] text-[#7a7a7a]">Outlook</p>
        <span className="rounded-[6px] border border-[#2b2b2b] px-2 py-[3px] text-[10.5px] text-[#9a9a9a]">Connect</span>
      </div>
      <div className="mt-3 flex gap-1.5">
        {["SPF", "DKIM", "DMARC"].map((t) => (
          <span key={t} className="flex items-center gap-1 rounded-full border border-[#2e2e2e] px-2 py-[3px] text-[10.5px] text-[#bdbdbd]">
            <Check />
            {t}
          </span>
        ))}
      </div>
    </div>
  );
}

export function PaceMock() {
  return (
    <div className={`${CARD} w-full max-w-[300px] p-4`}>
      <div className="grid grid-cols-2 rounded-[8px] border border-[#262626] p-[3px] text-[11.5px]">
        <span className="rounded-[6px] py-1.5 text-center text-[#7a7a7a]">Approve each</span>
        <span className="rounded-[6px] bg-[#2a2a2a] py-1.5 text-center font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">Autopilot</span>
      </div>
      <div className="mt-4 flex items-center justify-between text-[11.5px]">
        <span className="text-[#8a8a8a]">Daily limit</span>
        <span className="text-white">40 emails</span>
      </div>
      <div className="relative mt-2 h-[3px] rounded-full bg-[#262626]">
        <div className="absolute inset-y-0 left-0 w-[40%] rounded-full bg-[#e8e8e8]" />
        <div className="absolute left-[40%] top-1/2 size-[11px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#0f0f0f] bg-white" />
      </div>
      <p className="mt-4 text-[10.5px] text-[#6b6b6b]">Sends around 10:00 in each person&apos;s time zone</p>
    </div>
  );
}

export const MOCKS = { resume: UploadMock, inbox: InboxMock, pace: PaceMock } as const;
