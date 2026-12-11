/*
 * Chrome extension: what it does on each kind of page, the section heading, and the popup and
 * browser frame used by every option. The company and people are example data.
 */

export const PAGE_KINDS = [
  { key: "job", title: "Job posts", body: "On a careers page or job board, the role is saved, scored against your resume and drafted for." },
  { key: "profile", title: "Profiles", body: "On a LinkedIn profile, that person is added to the company with a verified email." },
  { key: "company", title: "Company sites", body: "On any company site, Miso finds the people worth writing to and picks the best one." },
] as const;

export function ExtensionHeading({ center = false }: { center?: boolean }) {
  return (
    <div className={center ? "text-center" : ""}>
      <h2 className="text-[34px] font-medium leading-[40px] tracking-[-0.045em]">
        <span className="block text-white">On the page you&apos;re reading.</span>
        <span className="block text-[#a9a9a9]">One click to a draft.</span>
      </h2>
      <p className={`mt-[24px] text-[14.5px] leading-5 tracking-[-0.01em] text-[#bcbcbc] ${center ? "mx-auto max-w-[520px]" : "max-w-[520px]"}`}>
        The Chrome extension reads the job, profile or company in front of you, finds the right person, checks
        their email and writes the first message.
      </p>
    </div>
  );
}

export const CARD = "rounded-[10px] border border-[#232323] bg-[#141414] shadow-[0_24px_70px_-20px_rgba(0,0,0,0.9)]";

export function Logo({ lit = false, className = "" }: { lit?: boolean; className?: string }) {
  return (
    <span
      className={`flex size-[20px] items-center justify-center rounded-[5px] border text-[11px] font-semibold leading-none transition-colors duration-300 ${
        lit ? "border-[#e8e8e8] bg-[#e8e8e8] text-[#111]" : "border-[#3a3a3a] text-[#9a9a9a]"
      } ${className}`}
    >
      m
    </span>
  );
}

function Check() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden>
      <path d="M2.5 6.2 5 8.5l4.5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The extension popup after one click. `step` reveals its rows one at a time (6 shows everything). */
export function PopupMock({ step = 6, className = "" }: { step?: number; className?: string }) {
  const row = (i: number) =>
    `transition-[opacity,transform] duration-500 ease-out ${step > i ? "translate-y-0 opacity-100" : "translate-y-1.5 opacity-0"}`;
  return (
    <div className={`${CARD} w-[300px] p-3.5 ${className}`}>
      <div className="flex items-center gap-2 border-b border-[#222] pb-2.5">
        <Logo lit />
        <span className="text-[12.5px] font-medium tracking-[-0.01em] text-white">Miso</span>
        <span className="ml-auto text-[10.5px] text-[#666]">Signed in</span>
      </div>
      <p className={`mt-2.5 text-[11px] text-[#7a7a7a] ${row(0)}`}>Job: Senior Frontend Engineer at Paynest</p>
      <div className={`mt-2.5 rounded-[8px] border border-[#222] px-3 py-2 ${row(1)}`}>
        <div className="flex items-center gap-2">
          <span className="text-[12.5px] font-medium text-white">Paynest</span>
          <span className="rounded-full border border-[#333] px-1.5 py-px text-[9.5px] text-[#9a9a9a]">job saved · 92</span>
        </div>
        <p className="mt-0.5 text-[10.5px] text-[#6b6b6b]">Payments for small shops</p>
      </div>
      <div className={`mt-2 rounded-[8px] border border-[#3a3a3a] bg-[#1b1b1b] px-3 py-2 ${row(2)}`}>
        <p className="text-[12px] text-white">Maya Chen · CTO</p>
        <div className="mt-0.5 flex items-center justify-between">
          <span className="font-mono text-[10.5px] text-[#cfcfcf]">maya@paynest.io</span>
          <span className="flex items-center gap-1 text-[10px] text-[#e8e8e8]">
            <Check />
            Verified · 97%
          </span>
        </div>
      </div>
      <div className={`mt-2.5 ${row(3)}`}>
        <p className="text-[10px] text-[#666]">Subject</p>
        <p className="mt-1 rounded-[6px] border border-[#222] px-2.5 py-1.5 text-[11.5px] text-[#e5e5e5]">The checkout rewrite at Paynest</p>
      </div>
      <div className={`mt-2 ${row(4)}`}>
        <p className="text-[10px] text-[#666]">Email</p>
        <p className="mt-1 rounded-[6px] border border-[#222] px-2.5 py-2 text-[11px] leading-[16px] text-[#bdbdbd]">
          Hi Maya, I saw Paynest is rebuilding checkout for small shops. I shipped a one-page checkout at my last
          team and cut drop-off by a third…
        </p>
      </div>
      <div className={`mt-3 flex items-center gap-2 ${row(5)}`}>
        <span className="rounded-[6px] border border-[#333] px-2.5 py-1 text-[11px] text-[#cfcfcf]">Copy</span>
        <span className="ml-auto text-[11px] text-white">Open in Miso →</span>
      </div>
    </div>
  );
}

/** A dark browser window with the extension's icon in the toolbar. */
export function BrowserFrame({
  url,
  lit = false,
  children,
  className = "",
}: {
  url: string;
  lit?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`overflow-hidden rounded-[12px] border border-[#222] bg-[#111] ${className}`}>
      <div className="flex h-[38px] items-center gap-3 border-b border-[#1d1d1d] bg-[#131313] px-3.5">
        <div className="flex gap-1.5">
          {[0, 1, 2].map((i) => (
            <span key={i} className="size-[9px] rounded-full bg-[#2a2a2a]" />
          ))}
        </div>
        <div className="mx-auto flex h-[22px] w-full max-w-[360px] items-center truncate rounded-[6px] bg-[#1a1a1a] px-3 font-mono text-[10.5px] text-[#777]">
          {url}
        </div>
        <Logo lit={lit} />
      </div>
      <div className="relative">{children}</div>
    </div>
  );
}
