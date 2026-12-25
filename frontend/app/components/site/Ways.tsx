import Link from "next/link";
import { PLAN_LIMITS } from "shared";

const CARD = "flex h-[54px] w-[152px] flex-col items-start justify-center gap-[3px] rounded-[9px] border pl-[13px] text-left tracking-[-0.01em] sm:w-[188px] sm:pl-[15px]";
const WHITE = "border-white/70 bg-[linear-gradient(180deg,#ffffff_0%,#f1f1f1_40%,#d2d2d2_100%)] text-[#161616] shadow-[0_2px_10px_rgba(0,0,0,0.55),inset_0_-1px_0_rgba(0,0,0,0.12)]";
const DARK = "border-[#2b2b2b] bg-[#1d1d1d] text-[#ededed] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]";
const TITLE = "text-[12.5px] font-semibold leading-none";
const PRICE = `$${PLAN_LIMITS.pro.priceMonthlyUsd} a month, all included`;

/** The two ways to use Miso, side by side: on your own laptop, or online. */
export function Ways({ open, className = "" }: { open: boolean; className?: string }) {
  return (
    <div className={`flex gap-2 ${className}`}>
      <Link href="/download" className={`${CARD} ${WHITE} transition-[filter] hover:brightness-105`}>
        <span className={TITLE}>On your laptop</span>
        <span className="text-[10.5px] leading-none text-[#4a4a4a]">Free, with your own AI key</span>
      </Link>
      {open ? (
        <Link href="/auth/signup" className={`${CARD} ${DARK} transition-colors hover:bg-[#252525]`}>
          <span className={TITLE}>Online</span>
          <span className="text-[10.5px] leading-none text-[#a8a8a8]">{PRICE}</span>
        </Link>
      ) : (
        <div className={`${CARD} ${DARK}`}>
          <span className={`${TITLE} text-[#bcbcbc]`}>Online: coming soon</span>
          <span className="text-[10.5px] leading-none text-[#a8a8a8]">{PRICE}</span>
        </div>
      )}
    </div>
  );
}
