/*
 * Class strings for the pages outside the app (sign in, sign up, legal, 404), copied from the landing
 * page so they look the same. See components/site/README.md for where each one comes from.
 */

/** Where the logo and "Home" links go: the landing page. */
export const HOME = "/";

/** Page canvas and type: the landing's background, Inter at its text size, no optical sizing. */
export const PAGE = "min-h-dvh bg-[#0f0f0f] font-sans text-[#ededed] antialiased [font-optical-sizing:none]";

const BUTTON = "inline-flex items-center justify-center gap-1.5 rounded-[7px] border font-semibold tracking-[-0.01em] whitespace-nowrap";

/** White metal: the main action. */
export const PRIMARY = `${BUTTON} h-[36px] border-white/70 bg-[linear-gradient(180deg,#ffffff_0%,#f1f1f1_40%,#d2d2d2_100%)] px-[16px] text-[11.5px] text-[#161616] shadow-[0_2px_10px_rgba(0,0,0,0.55),inset_0_-1px_0_rgba(0,0,0,0.12)] transition-[filter] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:brightness-100`;

/** Dark with a 1px top highlight. */
export const SECONDARY = `${BUTTON} h-[36px] border-[#2b2b2b] bg-[#1d1d1d] px-[14px] text-[11.5px] text-[#ededed] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] transition-colors hover:bg-[#252525]`;

/** In place of a button, for something that isn't there yet. */
export const SOON = `${BUTTON} h-[36px] cursor-default border-[#2b2b2b] bg-[#1d1d1d] px-[14px] text-[11.5px] text-[#8a8a8a]`;

/** Mid-grey metal, the nav's "Sign up". */
export const SILVER = `${BUTTON} h-[36px] border-[#5b5b5f] bg-[linear-gradient(180deg,#78787c_0%,#5a5a5e_45%,#434346_100%)] px-[15px] text-[11.5px] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_1px_2px_rgba(0,0,0,0.6)] transition-[filter] hover:brightness-110`;

/** A link inside running text. */
export const TEXT_LINK = "text-[#e8e8e8] underline decoration-[#4a4a4a] underline-offset-[3px] transition-colors hover:text-white hover:decoration-[#8a8a8a]";

/** A form field, in the landing's card colours. */
export const FIELD =
  "block h-[40px] w-full rounded-[7px] border border-[#2b2b2b] bg-[#141414] px-3 text-[14px] tracking-[-0.01em] text-[#ededed] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] outline-none transition-[border-color,box-shadow] placeholder:text-[#5f5f5f] focus:border-[#5b5b5f] focus:ring-[3px] focus:ring-white/[0.06]";

export const LABEL = "text-[12px] font-medium tracking-[-0.01em] text-[#bcbcbc]";
