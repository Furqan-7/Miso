/* Inbox safety: the safeguards that already run in the app, and the section heading. */

export const SAFEGUARDS = {
  start: { title: "Starts slowly", body: "A new inbox sends 5 emails a day at first, then about 20% more each day up to your limit." },
  spacing: { title: "Never in a burst", body: "There are 90 seconds to 7 minutes between two emails, like when a person sends them." },
  health: { title: "Stops when something's wrong", body: "When emails come back or people complain, Miso sends fewer. If it goes on, it pauses and tells you why." },
} as const;

export function SafetyHeading() {
  return (
    <div>
      <h2 className="text-[34px] font-medium leading-[40px] tracking-[-0.045em]">
        <span className="block text-white">Your inbox, protected.</span>
        <span className="block text-[#a9a9a9]">Every email, checked.</span>
      </h2>
      <p className="mt-[24px] max-w-[620px] text-[14.5px] leading-5 tracking-[-0.01em] text-[#bcbcbc]">
        Emails leave from your real address, so Miso is careful with it. Each one is checked right before it goes, and waits five minutes in case you change your mind.
      </p>
    </div>
  );
}
