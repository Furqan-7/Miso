import Link from "next/link";
import { GITHUB } from "@/app/lib/project";
import { GitHubLink } from "../site/brand/GitHub";
import { Mark } from "../site/brand/Mark";
import { HOME, SECONDARY, SILVER } from "./styles";

/** On somebody's own computer there's nothing to sign in to, buy or download. */
const LOCAL = process.env.MISO_EDITION === "local";

/** The mark and wordmark, as in the landing nav. */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <Link href={HOME} aria-label="Miso home" className={`flex w-fit items-center gap-[9px] text-[22px] font-[450] leading-none tracking-[-0.03em] text-white ${className}`}>
      <Mark size={26} />
      miso
    </Link>
  );
}

/** Top bar for pages outside the app: the logo, then the same buttons as on the landing page. */
export function PublicHeader({ open = true }: { open?: boolean }) {
  return (
    <header className="relative z-20">
      <div className="mx-auto flex h-[62px] max-w-[1144px] items-center justify-between px-6 lg:px-0">
        <Wordmark />
        <div className="flex items-center">
          <GitHubLink className="mr-[6px]" />
          {!LOCAL &&
            (open ? (
              <>
                <Link href="/auth/signin" className={SECONDARY}>
                  Sign in
                </Link>
                <Link href="/auth/signup" className={`ml-[6px] ${SILVER}`}>
                  Sign up
                </Link>
              </>
            ) : (
              <Link href="/download" className={SILVER}>
                Get Miso
              </Link>
            ))}
        </div>
      </div>
    </header>
  );
}

const LINKS = [
  ["Home", HOME],
  ...(LOCAL ? [] : [["Pricing", `${HOME}#pricing`], ["Download", "/download"]]),
  ["Source code", GITHUB],
  ["Terms", "/terms"],
  ["Privacy", "/privacy"],
];

/** One-line footer: copyright and the links people look for at the bottom of a page. */
export function PublicFooter({ className = "" }: { className?: string }) {
  return (
    <footer className={`mx-auto w-full max-w-[1144px] px-6 lg:px-0 ${className}`}>
      <div className="flex flex-col gap-3 border-t border-[#191919] py-6 text-[12px] text-[#5f5f5f] md:flex-row md:items-center md:justify-between">
        <span>© {new Date().getFullYear()} Miso. Every email goes from your own Gmail or Outlook.</span>
        <nav className="flex flex-wrap gap-x-5 gap-y-2">
          {LINKS.map(([label, href]) => (
            <Link key={label} href={href} className="text-[#8a8a8a] transition-colors hover:text-white">
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}
