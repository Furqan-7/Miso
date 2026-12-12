/* Inbox safety: the safeguards that already run in the app, and the section heading. */

export const SAFEGUARDS = [
  { key: "dns", title: "Domain checks", body: "SPF, DKIM and DMARC are checked when you connect, with a guide to fix anything missing." },
  { key: "warmup", title: "Warm-up", body: "A new inbox starts at 5 emails a day and grows about 20% a day up to your limit." },
  { key: "spacing", title: "Human spacing", body: "90 seconds to 7 minutes between sends. Never a burst." },
  { key: "spam", title: "Spam check", body: "Every draft is scored for spam triggers before it can go out." },
  { key: "health", title: "Health score", body: "Bounces and spam placement lower your daily limit on their own." },
  { key: "pause", title: "One-click pause", body: "Stop every send at once. A bounced address is never emailed again." },
] as const;

export function SafetyHeading() {
  return (
    <div>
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
