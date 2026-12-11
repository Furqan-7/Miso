"use client";

import { useRef } from "react";
import { PLAN_LIMITS } from "shared";
import { Receipt, type ReceiptRow } from "../objects/Receipt";
import { useScrollProgress } from "../useScroll";
import { PricingHeading, TIERS, TierButton } from "./shared";

const n = (x: number) => x.toLocaleString("en-US");
const yes = (b: boolean) => (b ? "Yes" : "No");

function rowsFor(key: "free" | "pro" | "college"): ReceiptRow[] {
  const l = PLAN_LIMITS[key];
  const rows: ReceiptRow[] = [
    ["Sends a day", String(l.dailySends)],
    ["AI drafts a month", n(l.monthlyAiDrafts)],
    ["Email checks a month", n(l.emailVerificationsPerMonth)],
    ["Inboxes", String(l.mailboxes)],
    ["Autopilot", yes(l.autopilot)],
    ["Bulk + A/B tests", yes(l.bulkCampaigns && l.abTesting)],
    ["WhatsApp alerts", yes(l.whatsappNotifications)],
  ];
  rows.push(["Seats", l.seats ? `up to ${l.seats}` : "1"]);
  return rows;
}

const TOTAL = { free: "$0", pro: `$${PLAN_LIMITS.pro.priceMonthlyUsd} / mo`, college: "Per seat" };

/** Option C: each plan prints out as a till receipt, Pro on white paper. */
export function PricingReceipts() {
  const row = useRef<HTMLDivElement>(null);
  const p = useScrollProgress(row, { from: 0.9, to: 0.3 });
  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <PricingHeading />
      <div ref={row} className="mt-[80px] grid gap-10 md:grid-cols-3 md:gap-8">
        {TIERS.map((t, i) => (
          <div key={t.key} className="flex flex-col">
            <div className="flex items-baseline justify-between px-[12px]">
              <h3 className="text-[17px] font-medium tracking-[-0.03em] text-white">{t.name}</h3>
              <span className="text-[13px] text-[#a8a8a8]">{t.price === "Per seat" ? "for placement cells" : `${t.price} ${t.note}`}</span>
            </div>
            <Receipt
              className="mt-4"
              title={`${t.name} plan`}
              rows={rowsFor(t.key)}
              total={TOTAL[t.key]}
              light={t.featured}
              p={(p - i * 0.12) / 0.64}
            />
            <p className="mt-5 px-[12px] text-[13.5px] text-[#b5b5b5]">{t.blurb}</p>
            <TierButton tier={t} className="mx-[12px] mt-4" />
          </div>
        ))}
      </div>
    </section>
  );
}
