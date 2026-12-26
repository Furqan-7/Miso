/* FAQ: the questions people ask before they connect their inbox, and the section heading. */

import { AUTOPILOT_RULES, PLAN_LIMITS } from "shared";

const { pro, trial } = PLAN_LIMITS;

export type FaqItem = { q: string; a: string; short: string };

export const FAQS: FaqItem[] = [
  {
    q: "Is Miso free?",
    a: `On your laptop, yes. You install it, add your own Claude, Gemini or OpenAI key, and pay only that company for the AI you use. Online it's $${pro.priceMonthlyUsd} a month with the AI included, and your first ${trial.aiEmails} AI emails are free.`,
    short: `FREE OR $${pro.priceMonthlyUsd}`,
  },
  {
    q: "Laptop or online: what's the difference?",
    a: "It's the same Miso. On your laptop everything is kept on your computer, which has to be awake for emails to go out. Online there's nothing to install, and it goes on working while your laptop is closed.",
    short: "SAME MISO",
  },
  {
    q: "Who can read my emails?",
    a: "On your laptop, nobody at Miso: they stay on your computer. Online, the text of an email leaves our database a day after it was sent or read, and your resume is encrypted. Either way, the AI company sees what it needs to write for you.",
    short: "NOT KEPT",
  },
  {
    q: "Will my inbox get flagged as spam?",
    a: "Nobody can promise it won't, but Miso keeps the risk low: every email leaves from your own Gmail or Outlook. Miso checks that your address is set up right, starts a new inbox with 5 emails a day, spaces them out, and pauses when too many come back.",
    short: "LOW RISK",
  },
  {
    q: "How does it find the right person's email?",
    a: "It reads the company's team page, public GitHub activity and job posts, works out what their addresses look like (first@ or f.last@), then asks their mail server. Some won't say, so you always see if an address is confirmed or a best guess.",
    short: "CONFIRMED OR NOT",
  },
  {
    q: "Do I have to approve every email?",
    a: `At first, yes, and each one waits five minutes in case you change your mind. Autopilot unlocks after ${AUTOPILOT_RULES.approvals} emails you approved with few changes, and it still shows you every tenth one.`,
    short: "YOUR CALL",
  },
  {
    q: "Can the AI make things up about me?",
    a: "Every claim in a draft is traced to your resume or to a page Miso read, and you see the source next to it. Claims without one are taken out, and if you add one yourself, Miso asks before it goes out.",
    short: "SOURCES SHOWN",
  },
  {
    q: "What does the Chrome extension do?",
    a: "On a job post, a LinkedIn profile or a company's site, one click saves it, finds the right person and writes the first email. It also fills in application forms, and you press submit. It only looks at a page when you click it.",
    short: "ONE CLICK",
  },
  {
    q: "What about LinkedIn?",
    a: "LinkedIn doesn't allow automated access, so Miso never scrapes it. Miso writes the connection note, and you send it yourself.",
    short: "NO SCRAPING",
  },
  {
    q: "Can my college use it?",
    a: "Yes. The College plan gives every student the online version, with invite codes and a dashboard that counts each student's applications at every stage. It never shows their emails or replies.",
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
