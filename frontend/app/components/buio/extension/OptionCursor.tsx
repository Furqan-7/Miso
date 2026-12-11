"use client";

import { useRef } from "react";
import { PixelCursor, PixelRipple } from "../objects/PixelCursor";
import { useScrollProgress } from "../useScroll";
import { BrowserFrame, CARD, ExtensionHeading, PAGE_KINDS } from "./shared";

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ease = (x: number) => 1 - Math.pow(1 - x, 3);

const Bar = ({ w }: { w: number }) => <span className="block h-[5px] rounded-full bg-[#1f1f1f]" style={{ width: w }} />;

const PAGES = {
  profile: {
    url: "linkedin.com/in/maya-chen",
    page: (
      <div className="px-6 pt-6">
        <span className="block size-[38px] rounded-full bg-[#232323]" />
        <p className="mt-3 text-[15px] font-medium tracking-[-0.02em] text-white">Maya Chen</p>
        <p className="mt-0.5 text-[11px] text-[#7a7a7a]">CTO at Paynest</p>
        <div className="mt-4 space-y-2"><Bar w={180} /><Bar w={140} /></div>
      </div>
    ),
    result: [
      ["Maya Chen · CTO", "text-white"],
      ["maya@paynest.io  ✓ 97%", "font-mono text-[#cfcfcf]"],
      ["Added to Paynest", "text-[#7a7a7a]"],
    ],
  },
  job: {
    url: "paynest.com/careers/frontend",
    page: (
      <div className="px-6 pt-6">
        <p className="font-mono text-[9.5px] text-[#555]">Careers / Engineering</p>
        <p className="mt-2 text-[15px] font-medium tracking-[-0.02em] text-white">Senior Frontend Engineer</p>
        <p className="mt-0.5 text-[11px] text-[#7a7a7a]">Remote · Full time</p>
        <div className="mt-4 space-y-2"><Bar w={190} /><Bar w={150} /><Bar w={170} /></div>
      </div>
    ),
    result: [
      ["Senior Frontend Engineer", "text-white"],
      ["Saved · scored 92", "text-[#cfcfcf]"],
      ["Draft ready for Maya Chen", "text-[#7a7a7a]"],
    ],
  },
  company: {
    url: "paynest.com",
    page: (
      <div className="px-6 pt-6">
        <div className="flex gap-4 text-[9.5px] text-[#555]"><span className="text-[#bdbdbd]">Paynest</span><span>Product</span><span>Team</span></div>
        <p className="mt-4 text-[17px] font-medium leading-[21px] tracking-[-0.03em] text-white">Payments for<br />small shops.</p>
        <div className="mt-4 space-y-2"><Bar w={160} /><Bar w={120} /></div>
      </div>
    ),
    result: [
      ["3 people found", "text-white"],
      ["Maya Chen, CTO · best match", "text-[#cfcfcf]"],
      ["maya@paynest.io  ✓", "font-mono text-[#7a7a7a]"],
    ],
  },
} as const;

/** One window: the cursor travels to the extension icon, clicks, and the result drops in. */
function Window({ kind, q }: { kind: keyof typeof PAGES; q: number }) {
  const data = PAGES[kind];
  const move = ease(clamp(q / 0.45));
  const click = clamp((q - 0.45) / 0.3);
  const lit = q > 0.5;
  const shown = q > 0.58;
  const at = (e: number) => ({ left: `calc(${(1 - e) * 46}% + ${e * 100}% - ${e * 26}px)`, top: 130 - e * 111 });
  const trail = [0.16, 0.1, 0.05].map((d) => ease(clamp(q / 0.45 - d * 2)));
  return (
    <BrowserFrame url={data.url} lit={lit}>
      <div className="relative h-[236px]">
        {data.page}
        <div
          className={`${CARD} absolute inset-x-2.5 bottom-2.5 p-3 transition-[opacity,transform] duration-500 ease-out ${
            shown ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0"
          }`}
        >
          {data.result.map(([t, cls]) => (
            <p key={t} className={`text-[11px] leading-[17px] ${cls}`}>
              {t}
            </p>
          ))}
        </div>
      </div>
      <div className="pointer-events-none absolute inset-x-0 -top-[38px] bottom-0">
        {move < 1 &&
          trail.map((e, i) => (
            <PixelCursor key={i} className="absolute" style={{ ...at(e), opacity: e > 0 && e < move ? 0.18 - i * 0.05 : 0 }} />
          ))}
        <div className="absolute" style={{ ...at(move), opacity: q >= 1 ? 0 : q > 0 ? 1 : 0.9, transition: "opacity 400ms" }}>
          <PixelRipple t={click} className="absolute -left-[32px] -top-[32px]" />
          <PixelCursor style={{ transform: `scale(${click > 0 && click < 0.25 ? 0.88 : 1})`, transformOrigin: "0 0" }} />
        </div>
      </div>
    </BrowserFrame>
  );
}

/** Option C: a pixel cursor clicks the extension on a profile, a job post and a company site, in turn. */
export function ExtensionCursor() {
  const row = useRef<HTMLDivElement>(null);
  const p = useScrollProgress(row, { from: 0.8, to: 0.1 });
  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <ExtensionHeading center />
      <div ref={row} className="mt-[80px] grid gap-6 md:grid-cols-3">
        {(["job", "profile", "company"] as const).map((kind, i) => {
          const k = PAGE_KINDS.find((x) => x.key === kind)!;
          return (
            <div key={kind}>
              <Window kind={kind} q={clamp(p * 3.2 - i)} />
              <h3 className="mt-6 text-[17px] font-medium tracking-[-0.03em] text-white">{k.title}</h3>
              <p className="mt-2 text-[13px] leading-[20px] text-[#a8a8a8]">{k.body}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
