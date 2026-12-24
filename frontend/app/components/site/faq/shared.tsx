/* FAQ: the questions people ask before they connect their inbox, and the section heading. */

import { AUTOPILOT_RULES, PLAN_LIMITS } from "shared";

const free = PLAN_LIMITS.free;

export type FaqItem = { q: string; a: string; short: string };

export const FAQS: FaqItem[] = [
  {
    q: "Does Miso send email from its own servers?",
    a: "No. You connect your own Gmail or Outlook and every email goes out from your mailbox, at a human pace, with daily limits and 90 seconds to 7 minutes between sends.",
    short: "YOUR INBOX",
  },
  {
    q: "Will my inbox get flagged as spam?",
    a: "Nobody can promise it won't, but Miso keeps the risk low: it checks your SPF, DKIM and DMARC records, warms a new inbox up from 5 emails a day, spaces them out, and pauses the inbox when too many bounce.",
    short: "WARMED UP",
  },
  {
    q: "How does it find the right person's email?",
    a: "It reads the company's team page, public GitHub activity and job posts, learns the email pattern (like first@ or f.last@), then asks the mail server. Some won't say, so you always see if an address is confirmed or a best guess.",
    short: "CONFIRMED OR NOT",
  },
  {
    q: "Do I have to approve every email?",
    a: `At first, yes, and each one waits five minutes in case you change your mind. On Pro, autopilot unlocks after ${AUTOPILOT_RULES.approvals} emails you approved with few changes, and it still shows you every tenth one.`,
    short: "YOUR CALL",
  },
  {
    q: "Can the AI make things up about me?",
    a: "Every claim in a draft is traced to your resume or to a page Miso read, and you see the source next to it. Claims without one are taken out, and if you add one yourself, Miso asks before it goes out.",
    short: "SOURCES SHOWN",
  },
  {
    q: "What happens when someone replies?",
    a: "Follow-ups stop on their own and the reply is sorted: interested, a referral, asked for your resume, or a no, with an answer drafted for you. An out-of-office only moves the next follow-up until they're back.",
    short: "IT STOPS",
  },
  {
    q: "What about LinkedIn?",
    a: "LinkedIn doesn't allow automated access, so Miso never scrapes it. The Chrome extension reads the profile or job you're looking at when you click it, and connection notes are written for you to send yourself.",
    short: "NO SCRAPING",
  },
  {
    q: "Is there a free plan?",
    a: `Yes. Free stays free, with ${free.dailySends} sends a day and ${free.monthlyAiDrafts} AI drafts a month, and no card. Pro is $${PLAN_LIMITS.pro.priceMonthlyUsd} a month when you want more.`,
    short: "$0 FOREVER",
  },
  {
    q: "Can my college use it?",
    a: "Yes. The College plan gives every student Pro's features, with invite codes and a dashboard that counts each student's applications at every stage. It never shows their emails or replies.",
    short: "PER SEAT",
  },
];

export function FaqHeading() {
  return (
    <div className="text-center">
      <h2 className="text-[34px] font-medium leading-[40px] tracking-[-0.045em]">
        <span className="block text-white">Questions,</span>
        <span className="block text-[#a9a9a9]">answered.</span>
      </h2>
      <p className="mt-[24px] text-[14.5px] leading-5 tracking-[-0.01em] text-[#bcbcbc]">
        What people ask before they connect their inbox.
      </p>
    </div>
  );
}
