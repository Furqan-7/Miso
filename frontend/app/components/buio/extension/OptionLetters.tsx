"use client";

import { useRef } from "react";
import { LetterField } from "../objects/LetterField";
import { useScrollProgress } from "../useScroll";
import { ExtensionHeading, Logo, PAGE_KINDS } from "./shared";

const PAGE_TEXT =
  "Senior Frontend Engineer · Paynest · Remote · Full time · About the role · We're rebuilding checkout for small shops. " +
  "You'll own the web app end to end, work with two engineers and the CTO, and ship to real merchants every week. " +
  "Team · Maya Chen, CTO · Ravi Patel, Engineering · Lena Ortiz, Design · What you'll do · Apply · ";

const TARGETS = [
  { text: "Maya Chen, CTO", size: 28, tone: 255 },
  { text: "maya@paynest.io", size: 17, tone: 228 },
  { text: "verified · 97% · job saved", size: 11.5, tone: 140 },
  { text: "“The checkout rewrite at Paynest”", size: 13, tone: 190 },
];

const STAGES = ["Reads the page", "Finds the person", "Checks the email", "Writes the draft"];

/** Option B: the page's own letters lift out of the text and assemble into the contact and draft. */
export function ExtensionLetters() {
  const panel = useRef<HTMLDivElement>(null);
  const p = useScrollProgress(panel, { from: 0.85, to: 0.2 });
  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <ExtensionHeading />
      <div ref={panel} className="relative mt-[80px] border border-[#191919]">
        <div className="flex items-center gap-2.5 border-b border-[#191919] px-5 py-3">
          <Logo lit={p > 0.08} />
          <span className="font-mono text-[11px] text-[#777]">paynest.com/careers/senior-frontend-engineer</span>
          <span className="ml-auto font-mono text-[11px] text-[#555]">{p > 0.08 ? "1 click" : ""}</span>
        </div>
        <LetterField p={p} source={PAGE_TEXT} targets={TARGETS} className="block h-[420px] w-full" />
        <div className="grid grid-cols-2 border-t border-[#191919] md:grid-cols-4">
          {STAGES.map((s, i) => {
            const on = p >= 0.12 + i * 0.16;
            return (
              <div key={s} className={`flex items-center gap-2.5 border-[#191919] px-5 py-3.5 ${i ? "border-l" : ""} ${i === 2 ? "max-md:border-l-0 max-md:border-t" : ""} ${i === 3 ? "max-md:border-t" : ""}`}>
                <span className={`size-[6px] rounded-full transition-colors duration-500 ${on ? "bg-[#e8e8e8]" : "bg-[#2e2e2e]"}`} />
                <span className={`font-mono text-[11px] transition-colors duration-500 ${on ? "text-[#d8d8d8]" : "text-[#555]"}`}>{s}</span>
              </div>
            );
          })}
        </div>
      </div>
      <div className="grid border-b border-[#191919] md:grid-cols-3">
        {PAGE_KINDS.map((k, i) => (
          <div key={k.key} className={`border-[#191919] px-8 py-8 ${i ? "border-t md:border-l md:border-t-0" : ""}`}>
            <h3 className="text-[17px] font-medium tracking-[-0.03em] text-white">{k.title}</h3>
            <p className="mt-2 text-[13px] leading-[20px] text-[#a8a8a8]">{k.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
