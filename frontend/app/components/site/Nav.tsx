import Link from "next/link";
import { GitHubLink } from "./brand/GitHub";
import { Mark } from "./brand/Mark";

const LINKS = [
  { label: "Product", href: "#product" },
  { label: "How it works", href: "#how" },
  { label: "Follow-ups", href: "#follow-ups" },
  { label: "Safety", href: "#safety" },
  { label: "FAQ", href: "#faq" },
];

const TEXT_LINK = "hidden text-[13px] font-medium tracking-[-0.01em] text-[#e8e8e8] transition-colors hover:text-white sm:block";
const SILVER = "ml-[6px] flex h-[36px] items-center rounded-[7px] border border-[#5b5b5f] bg-[linear-gradient(180deg,#78787c_0%,#5a5a5e_45%,#434346_100%)] px-[15px] text-[11.5px] font-semibold tracking-[-0.01em] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_1px_2px_rgba(0,0,0,0.6)] transition-[filter] hover:brightness-110";

/** The bar at the top. Without an online version to sign in to, it leads to the one for a laptop. */
export function Nav({ open }: { open: boolean }) {
  return (
    <header className="relative z-20">
      <div className="relative mx-auto flex h-[62px] max-w-[1144px] items-center justify-between px-6 lg:px-0">
        <Link href="/" aria-label="Miso home" className="flex items-center gap-[9px] text-[22px] font-[450] leading-none tracking-[-0.03em] text-white">
          <Mark size={26} />
          miso
        </Link>

        <nav className="absolute left-[calc(50%-286px)] hidden items-center gap-[26px] lg:flex">
          {LINKS.map((l) => (
            <a
              key={l.label}
              href={l.href}
              className="flex items-center gap-[9px] text-[13px] font-medium tracking-[-0.01em] text-[#e8e8e8] transition-colors hover:text-white"
            >
              {l.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center">
          <a href="#pricing" className={TEXT_LINK}>
            Pricing
          </a>
          {open && (
            <Link href="/download" className={`ml-[20px] ${TEXT_LINK}`}>
              Download
            </Link>
          )}
          <GitHubLink className="mx-[6px]" />
          {open ? (
            <>
              <Link
                href="/auth/signin"
                className="flex h-[36px] items-center rounded-[7px] border border-[#2b2b2b] bg-[#1d1d1d] px-[14px] text-[11.5px] font-semibold tracking-[-0.01em] text-[#ededed] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] transition-colors hover:bg-[#252525]"
              >
                Sign in
              </Link>
              <Link href="/auth/signup" className={SILVER}>
                Sign up
              </Link>
            </>
          ) : (
            <Link href="/download" className={SILVER}>
              Get Miso
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
