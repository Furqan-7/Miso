/* Inbox safety: the safeguards that already run in the app, and the section heading. */

export const SAFEGUARDS = [
  { key: "dns", title: "Domain checks", body: "SPF, DKIM and DMARC are checked when you connect, with a guide to fix anything missing." },
  { key: "warmup", title: "Warm-up", body: "A new inbox starts at 5 emails a day and grows about 20% a day up to your limit." },
  { key: "spacing", title: "Human spacing", body: "90 seconds to 7 minutes between sends. Never a burst." },
  { key: "spam", title: "A last check", body: "Right person, job still open, address confirmed, no answer yet, nothing that looks like spam. If one fails, the email is held and you see why." },
  { key: "health", title: "Health score", body: "Bounces and complaints lower your daily limit. If they keep coming, the inbox pauses itself and tells you why." },
  { key: "pause", title: "Undo and pause", body: "Every approved email waits five minutes, so you can take it back. Or stop every send with one click." },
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
