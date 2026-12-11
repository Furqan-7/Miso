"use client";

import { useRef } from "react";
import { useScrollProgress } from "../useScroll";
import { STEPS, SetupHeading, fmt } from "./shared";

/**
 * How it works: three numbered steps on a track. The line draws across as the page scrolls, and
 * each step lights up when the line reaches it.
 */
export function HowItWorks() {
  const track = useRef<HTMLDivElement>(null);
  const p = useScrollProgress(track, { from: 0.85, to: 0.3 });
  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <SetupHeading />
      <div ref={track} className="relative mt-[96px]">
        <div className="absolute left-0 right-0 top-[6px] hidden h-px bg-[repeating-linear-gradient(90deg,#2a2a2a_0_3px,transparent_3px_8px)] md:block" />
        <div
          className="absolute left-0 top-[6px] hidden h-px bg-[#d9d9d9] shadow-[0_0_8px_rgba(255,255,255,0.35)] md:block"
          style={{ width: `${p * 100}%` }}
        >
          {p > 0.01 && p < 0.99 && (
            <span className="absolute -right-[4px] -top-[3.5px] size-[8px] rounded-full bg-white shadow-[0_0_12px_4px_rgba(255,255,255,0.35)]" />
          )}
        </div>
        <div className="grid gap-14 md:grid-cols-3 md:gap-12">
          {STEPS.map((s, i) => {
            // each column starts a third of the way along; reveal as the line arrives
            const on = p >= i / 3 + 0.01 || p === 1;
            return (
              <div key={s.key}>
                <span className="relative block size-[13px] rounded-full border border-[#555] bg-[#0f0f0f]">
                  <span className={`absolute inset-[3px] rounded-full bg-white transition-opacity duration-300 ${on ? "opacity-100" : "opacity-0"}`} />
                </span>
                <p
                  className={`mt-10 text-[64px] font-medium leading-none tracking-[-0.06em] text-transparent transition-[-webkit-text-stroke-color] duration-700 [-webkit-text-stroke-width:1px] ${on ? "[-webkit-text-stroke-color:#9a9a9a]" : "[-webkit-text-stroke-color:#333]"}`}
                >
                  0{i + 1}
                </p>
                <div className={`transition-[opacity,transform,filter] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${on ? "translate-y-0 opacity-100 blur-0" : "translate-y-4 opacity-0 blur-[3px]"}`}>
                  <h3 className="mt-6 text-[20px] font-medium tracking-[-0.035em] text-white">{s.title}</h3>
                  <p className="mt-2.5 max-w-[320px] text-[14px] leading-[22px] text-[#a8a8a8]">{s.body}</p>
                  <p className="mt-5 font-mono text-[11px] text-[#666]">≈ {fmt(s.seconds)}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
