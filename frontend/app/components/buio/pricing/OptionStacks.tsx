"use client";

import { useRef } from "react";
import { IsoStack } from "../objects/IsoStack";
import { useScrollProgress } from "../useScroll";
import { PricingHeading, TIERS, Tick, TierButton } from "./shared";

const STACK = {
  free: { count: 1, grid: 1 },
  pro: { count: 5, grid: 1 },
  college: { count: 3, grid: 3 },
} as const;

/** Option A: a stack of plates over each plan: one for Free, a tall stack for Pro, a field of stacks for College. */
export function PricingStacks() {
  const row = useRef<HTMLDivElement>(null);
  const p = useScrollProgress(row, { from: 0.9, to: 0.35 });
  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <PricingHeading />
      <div ref={row} className="mt-[80px] grid border-y border-[#191919] md:grid-cols-3">
        {TIERS.map((t, i) => (
          <div
            key={t.key}
            className={`relative flex flex-col border-[#191919] px-8 pb-9 pt-6 ${i ? "border-t md:border-l md:border-t-0" : ""} ${
              t.featured ? "bg-[radial-gradient(70%_45%_at_50%_0%,rgba(255,255,255,0.05),rgba(255,255,255,0))]" : ""
            }`}
          >
            <div className="flex h-[210px] items-end justify-center">
              <IsoStack {...STACK[t.key]} p={p} featured={t.featured} className="h-[190px] w-[240px]" />
            </div>
            <div className="mt-6 flex items-center gap-2">
              <h3 className="text-[17px] font-medium tracking-[-0.03em] text-white">{t.name}</h3>
              {t.featured && <span className="rounded-full border border-[#3a3a3a] px-2 py-[1px] text-[10.5px] text-[#bdbdbd]">Recommended</span>}
            </div>
            <p className="mt-1 text-[13px] text-[#8a8a8a]">{t.blurb}</p>
            <p className="mt-6 flex items-baseline gap-2">
              <span className="text-[38px] font-medium leading-none tracking-[-0.05em] text-white">{t.price}</span>
              <span className="text-[12.5px] text-[#7a7a7a]">{t.note}</span>
            </p>
            <TierButton tier={t} className="mt-6" />
            <ul className="mt-7 space-y-2.5">
              {t.items.map((it) => (
                <li key={it} className="flex gap-2.5 text-[13px] leading-[19px] text-[#bcbcbc]">
                  <Tick />
                  {it}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
