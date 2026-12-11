/* The closing call to action and the site footer. */

import Link from "next/link";
import { Mark } from "../brand/Mark";

export function CtaCopy({ center = false }: { center?: boolean }) {
  return (
    <div className={center ? "text-center" : ""}>
      <h2 className="text-[44px] font-medium leading-[48px] tracking-[-0.05em] md:text-[52px] md:leading-[56px]">
        <span className="block text-white">Your next job starts</span>
        <span className="block text-[#a9a9a9]">with one good email.</span>
      </h2>
      <p className={`mt-[22px] max-w-[440px] text-[15px] leading-[23px] tracking-[-0.01em] text-[#bcbcbc] ${center ? "mx-auto" : ""}`}>
        Upload your resume, connect your inbox, and wake up to drafts worth sending.
      </p>
      <div className={`mt-[30px] flex items-center gap-2 ${center ? "justify-center" : ""}`}>
        <Link
          href="/auth/signup"
          className="flex h-[38px] items-center rounded-[7px] border border-white/70 bg-[linear-gradient(180deg,#ffffff_0%,#f1f1f1_40%,#d2d2d2_100%)] px-[18px] text-[12px] font-semibold tracking-[-0.01em] text-[#161616] shadow-[0_2px_10px_rgba(0,0,0,0.55),inset_0_-1px_0_rgba(0,0,0,0.12)] transition-[filter] hover:brightness-105"
        >
          Get started free
        </Link>
        <Link
          href="/auth/signin"
          className="flex h-[38px] items-center rounded-[7px] border border-[#2b2b2b] bg-[#1d1d1d] px-[16px] text-[12px] font-semibold tracking-[-0.01em] text-[#ededed] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] transition-colors hover:bg-[#252525]"
        >
          Sign in
        </Link>
      </div>
    </div>
  );
}

const COLS = [
  {
    title: "Product",
    links: [
      ["Features", "#product"],
      ["How it works", "#how"],
      ["Follow-ups", "#follow-ups"],
      ["Inbox safety", "#safety"],
      ["Chrome extension", "#extension"],
    ],
  },
  {
    title: "Plans",
    links: [
      ["Pricing", "#pricing"],
      ["FAQ", "#faq"],
      ["For colleges", "#pricing"],
    ],
  },
  {
    title: "Account",
    links: [
      ["Sign in", "/auth/signin"],
      ["Create account", "/auth/signup"],
    ],
  },
];

export function SiteFooter({ className = "" }: { className?: string }) {
  return (
    <footer className={`mx-auto max-w-[1144px] px-6 lg:px-0 ${className}`}>
      <div className="grid gap-12 border-t border-[#191919] pt-14 md:grid-cols-[1.6fr_1fr_1fr_1fr]">
        <div>
          <p className="flex items-center gap-[9px] text-[22px] font-[450] leading-none tracking-[-0.03em] text-white">
            <Mark size={26} />
            miso
          </p>
          <p className="mt-4 max-w-[280px] text-[13px] leading-[20px] text-[#8a8a8a]">
            Sends only from your own inbox, at a human pace. You approve every email until you switch on autopilot.
          </p>
        </div>
        {COLS.map((c) => (
          <div key={c.title}>
            <p className="text-[12px] font-medium text-[#e8e8e8]">{c.title}</p>
            <ul className="mt-4 space-y-2.5">
              {c.links.map(([label, href]) => (
                <li key={label}>
                  <Link href={href} className="text-[13px] text-[#8a8a8a] transition-colors hover:text-white">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="mt-14 flex flex-col gap-2 border-t border-[#191919] py-6 text-[12px] text-[#5f5f5f] md:flex-row md:items-center md:justify-between">
        <span>© {new Date().getFullYear()} Miso</span>
        <span>Every email goes from your own Gmail or Outlook.</span>
      </div>
    </footer>
  );
}
