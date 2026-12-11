"use client";

import { useRef } from "react";
import { HalftoneHill } from "../objects/HalftoneHill";
import { useScrollProgress } from "../useScroll";
import { PricingHeading, TIERS, Tick, TierButton } from "./shared";

/** Option B: the three plans as cards, standing on a halftone hill that rises behind Pro. */
export function PricingHalftone() {
  const area = useRef<HTMLDivElement>(null);
  const p = useScrollProgress(area, { from: 0.95, to: 0.35 });
  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <PricingHeading center />
      <div ref={area} className="relative mt-[30px] pt-[230px]">
        <HalftoneHill
          p={p}
          className="pointer-events-none absolute inset-x-0 top-0 block h-[440px] w-full [mask-image:linear-gradient(to_bottom,black_60%,transparent)]"
        />
        <div className="relative grid gap-4 md:grid-cols-3 md:items-end">
          {TIERS.map((t) => (
            <div
              key={t.key}
              className={`flex flex-col rounded-[12px] border bg-[#111] p-7 ${
                t.featured ? "border-[#3a3a3a] shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)] md:pb-10" : "border-[#222]"
              }`}
            >
              <div className="flex items-center gap-2">
                <h3 className="text-[17px] font-medium tracking-[-0.03em] text-white">{t.name}</h3>
                {t.featured && <span className="rounded-full border border-[#3a3a3a] px-2 py-[1px] text-[10.5px] text-[#bdbdbd]">Recommended</span>}
              </div>
              <p className="mt-1 text-[13px] text-[#8a8a8a]">{t.blurb}</p>
              <p className="mt-6 flex items-baseline gap-2">
                <span className="text-[38px] font-medium leading-none tracking-[-0.05em] text-white">{t.price}</span>
                <span className="text-[12.5px] text-[#7a7a7a]">{t.note}</span>
              </p>
              <ul className="mt-7 space-y-2.5 border-t border-[#1f1f1f] pt-6">
                {t.items.map((it) => (
                  <li key={it} className="flex gap-2.5 text-[13px] leading-[19px] text-[#bcbcbc]">
                    <Tick />
                    {it}
                  </li>
                ))}
              </ul>
              <TierButton tier={t} className="mt-8" />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
