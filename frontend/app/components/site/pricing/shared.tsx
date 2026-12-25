/* Pricing: the ways to get Miso (numbers from the real plan limits), the heading and the plan buttons. */

import Link from "next/link";
import { PLAN_LIMITS, type Plan } from "shared";
import type { Online } from "@/app/services/api";

const { pro, trial } = PLAN_LIMITS;

export type Tier = {
  key: Exclude<Plan, "trial">;
  name: string;
  note: string;
  /** What the receipt adds up to. */
  total: string;
  blurb: string;
  cta: string;
  href: string;
  featured?: boolean;
};

/** What each way costs. The online ones say "Coming soon" until there's something to sign up for. */
export function tiers({ open, payments }: Online): Tier[] {
  const soon = { cta: "Coming soon", href: "" };
  return [
    {
      key: "local",
      name: "On your laptop",
      note: "free and open source",
      total: "$0",
      blurb: "The whole of Miso on your own computer. You add your own AI key and pay that company for what you use.",
      cta: "Get it for your laptop",
      href: "/download",
      featured: true,
    },
    {
      key: "pro",
      name: "Online",
      note: `$${pro.priceMonthlyUsd} a month`,
      total: `$${pro.priceMonthlyUsd} / mo`,
      blurb: `Nothing to install, and the AI is included. Your first ${trial.aiEmails} AI emails are free, without a card.${open && !payments ? " You can't pay here yet: that comes soon." : ""}`,
      ...(open ? { cta: "Try it online", href: "/auth/signup" } : soon),
    },
    {
      key: "college",
      name: "College",
      note: "for placement cells",
      total: "Per seat",
      blurb: "Online for every student, with one admin who sees how far each application got.",
      ...(open ? { cta: "Set up your college", href: "/auth/signup" } : soon),
    },
  ];
}

export function PricingHeading() {
  return (
    <div>
      <h2 className="text-[34px] font-medium leading-[40px] tracking-[-0.045em]">
        <span className="block text-white">Free on your laptop.</span>
        <span className="block text-[#a9a9a9]">Or online for ${pro.priceMonthlyUsd} a month.</span>
      </h2>
      <p className="mt-[24px] max-w-[560px] text-[14.5px] leading-5 tracking-[-0.01em] text-[#bcbcbc]">
        It&apos;s the same Miso. Run it yourself with your own AI key, or let us run it with everything included. Both send from your own inbox, with the same safety checks.
      </p>
    </div>
  );
}

const BTN = "flex h-[36px] items-center justify-center rounded-[7px] px-[16px] text-[11.5px] font-semibold tracking-[-0.01em]";
const DARK = "border border-[#2b2b2b] bg-[#1d1d1d] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]";

export function TierButton({ tier, className = "" }: { tier: Tier; className?: string }) {
  if (!tier.href) return <p className={`${BTN} ${DARK} text-[#8a8a8a] ${className}`}>{tier.cta}</p>;
  return (
    <Link
      href={tier.href}
      className={`${BTN} ${
        tier.featured
          ? "border border-white/70 bg-[linear-gradient(180deg,#ffffff_0%,#f1f1f1_40%,#d2d2d2_100%)] text-[#161616] shadow-[0_2px_10px_rgba(0,0,0,0.55),inset_0_-1px_0_rgba(0,0,0,0.12)] hover:brightness-105"
          : `${DARK} text-[#ededed] hover:bg-[#252525]`
      } ${className}`}
    >
      {tier.cta}
    </Link>
  );
}
