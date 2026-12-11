"use client";

import { useEffect, useState } from "react";
import { DEEP_DIVE, DeepDiveHeading, STAGE_BG } from "./Mockups";

const STEP_MS = 6000;

/** Option B: a list of features on the left drives one large stage on the right. */
export function DeepDiveTabs() {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = setTimeout(() => setActive((a) => (a + 1) % DEEP_DIVE.length), STEP_MS);
    return () => clearTimeout(id);
  }, [active, paused]);

  const { Mock } = DEEP_DIVE[active];

  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <DeepDiveHeading />
      <div
        className="mt-[88px] grid border-y border-[#191919] md:grid-cols-[400px_1fr]"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        <div className="divide-y divide-[#191919] md:border-r md:border-[#191919]">
          {DEEP_DIVE.map((f, i) => {
            const on = i === active;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setActive(i)}
                aria-pressed={on}
                className="relative block w-full py-7 pr-10 text-left"
              >
                <span className={`absolute left-0 top-0 h-full w-px ${on ? "bg-[#e8e8e8]" : "bg-transparent"}`} />
                <span className="flex items-center gap-3 pl-6 text-[12px] font-medium text-[#7a7a7a]">
                  <span className="font-mono text-[11px] text-[#555]">0{i + 1}</span>
                  {f.eyebrow}
                </span>
                <span className={`mt-2 block pl-6 text-[19px] font-medium tracking-[-0.035em] ${on ? "text-white" : "text-[#6f6f6f]"}`}>{f.title}</span>
                <span
                  className={`grid pl-6 transition-[grid-template-rows,opacity] duration-500 ${on ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}
                >
                  <span className="overflow-hidden">
                    <span className="mt-2 block text-[13.5px] leading-[21px] text-[#a8a8a8]">{f.body}</span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <div
          className="flex min-h-[460px] items-center justify-center px-8 py-12"
          style={{ backgroundImage: STAGE_BG, backgroundSize: "100% 100%, 8px 8px" }}
        >
          <div key={active} className="flex w-full justify-center animate-in fade-in slide-in-from-bottom-2 duration-500">
            <Mock />
          </div>
        </div>
      </div>
    </section>
  );
}
