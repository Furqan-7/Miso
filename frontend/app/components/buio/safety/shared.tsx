/* Inbox safety: the safeguards that already run in the app, and the section heading. */

export const SAFEGUARDS = [
  { key: "dns", title: "Domain checks", body: "SPF, DKIM and DMARC are checked when you connect, with a guide to fix anything missing." },
  { key: "warmup", title: "Warm-up", body: "A new inbox starts at 5 emails a day and grows about 20% a day up to your limit." },
  { key: "spacing", title: "Human spacing", body: "90 seconds to 7 minutes between sends. Never a burst." },
  { key: "spam", title: "Spam check", body: "Every draft is scored for spam triggers before it can go out." },
  { key: "health", title: "Health score", body: "Bounces and spam placement lower your daily limit on their own." },
  { key: "pause", title: "One-click pause", body: "Stop every send at once. A bounced address is never emailed again." },
] as const;

export function SafetyHeading({ center = false }: { center?: boolean }) {
  return (
    <div className={center ? "text-center" : ""}>
      <h2 className="text-[34px] font-medium leading-[40px] tracking-[-0.045em]">
        <span className="block text-white">Your inbox, protected.</span>
        <span className="block text-[#a9a9a9]">Every send, checked.</span>
      </h2>
      <p className="mt-[24px] text-[14.5px] leading-5 tracking-[-0.01em] text-[#bcbcbc]">
        Cold email goes out from your real address, so Miso treats that address like it matters.
      </p>
    </div>
  );
}

export function SafeguardGrid({ cols = 3 }: { cols?: 2 | 3 }) {
  return (
    <div className={`grid border-y border-[#191919] sm:grid-cols-2 ${cols === 3 ? "md:grid-cols-3" : ""}`}>
      {SAFEGUARDS.map((s, i) => (
        <div
          key={s.key}
          className={`border-[#191919] px-8 py-8 ${i >= (cols === 3 ? 3 : 2) ? "md:border-t" : ""} ${i % cols ? "md:border-l" : ""} max-md:border-t max-md:first:border-t-0`}
        >
          <p className="font-mono text-[11px] text-[#555]">0{i + 1}</p>
          <h3 className="mt-3 text-[17px] font-medium tracking-[-0.03em] text-white">{s.title}</h3>
          <p className="mt-2 text-[13px] leading-[20px] text-[#a8a8a8]">{s.body}</p>
        </div>
      ))}
    </div>
  );
}

export const PANEL_BG = {
  backgroundImage:
    "radial-gradient(60% 55% at 50% 100%, rgba(255,255,255,0.06), rgba(255,255,255,0) 100%), radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)",
  backgroundSize: "100% 100%, 8px 8px",
};
