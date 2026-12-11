/* Pricing: the three plans (price from the real plan limits), the heading and the plan buttons. */

import Link from "next/link";
import { PLAN_LIMITS } from "shared";

const pro = PLAN_LIMITS.pro;

export type Tier = {
  key: "free" | "pro" | "college";
  name: string;
  price: string;
  note: string;
  blurb: string;
  cta: string;
  featured?: boolean;
};

export const TIERS: Tier[] = [
  {
    key: "free",
    name: "Free",
    price: "$0",
    note: "forever",
    blurb: "For trying it on a handful of companies.",
    cta: "Start free",
  },
  {
    key: "pro",
    name: "Pro",
    price: `$${pro.priceMonthlyUsd}`,
    note: "a month",
    blurb: "For a steady, serious search.",
    cta: "Go Pro",
    featured: true,
  },
  {
    key: "college",
    name: "College",
    price: "Per seat",
    note: "for placement cells",
    blurb: "One admin, every student's pipeline.",
    cta: "Set up your college",
  },
];

export function PricingHeading() {
  return (
    <div>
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
