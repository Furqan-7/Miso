import Link from "next/link";

const LINKS = [
  { label: "Product", menu: true },
  { label: "Resources", menu: true },
  { label: "Company", menu: true },
  { label: "Customers", menu: false },
  { label: "Overview", menu: false },
];

function Plus() {
  return (
    <svg width="9" height="9" viewBox="0 0 9 9" fill="none" aria-hidden className="text-[#8c8c8c]">
      <path d="M4.5 0.5v8M0.5 4.5h8" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}

export function BuioNav() {
  return (
    <header className="relative z-20">
      <div className="relative mx-auto flex h-[62px] max-w-[1144px] items-center justify-between px-6 lg:px-0">
        <Link href="/buio" className="flex items-start text-[22px] font-[450] leading-none tracking-[-0.03em] text-white">
          buio<span className="ml-[1px] -mt-[1px] text-[17px] font-semibold leading-none">®</span>
        </Link>

        <nav className="absolute left-[calc(50%-286px)] hidden items-center gap-[26px] lg:flex">
          {LINKS.map((l) => (
            <a
              key={l.label}
              href="#"
              className="flex items-center gap-[9px] text-[13px] font-medium tracking-[-0.01em] text-[#e8e8e8] transition-colors hover:text-white"
            >
              {l.label}
              {l.menu && <Plus />}
            </a>
          ))}
        </nav>

        <div className="flex items-center">
          <a href="#" className="mr-[20px] hidden text-[13px] font-medium tracking-[-0.01em] text-[#e8e8e8] hover:text-white sm:block">
            Buy Buio
          </a>
          <a
            href="#"
            className="flex h-[36px] items-center rounded-[7px] border border-[#2b2b2b] bg-[#1d1d1d] px-[14px] text-[11.5px] font-semibold tracking-[-0.01em] text-[#ededed] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] transition-colors hover:bg-[#252525]"
          >
            Sign in
          </a>
          <a
            href="#"
            className="ml-[6px] flex h-[36px] items-center rounded-[7px] border border-[#5b5b5f] bg-[linear-gradient(180deg,#78787c_0%,#5a5a5e_45%,#434346_100%)] px-[15px] text-[11.5px] font-semibold tracking-[-0.01em] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_1px_2px_rgba(0,0,0,0.6)] transition-[filter] hover:brightness-110"
          >
            Sign up
          </a>
        </div>
      </div>
    </header>
  );
}
