/* Pricing: the three plans, read from the real plan limits, plus the heading and buttons. */

import Link from "next/link";
import { PLAN_LIMITS } from "shared";

const free = PLAN_LIMITS.free;
const pro = PLAN_LIMITS.pro;
const college = PLAN_LIMITS.college;
const n = (x: number) => x.toLocaleString("en-US");

export type Tier = {
  key: "free" | "pro" | "college";
  name: string;
  price: string;
  note: string;
  blurb: string;
  cta: string;
  featured?: boolean;
  sends: number;
  items: string[];
};

export const TIERS: Tier[] = [
  {
    key: "free",
    name: "Free",
    price: "$0",
    note: "forever",
    blurb: "For trying it on a handful of companies.",
    cta: "Start free",
    sends: free.dailySends,
    items: [
      `${free.dailySends} sends a day`,
      `${free.monthlyAiDrafts} AI drafts a month`,
      `${free.emailVerificationsPerMonth} email checks a month`,
      `${free.mailboxes} inbox, you approve every send`,
      "Daily job feed and scoring",
    ],
  },
  {
    key: "pro",
    name: "Pro",
    price: `$${pro.priceMonthlyUsd}`,
    note: "a month",
    blurb: "For a steady, serious search.",
    cta: "Go Pro",
    featured: true,
    sends: pro.dailySends,
    items: [
      `${pro.dailySends} sends a day`,
      `${n(pro.monthlyAiDrafts)} AI drafts a month`,
      `${n(pro.emailVerificationsPerMonth)} email checks a month`,
      `${pro.mailboxes} inboxes, autopilot and bulk campaigns`,
      "A/B subject tests and WhatsApp reply alerts",
    ],
  },
  {
    key: "college",
    name: "College",
    price: "Per seat",
    note: "for placement cells",
    blurb: "One admin, every student's pipeline.",
    cta: "Set up your college",
    sends: college.dailySends,
    items: [
      `Pro features, ${college.dailySends} sends a day per student`,
      "Invite codes for each batch",
      "Alumni referral finder",
      "Placement dashboard",
      `Up to ${college.seats} seats`,
    ],
  },
];

export function PricingHeading({ center = false }: { center?: boolean }) {
  return (
    <div className={center ? "text-center" : ""}>
      <h2 className="text-[34px] font-medium leading-[40px] tracking-[-0.045em]">
        <span className="block text-white">Start free.</span>
        <span className="block text-[#a9a9a9]">Pay when it works.</span>
      </h2>
      <p className="mt-[24px] text-[14.5px] leading-5 tracking-[-0.01em] text-[#bcbcbc]">
        Every plan sends from your own inbox, with the same safety limits.
      </p>
    </div>
  );
}

const BTN = "flex h-[36px] items-center justify-center rounded-[7px] px-[16px] text-[11.5px] font-semibold tracking-[-0.01em]";

export function TierButton({ tier, className = "" }: { tier: Tier; className?: string }) {
  return (
    <Link
      href="/auth/signup"
      className={`${BTN} ${
        tier.featured
          ? "border border-white/70 bg-[linear-gradient(180deg,#ffffff_0%,#f1f1f1_40%,#d2d2d2_100%)] text-[#161616] shadow-[0_2px_10px_rgba(0,0,0,0.55),inset_0_-1px_0_rgba(0,0,0,0.12)] hover:brightness-105"
          : "border border-[#2b2b2b] bg-[#1d1d1d] text-[#ededed] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] hover:bg-[#252525]"
      } ${className}`}
    >
      {tier.cta}
    </Link>
  );
}

export function Tick() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden className="mt-[4px] shrink-0 text-[#cfcfcf]">
      <path d="M2.5 6.2 5 8.5l4.5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
