/*
 * How it works: the steps and the heading.
 */

import { AUTOPILOT_RULES } from "shared";

export const STEPS = [
  {
    key: "resume",
    title: "Upload your resume",
    body: "Skills, projects and experience are pulled out in seconds. Add GitHub and your portfolio for more.",
    seconds: 40,
  },
  {
    key: "inbox",
    title: "Connect your inbox",
    body: "Gmail or Outlook. Every email goes out from your own address, and Miso checks that your domain is set up for it.",
    seconds: 50,
  },
  {
    key: "pace",
    title: "Choose your pace",
    body: `Approve each email yourself. Once ${AUTOPILOT_RULES.approvals} have gone out with few changes, Pro can put a campaign on autopilot.`,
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
        Upload once, connect your inbox and choose how hands-on you want to be.
      </p>
    </div>
  );
}
