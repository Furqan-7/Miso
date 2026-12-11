import Link from "next/link";
import { DitherGlobe } from "./DitherGlobe";

export function Hero() {
  return (
    <section className="relative overflow-hidden">
      <div className="relative z-10 flex flex-col items-center px-6 pt-[clamp(140px,18.6vw,268px)] text-center">
        <h1 className="text-[clamp(32px,3.2vw,46px)] font-medium leading-[1.04] tracking-[-0.045em]">
          <span className="block text-white">Stop sending forms.</span>
          <span className="block text-[#a9a9a9]">Start conversations.</span>
        </h1>
        <p className="mt-[22px] text-[15px] leading-[23px] tracking-[-0.01em] text-[#bcbcbc]">
          Personal emails to the people who hire,
          <br />
          sent from your own inbox at a human pace.
        </p>
        <Link
          href="/auth/signup"
          className="mt-[31px] flex h-[36px] items-center rounded-[7px] border border-white/70 bg-[linear-gradient(180deg,#ffffff_0%,#f1f1f1_40%,#d2d2d2_100%)] px-[16px] text-[11px] font-semibold tracking-[-0.01em] text-[#161616] shadow-[0_2px_10px_rgba(0,0,0,0.55),inset_0_-1px_0_rgba(0,0,0,0.12)] transition-[filter] hover:brightness-105"
        >
          Get started
        </Link>
      </div>
      <DitherGlobe className="relative z-0 -mt-[min(89px,6.18vw)] block h-[min(346px,24.03vw)] w-full" />
    </section>
  );
}
