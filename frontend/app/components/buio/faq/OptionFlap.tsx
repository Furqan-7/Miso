"use client";

import { useState } from "react";
import { SplitFlap } from "../objects/SplitFlap";
import { FAQS, FaqHeading } from "./shared";

const pad = (n: number) => String(n).padStart(2, "0");

/** Option A: an accordion of questions, with a split-flap board that flips to the short answer. */
export function FaqFlap() {
  const [open, setOpen] = useState<number | null>(0);
  const [last, setLast] = useState(0);
  const toggle = (i: number) => {
    setOpen(open === i ? null : i);
    setLast(i);
  };
  return (
    <section className="mx-auto grid max-w-[1144px] gap-14 px-6 md:grid-cols-[1fr_1.2fr] lg:px-0">
      <div>
        <FaqHeading />
        <div className="sticky top-[22vh] mt-[56px] hidden rounded-[12px] border border-[#1f1f1f] bg-[#121212] p-6 md:block">
          <div className="flex items-center justify-between font-mono text-[10.5px] tracking-[0.12em] text-[#7a7a7a]">
            <span>SHORT ANSWER</span>
            <span>
              Q{pad(last + 1)} / {pad(FAQS.length)}
            </span>
          </div>
          <SplitFlap text={FAQS[last].short} className="mt-5" />
          <p className="mt-5 text-[13px] leading-5 text-[#9a9a9a]">{FAQS[last].q}</p>
        </div>
      </div>

      <div className="border-t border-[#1f1f1f]">
        {FAQS.map((f, i) => {
          const isOpen = open === i;
          return (
            <div key={f.q} className="border-b border-[#1f1f1f]">
              <button
                type="button"
                onClick={() => toggle(i)}
                aria-expanded={isOpen}
                className="flex w-full items-center gap-5 py-5 text-left"
              >
                <span className="font-mono text-[11px] text-[#5f5f5f]">{pad(i + 1)}</span>
                <span className={`flex-1 text-[16px] tracking-[-0.02em] transition-colors ${isOpen ? "text-white" : "text-[#d0d0d0] hover:text-white"}`}>
                  {f.q}
                </span>
                <span className="relative size-[12px] shrink-0 text-[#9a9a9a]" aria-hidden>
                  <span className="absolute left-0 top-1/2 h-px w-full bg-current" />
                  <span className={`absolute left-1/2 top-0 h-full w-px bg-current transition-transform duration-300 ${isOpen ? "scale-y-0" : ""}`} />
                </span>
              </button>
              <div className={`grid transition-[grid-template-rows] duration-300 ease-out ${isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
                <div className="overflow-hidden">
                  <p className="pb-6 pl-[38px] pr-8 text-[14px] leading-[23px] text-[#b5b5b5]">{f.a}</p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
