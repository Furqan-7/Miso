/* FAQ: the questions people ask before they connect their inbox, and the section heading. */

import { PLAN_LIMITS } from "shared";

const free = PLAN_LIMITS.free;

export type Faq = { q: string; a: string; short: string };

export const FAQS: Faq[] = [
  {
    q: "Does Miso send email from its own servers?",
    a: "No. You connect your own Gmail or Outlook and every email goes out from your mailbox, at a human pace, with daily limits and 90 seconds to 7 minutes between sends.",
    short: "YOUR INBOX",
  },
  {
    q: "Will my inbox get flagged as spam?",
    a: "Miso checks your SPF, DKIM and DMARC records, warms a new inbox up from 5 emails a day, verifies every address before sending, drops bounces and lets you pause everything in one click.",
    short: "WARMED UP",
  },
  {
    q: "How does it find the right person's email?",
    a: "It reads the company's team page, public GitHub activity and job posts, learns the email pattern (like first@ or f.last@), then checks the mailbox exists before suggesting it, with a confidence score.",
    short: "VERIFIED",
  },
  {
    q: "Do I have to approve every email?",
    a: "By default, yes. Edit any draft or rewrite it in another tone. On Pro you can switch a campaign to autopilot once you trust the drafts.",
    short: "YOUR CALL",
  },
  {
    q: "What happens when someone replies?",
    a: "Follow-ups stop on their own and the reply is sorted: interested, a referral, asked for your resume, or a no. An out-of-office pushes the next follow-up back five days instead.",
    short: "IT STOPS",
  },
  {
    q: "What about LinkedIn?",
    a: "LinkedIn doesn't allow automated access, so Miso never scrapes it. The Chrome extension reads the profile or job you're looking at, and connection notes are written for you to send yourself.",
    short: "NO SCRAPING",
  },
  {
    q: "Is there a free plan?",
    a: `Yes. Free stays free, with ${free.dailySends} sends a day and ${free.monthlyAiDrafts} AI drafts a month, and no card. Pro is $${PLAN_LIMITS.pro.priceMonthlyUsd} a month when you want more.`,
    short: "$0 FOREVER",
  },
  {
    q: "Can my college use it?",
    a: "Yes. The College plan gives every student Pro features, with invite codes and a placement dashboard that shows each student's pipeline.",
    short: "PER SEAT",
  },
];

export function FaqHeading({ center = false }: { center?: boolean }) {
  return (
    <div className={center ? "text-center" : ""}>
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
