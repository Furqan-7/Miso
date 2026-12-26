/*
 * Product visuals for the deep-dive section, and its heading.
 * Monochrome on purpose: white for what matters, greys for the rest, like the rest of the page.
 * The company and people are example data.
 */

const CARD = "rounded-[10px] border border-[#232323] bg-[#141414] shadow-[0_20px_60px_-20px_rgba(0,0,0,0.8)]";

function Check({ className = "" }: { className?: string }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden className={className}>
      <path d="M2.5 6.2 5 8.5l4.5-5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ScoreMock() {
  const score = 92;
  const c = 2 * Math.PI * 34;
  return (
    <div className={`${CARD} w-full max-w-[400px] p-5`}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[11px] text-[#7a7a7a]">Paynest · Remote · Seed</p>
          <p className="mt-1 text-[15px] font-medium tracking-[-0.01em] text-white">Senior Frontend Engineer</p>
          <p className="mt-1 text-[11px] text-[#7a7a7a]">Found on Ashby · also on YC</p>
        </div>
        <div className="relative size-[78px] shrink-0">
          <svg viewBox="0 0 80 80" className="size-full -rotate-90" aria-hidden>
            <circle cx="40" cy="40" r="34" fill="none" stroke="#262626" strokeWidth="3" />
            <circle cx="40" cy="40" r="34" fill="none" stroke="#e8e8e8" strokeWidth="3" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - score / 100)} />
          </svg>
          <span className="absolute inset-0 flex items-center justify-center text-[22px] font-medium tracking-[-0.03em] text-white">{score}</span>
        </div>
      </div>
      <ul className="mt-5 space-y-2.5 border-t border-[#222] pt-4">
        {["Matches your Next.js and PostgreSQL", "Remote, as you prefer", "12 people, so you'd ship from week one", "Posted 2 days ago, no signs of a scam"].map((r) => (
          <li key={r} className="flex items-center gap-2.5 text-[12.5px] text-[#bdbdbd]">
            <span className="flex size-[18px] items-center justify-center rounded-full border border-[#333] text-[#e8e8e8]">
              <Check />
            </span>
            {r}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function VerifyMock() {
  const rows = [
    { email: "maya@paynest.io", state: "Confirmed", ok: true },
    { email: "maya.chen@paynest.io", state: "Doesn't exist", ok: false },
    { email: "mchen@paynest.io", state: "Doesn't exist", ok: false },
  ];
  return (
    <div className={`${CARD} w-full max-w-[400px] p-5`}>
      <div className="flex items-center gap-3">
        <span className="flex size-[38px] items-center justify-center rounded-full bg-[#262626] text-[13px] font-medium text-white">MC</span>
        <div>
          <p className="text-[14px] font-medium tracking-[-0.01em] text-white">Maya Chen</p>
          <p className="text-[11.5px] text-[#7a7a7a]">CTO, Paynest · from the team page</p>
        </div>
      </div>
      <div className="mt-4 space-y-1.5">
        {rows.map((r) => (
          <div
            key={r.email}
            className={`flex items-center justify-between rounded-[7px] border px-3 py-2 ${r.ok ? "border-[#3a3a3a] bg-[#1c1c1c]" : "border-[#1f1f1f]"}`}
          >
            <span className={`font-mono text-[11.5px] ${r.ok ? "text-white" : "text-[#5f5f5f] line-through decoration-[#444]"}`}>{r.email}</span>
            <span className={`flex items-center gap-1 text-[11px] ${r.ok ? "text-[#e8e8e8]" : "text-[#5f5f5f]"}`}>
              {r.ok && <Check />}
              {r.state}
            </span>
          </div>
        ))}
      </div>
      <p className="mt-3.5 text-[11px] text-[#6b6b6b]">
        Addresses at Paynest look like <span className="font-mono text-[#a8a8a8]">firstname@paynest.io</span>
      </p>
    </div>
  );
}

export function DraftMock() {
  const hl = "rounded-[3px] bg-white/[0.09] px-[3px] text-white";
  return (
    <div className={`${CARD} w-full max-w-[400px] overflow-hidden`}>
      <div className="space-y-1.5 border-b border-[#222] px-5 py-3.5 text-[11.5px]">
        <p className="text-[#6b6b6b]">
          To <span className="ml-2 font-mono text-[#bdbdbd]">maya@paynest.io</span>
        </p>
        <p className="text-[#6b6b6b]">
          Subject <span className="ml-2 text-[#e8e8e8]">Checkout at Paynest</span>
        </p>
      </div>
      <div className="px-5 py-4 text-[12.5px] leading-[1.65] text-[#a8a8a8]">
        <p>Hi Maya,</p>
        <p className="mt-2">
          <span className={hl}>Congrats on the seed round.</span> I built <span className={hl}>ShopSmart, a Stripe checkout in Next.js</span> that
          cut drop-off by a third, which sounds close to what you&apos;re shipping next.
        </p>
        <p className="mt-2">Worth a 15-minute chat this week?</p>
      </div>
      <div className="flex items-center justify-between border-t border-[#222] px-5 py-3 text-[11px] text-[#6b6b6b]">
        <span>From your Gmail</span>
        <span className="text-[#bdbdbd]">Sends Tue 10:00 her time</span>
      </div>
    </div>
  );
}

export function RepliesMock() {
  const rows = [
    { tag: "Interested", from: "Maya Chen", text: "Would love to chat next week.", draft: true, strong: true },
    { tag: "Referral", from: "Sam Ortiz", text: "Looping in our hiring lead.", draft: true },
    { tag: "Resume", from: "Priya Nair", text: "Can you send your resume?", draft: true },
    { tag: "Away", from: "Leo Park", text: "Out until Monday.", draft: false },
  ];
  return (
    <div className={`${CARD} w-full max-w-[400px] p-2`}>
      {rows.map((r, i) => (
        <div key={r.from} className={`flex items-center gap-3 rounded-[7px] px-3 py-2.5 ${i === 0 ? "bg-[#1c1c1c]" : ""}`}>
          <span
            className={`w-[74px] shrink-0 rounded-full border px-2 py-[3px] text-center text-[10.5px] ${r.strong ? "border-[#e8e8e8] text-white" : "border-[#333] text-[#9a9a9a]"}`}
          >
            {r.tag}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-medium text-[#e8e8e8]">{r.from}</p>
            <p className="truncate text-[11.5px] text-[#7a7a7a]">{r.text}</p>
          </div>
          <span className={`hidden shrink-0 text-[10.5px] sm:block ${r.draft ? "text-[#bdbdbd]" : "text-[#555]"}`}>{r.draft ? "Draft ready" : "Follow-up paused"}</span>
        </div>
      ))}
    </div>
  );
}

export const DEEP_DIVE = [
  {
    key: "jobs",
    eyebrow: "Jobs",
    title: "Jobs that fit you, in one list.",
    body: "Miso looks at ten sources, like Greenhouse, Lever, Ashby and Y Combinator. Each job gets a score from 0 to 100 and the reasons behind it. Scams and dead postings are marked.",
    Mock: ScoreMock,
  },
  {
    key: "people",
    eyebrow: "People",
    title: "The person who's hiring.",
    body: "Miso finds the founder, CTO or hiring manager and works out their email address. You always see whether it's confirmed or a best guess.",
    Mock: VerifyMock,
  },
  {
    key: "emails",
    eyebrow: "Emails",
    title: "An email that sounds like you.",
    body: "It opens with something real about the company and your closest project. Every claim comes from your resume or a page you can open. You read it, change it and approve it.",
    Mock: DraftMock,
  },
  {
    key: "replies",
    eyebrow: "Replies",
    title: "Follow-ups that know when to stop.",
    body: "No answer? Miso follows up on day 3, 7 and 14, around 10 in the morning their time. When somebody replies, it stops and drafts your answer.",
    Mock: RepliesMock,
  },
] as const;

export function DeepDiveHeading({ center = false }: { center?: boolean }) {
  return (
    <div className={center ? "text-center" : ""}>
      <h2 className="text-[34px] font-medium leading-[40px] tracking-[-0.045em]">
        <span className="block text-white">Miso does the slow parts.</span>
        <span className="block text-[#a9a9a9]">You keep the last word.</span>
      </h2>
      <p className="mt-[24px] text-[14.5px] leading-5 tracking-[-0.01em] text-[#bcbcbc]">
        From finding the job to answering the reply. Nothing goes out until you approve it.
      </p>
    </div>
  );
}

/** Faint dot grid with a glow rising from the bottom, the same light as the feature panel. */
export const STAGE_BG = [
  "radial-gradient(60% 55% at 50% 100%, rgba(255,255,255,0.07), rgba(255,255,255,0) 100%)",
  "radial-gradient(rgba(255,255,255,0.07) 1px, transparent 1px)",
].join(",");
