"use client";

import { MOCKS, STAGE_BG, STEPS, SetupHeading, fmt, useInView } from "./shared";

/** Option C: three ruled cells, each step with a small view of that screen in the product. */
export function SetupCards() {
  const [ref, seen] = useInView<HTMLDivElement>(0.25);
  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <SetupHeading center />
      <div ref={ref} className="mt-[88px] grid border-y border-[#191919] md:grid-cols-3">
        {STEPS.map((s, i) => {
          const Mock = MOCKS[s.key];
          return (
            <div key={s.key} className={`flex flex-col border-[#191919] ${i > 0 ? "border-t md:border-l md:border-t-0" : ""}`}>
              <div className="flex h-[280px] items-center justify-center px-8" style={{ backgroundImage: STAGE_BG, backgroundSize: "100% 100%, 8px 8px" }}>
                <div
                  className={`flex w-full justify-center transition-[opacity,transform] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${seen ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"}`}
                  style={{ transitionDelay: seen ? `${i * 180}ms` : "0ms" }}
                >
                  <Mock />
                </div>
              </div>
              <div className="border-t border-[#191919] px-8 pb-10 pt-7">
                <p className="flex items-center justify-between font-mono text-[11px] text-[#666]">
                  <span>Step 0{i + 1}</span>
                  <span>≈ {fmt(s.seconds)}</span>
                </p>
                <h3 className="mt-3 text-[20px] font-medium tracking-[-0.035em] text-white">{s.title}</h3>
                <p className="mt-2 text-[13.5px] leading-[21px] text-[#a8a8a8]">{s.body}</p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
