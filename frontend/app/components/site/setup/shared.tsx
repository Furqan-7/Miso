/*
 * How it works: the steps and the heading.
 */

export const STEPS = [
  {
    key: "resume",
    title: "Upload your resume",
    body: "Skills, projects and experience are pulled out in seconds. Add GitHub and your portfolio for more.",
    seconds: 40,
  },
  {
    key: "email",
    title: "Connect your email",
    body: "Gmail or Outlook. Every email goes out from your own address, so people see your name and answer you there.",
    seconds: 50,
  },
  {
    key: "approve",
    title: "Approve your first email",
    body: "Pick a job and read the email Miso wrote. Change what you like. Nothing leaves without your yes.",
    seconds: 90,
  },
] as const;

export const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export function SetupHeading({ center = false }: { center?: boolean }) {
  return (
    <div className={center ? "text-center" : ""}>
      <h2 className="text-[34px] font-medium leading-[40px] tracking-[-0.045em]">
        <span className="block text-white">Set up in three minutes.</span>
        <span className="block text-[#a9a9a9]">You stay in charge.</span>
      </h2>
      <p className="mt-[24px] text-[14.5px] leading-5 tracking-[-0.01em] text-[#bcbcbc]">
        Three steps to your first email.
      </p>
    </div>
  );
}
