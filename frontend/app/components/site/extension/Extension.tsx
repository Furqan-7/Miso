"use client";

import { useRef } from "react";
import { useScrollProgress } from "../useScroll";
import { BrowserFrame, ExtensionHeading, PAGE_KINDS, PopupMock } from "./shared";

const H = 442;

/** Fields the extension reads off the page, with where they sit (px from the top of the page). */
const FIELDS = [
  { key: "title", top: 108, h: 40 },
  { key: "company", top: 170, h: 20 },
  { key: "description", top: 222, h: 82 },
] as const;

function Brackets({ on, label }: { on: boolean; label: string }) {
  const c = "absolute size-[9px] border-[#e8e8e8]";
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute -inset-x-3 -inset-y-[6px] transition-[opacity,scale] duration-500 ease-out ${
        on ? "scale-100 opacity-100" : "scale-[1.06] opacity-0"
      }`}
    >
      <span className={`${c} left-0 top-0 border-l border-t`} />
      <span className={`${c} right-0 top-0 border-r border-t`} />
      <span className={`${c} bottom-0 left-0 border-b border-l`} />
      <span className={`${c} bottom-0 right-0 border-b border-r`} />
      <span className="absolute left-[calc(100%+10px)] top-[-7px] hidden whitespace-nowrap sm:block font-mono text-[9.5px] leading-[14px] text-[#bdbdbd]">{label}</span>
    </span>
  );
}

/** Chrome extension: a scan line sweeps the careers page, locks onto the fields it reads, then the popup opens. */
export function Extension() {
  const frame = useRef<HTMLDivElement>(null);
  const p = useScrollProgress(frame, { from: 0.85, to: 0.2 });
  const beam = Math.min(1, p / 0.5);
  const y = beam * H;
  const locked = (k: (typeof FIELDS)[number]["key"]) => {
    const f = FIELDS.find((x) => x.key === k)!;
    return y > f.top + f.h * 0.6;
  };
  const step = p < 0.55 ? 0 : Math.min(6, Math.floor((p - 0.55) / 0.05) + 1);

  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <ExtensionHeading />
      <div ref={frame} className="mt-[80px]">
        <BrowserFrame url="paynest.com/careers/senior-frontend-engineer" lit={p > 0.52}>
          <div className="relative overflow-hidden" style={{ height: H }}>
            <div className="absolute inset-x-0 top-0 h-full max-w-[640px]">
              <div className="absolute left-5 right-5 top-[24px] sm:left-10 sm:right-10 flex items-center gap-6 text-[11.5px] text-[#6b6b6b]">
                <span className="font-medium text-[#cfcfcf]">Paynest</span>
                <span>Product</span>
                <span>Pricing</span>
                <span className="text-[#bdbdbd]">Careers</span>
              </div>
              <p className="absolute left-5 top-[82px] sm:left-10 font-mono text-[10.5px] text-[#5a5a5a]">Careers / Engineering</p>
              <div className="absolute left-5 top-[108px] sm:left-10">
                <h3 className="whitespace-nowrap text-[22px] font-medium leading-[40px] tracking-[-0.04em] text-white sm:text-[30px]">Senior Frontend Engineer</h3>
                <Brackets on={locked("title")} label="title" />
              </div>
              <div className="absolute left-5 top-[170px] sm:left-10">
                <p className="text-[12.5px] leading-5 text-[#9a9a9a]">Paynest · Remote · Full time</p>
                <Brackets on={locked("company")} label="company" />
              </div>
              <div className="absolute left-5 right-5 top-[222px] sm:left-10 sm:right-10 sm:max-w-[480px]">
                <p className="text-[12.5px] font-medium text-[#d8d8d8]">About the role</p>
                <p className="mt-2 text-[12px] leading-[19px] text-[#8a8a8a]">
                  We&apos;re rebuilding checkout for small shops. You&apos;ll own the web app end to end, work
                  with two engineers and the CTO, and ship to real merchants every week.
                </p>
                <Brackets on={locked("description")} label="description" />
              </div>
              <div className="absolute left-5 right-5 top-[338px] space-y-2.5 sm:left-10 sm:right-10">
                {[300, 360, 250].map((w) => (
                  <span key={w} className="block h-[6px] max-w-full rounded-full bg-[#1e1e1e]" style={{ width: w }} />
                ))}
              </div>
              <span className="absolute left-5 top-[392px] sm:left-10 rounded-[7px] bg-[#e8e8e8] px-3.5 py-1.5 text-[11.5px] font-medium text-[#111]">
                Apply
              </span>
            </div>

            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 transition-opacity duration-500"
              style={{ top: y - 90, height: 90, opacity: beam > 0 && beam < 1 ? 1 : 0 }}
            >
              <div className="h-full bg-[linear-gradient(to_bottom,rgba(255,255,255,0),rgba(255,255,255,0.05))]" />
              <div className="h-px bg-[#e8e8e8] shadow-[0_0_14px_2px_rgba(255,255,255,0.35)]" />
            </div>

            <div
              className={`absolute right-6 top-3 hidden transition-[opacity,translate] duration-500 ease-out md:block ${
                p > 0.52 ? "translate-y-0 opacity-100" : "-translate-y-2 opacity-0"
              }`}
            >
              <PopupMock step={step} />
            </div>
          </div>
        </BrowserFrame>
        <PopupMock className="mx-auto mt-6 md:hidden" />
      </div>

      <div className="grid border-b border-[#191919] md:grid-cols-2 lg:grid-cols-4">
        {PAGE_KINDS.map((k, i) => (
          <div key={k.key} className={`border-[#191919] px-8 py-8 lg:border-t-0 ${i ? "border-t" : ""} ${i % 2 ? "md:border-l" : "lg:border-l"} ${i === 1 ? "md:border-t-0" : ""} ${i === 0 ? "lg:border-l-0" : ""}`}>
            <h3 className="text-[17px] font-medium tracking-[-0.03em] text-white">{k.title}</h3>
            <p className="mt-2 text-[13px] leading-[20px] text-[#a8a8a8]">{k.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
