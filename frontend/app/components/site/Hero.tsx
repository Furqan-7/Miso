import { DitherGlobe } from "./DitherGlobe";
import { Ways } from "./Ways";

export function Hero({ open }: { open: boolean }) {
  return (
    <section className="relative overflow-hidden">
      <div className="relative z-10 flex flex-col items-center px-6 pt-[clamp(72px,8.4vw,128px)] text-center">
        <h1 className="text-[clamp(32px,3.2vw,46px)] font-medium leading-[1.04] tracking-[-0.045em]">
          <span className="block text-white">Stop sending forms.</span>
          <span className="block text-[#a9a9a9]">Start conversations.</span>
        </h1>
        <p className="mt-[22px] text-[15px] leading-[23px] tracking-[-0.01em] text-[#bcbcbc]">
          Personal emails to the people who hire,
          <br />
          sent from your own inbox at a human pace.
        </p>
        <Ways open={open} className="mt-[31px]" />
      </div>
      <DitherGlobe className="relative z-0 -mt-[min(89px,6.18vw)] block h-[min(346px,24.03vw)] w-full" />
    </section>
  );
}
