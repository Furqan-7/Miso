/* The closing call to action and the site footer. */

import Link from "next/link";
import { GITHUB, ISSUES, LICENSE } from "@/app/lib/project";
import { GitHubMark } from "../brand/GitHub";
import { Mark } from "../brand/Mark";
import { Ways } from "../Ways";

export function CtaCopy({ open, center = false }: { open: boolean; center?: boolean }) {
  return (
    <div className={center ? "text-center" : ""}>
      <h2 className="text-[44px] font-medium leading-[48px] tracking-[-0.05em] md:text-[52px] md:leading-[56px]">
        <span className="block text-white">Your next job starts</span>
        <span className="block text-[#a9a9a9]">with one good email.</span>
      </h2>
      <p className={`mt-[22px] max-w-[440px] text-[15px] leading-[23px] tracking-[-0.01em] text-[#bcbcbc] ${center ? "mx-auto" : ""}`}>
        Upload your resume, connect your inbox, and wake up to jobs that fit you.
      </p>
      <Ways open={open} className={`mt-[30px] ${center ? "justify-center" : ""}`} />
    </div>
  );
}

const columns = (open: boolean) => [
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
    title: "Get Miso",
    links: [
      ["For your laptop", "/download"],
      ...(open ? [["Sign up online", "/auth/signup"], ["Sign in", "/auth/signin"]] : []),
      ["Pricing", "#pricing"],
      ["For colleges", "#pricing"],
      ["FAQ", "#faq"],
    ],
  },
  {
    title: "Open source",
    links: [
      ["Source code", GITHUB],
      ["Report a problem", ISSUES],
      ["Licence", LICENSE],
      ["Terms", "/terms"],
      ["Privacy", "/privacy"],
    ],
  },
];

export function SiteFooter({ open, className = "" }: { open: boolean; className?: string }) {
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
          <a href={GITHUB} target="_blank" rel="noreferrer" className="mt-5 flex w-fit items-center gap-2 text-[13px] text-[#bcbcbc] transition-colors hover:text-white">
            <GitHubMark size={16} /> Furqan-7/Miso
          </a>
        </div>
        {columns(open).map((c) => (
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
