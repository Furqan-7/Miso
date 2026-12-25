"use client";

import { useRef } from "react";
import { PLAN_LIMITS } from "shared";
import type { Online } from "@/app/services/api";
import { Receipt, type ReceiptRow } from "../objects/Receipt";
import { useScrollProgress } from "../useScroll";
import { PricingHeading, TierButton, tiers, type Tier } from "./shared";

/** A laptop's plan has numbers nobody reaches where there's no limit. */
const n = (x: number, per: string) => (x > 100_000 ? "No limit" : `${x.toLocaleString("en-US")} a ${per}`);
const yes = (b: boolean) => (b ? "Yes" : "No");

function rowsFor(key: Tier["key"]): ReceiptRow[] {
  const l = PLAN_LIMITS[key];
  const own = key === "local";
  return [
    ["Runs on", own ? "Your computer" : "Our server"],
    ["The AI", own ? "Your own key" : "Included"],
    ["AI emails", n(l.aiEmails, "month")],
    ["Sends", n(l.dailySends, "day")],
    ["Address checks", n(l.emailVerificationsPerMonth, "month")],
    ["Inboxes", String(l.mailboxes)],
    ["Autopilot", yes(l.autopilot)],
    ["Bulk + A/B tests", yes(l.bulkCampaigns && l.abTesting)],
    ["WhatsApp alerts", yes(l.whatsappNotifications)],
  ];
}

/** Pricing: each way to get Miso prints out as a till receipt, the free one on white paper. */
export function Pricing({ online }: { online: Online }) {
  const row = useRef<HTMLDivElement>(null);
  const p = useScrollProgress(row, { from: 0.9, to: 0.3 });
  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <PricingHeading />
      <div ref={row} className="mt-[80px] grid gap-10 md:grid-cols-3 md:gap-8">
        {tiers(online).map((t, i) => (
          <div key={t.key} className="flex flex-col">
            <div className="flex items-baseline justify-between px-[12px]">
              <h3 className="text-[17px] font-medium tracking-[-0.03em] text-white">{t.name}</h3>
              <span className="text-[13px] text-[#a8a8a8]">{t.note}</span>
            </div>
            <Receipt className="mt-4" title={t.name} rows={rowsFor(t.key)} total={t.total} light={t.featured} p={(p - i * 0.12) / 0.64} />
            <p className="mb-4 mt-5 px-[12px] text-[13.5px] text-[#b5b5b5]">{t.blurb}</p>
            <TierButton tier={t} className="mx-[12px] mt-auto" />
          </div>
        ))}
      </div>
      <p className="mt-10 px-[12px] text-[12.5px] leading-[19px] text-[#8a8a8a]">
        AI emails are whatever the AI writes for you: emails, follow-ups, cover letters, LinkedIn notes, tailored resumes and company pages. On a laptop, {PLAN_LIMITS.local.dailySends} sends a day is a safety limit, because a personal
        inbox that sends more gets marked as spam.
      </p>
    </section>
  );
}
