"use client";

import { useRef } from "react";
import { PLAN_LIMITS } from "shared";
import { Receipt, type ReceiptRow } from "../objects/Receipt";
import { useScrollProgress } from "../useScroll";
import { PricingHeading, TIERS, TierButton } from "./shared";

const n = (x: number) => x.toLocaleString("en-US");
const yes = (b: boolean) => (b ? "YES" : "—");

function rowsFor(key: "free" | "pro" | "college"): ReceiptRow[] {
  const l = PLAN_LIMITS[key];
  const rows: ReceiptRow[] = [
    ["SENDS / DAY", String(l.dailySends)],
    ["AI DRAFTS / MO", n(l.monthlyAiDrafts)],
    ["EMAIL CHECKS / MO", n(l.emailVerificationsPerMonth)],
    ["INBOXES", String(l.mailboxes)],
    ["AUTOPILOT", yes(l.autopilot)],
    ["BULK + A/B TESTS", yes(l.bulkCampaigns && l.abTesting)],
    ["WHATSAPP ALERTS", yes(l.whatsappNotifications)],
  ];
  rows.push(["SEATS", l.seats ? `UP TO ${l.seats}` : "1"]);
  return rows;
}

const TOTAL = { free: "$0.00", pro: `$${PLAN_LIMITS.pro.priceMonthlyUsd}.00 / MO`, college: "PER SEAT" };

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
            <div className="flex items-baseline justify-between px-[14px]">
              <h3 className="text-[17px] font-medium tracking-[-0.03em] text-white">{t.name}</h3>
              <span className="text-[12.5px] text-[#7a7a7a]">{t.price === "Per seat" ? "for placement cells" : `${t.price} ${t.note}`}</span>
            </div>
            <Receipt
              className="mt-4"
              title={`${t.name.toUpperCase()} PLAN`}
              rows={rowsFor(t.key)}
              total={TOTAL[t.key]}
              light={t.featured}
              p={(p - i * 0.12) / 0.64}
            />
            <p className="mt-5 px-[14px] text-[13px] text-[#8a8a8a]">{t.blurb}</p>
            <TierButton tier={t} className="mx-[14px] mt-4" />
          </div>
        ))}
      </div>
    </section>
  );
}
