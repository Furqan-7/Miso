import type { Metadata } from "next";
import Link from "next/link";
import { AI_COMPANIES, AI_PROVIDERS, PLAN_LIMITS } from "shared";
import { PublicFooter, PublicHeader } from "@/app/components/public/Chrome";
import { PAGE, PRIMARY, SECONDARY, SOON, TEXT_LINK } from "@/app/components/public/styles";
import { SystemIcon } from "@/app/components/site/brand/SystemIcon";
import { FROM_SOURCE, GITHUB } from "@/app/lib/project";
import { onlineNow } from "@/app/services/api";
import { newestRelease, type System } from "@/app/services/releases";

export const metadata: Metadata = {
  title: "Miso for your laptop",
  description: "Install Miso on Windows, Mac or Linux and use all of it for free with your own Claude, Gemini or OpenAI key. Your resume and emails stay on your computer.",
};

const SYSTEMS: { id: System; name: string; needs: string }[] = [
  { id: "windows", name: "Windows", needs: "Windows 10 or later, 64-bit" },
  { id: "mac", name: "Mac", needs: "macOS 13 or later" },
  { id: "linux", name: "Linux", needs: "64-bit, with a desktop" },
];

const STEPS = [
  { title: "Install it", body: "Open the file you downloaded. The database comes along, so there's nothing else to set up. Miso opens in your own browser." },
  { title: "Add your AI key", body: `Pick ${AI_PROVIDERS.map((p) => AI_COMPANIES[p].label).join(", ").replace(/, ([^,]*)$/, " or $1")}, paste the key and press “Test and save”. You set the most it may cost in a day.` },
  { title: "Connect your inbox", body: "Gmail and most other mailboxes connect with an app password: a password for Miso alone, which you can take back at any time." },
];

const GOOD_TO_KNOW = [
  "Your laptop has to be awake for emails to go out and replies to come in. When it wakes up, Miso catches up.",
  "You pay the AI company directly for what you use. Miso stops when your daily limit is reached.",
  `Miso has no server in the middle: your resume, your emails and your key are kept on your computer. What the AI needs to read goes straight to the company you picked.`,
  "Miso can't see whether somebody opened an email there, and a page you make for a company goes along as a PDF instead of a link.",
  "Many home connections don't allow the check whether an email address exists. Miso then shows it as not confirmed.",
];

/** The version for somebody's own computer: the installers, or how to run it until there are some. */
export default async function Page() {
  const [release, { open }] = await Promise.all([newestRelease(), onlineNow()]);
  return (
    <div className={PAGE}>
      <PublicHeader open={open} />
      <main className="mx-auto max-w-[1144px] px-6 pb-[120px] lg:px-0">
        <div className="pt-[88px] md:pt-[120px]">
          <h1 className="text-[40px] font-medium leading-[44px] tracking-[-0.05em] md:text-[52px] md:leading-[56px]">
            <span className="block text-white">Miso on your laptop.</span>
            <span className="block text-[#a9a9a9]">Free, with your own AI key.</span>
          </h1>
          <p className="mt-[24px] max-w-[560px] text-[15px] leading-[23px] tracking-[-0.01em] text-[#bcbcbc]">
            Everything Miso can do, without an account and without a monthly price. Your resume and your emails stay on your computer.
          </p>
        </div>

        <div className="mt-[64px] grid gap-4 md:grid-cols-3">
          {SYSTEMS.map(({ id, name, needs }) => {
            const files = release?.installers.filter((i) => i.system === id) ?? [];
            return (
              <section key={id} aria-label={name} className="flex flex-col rounded-[10px] border border-[#232323] bg-[#141414] p-6">
                <SystemIcon system={id} />
                <h2 className="mt-5 text-[17px] font-medium tracking-[-0.03em] text-white">{name}</h2>
                <p className="mt-1 text-[13px] text-[#8a8a8a]">{needs}</p>
                <div className="mt-6 space-y-2">
                  {files.map((f, i) => (
                    <a key={f.url} href={f.url} className={`w-full ${i === 0 ? PRIMARY : SECONDARY}`}>
                      {f.label} · {f.mb} MB
                    </a>
                  ))}
                  {files.length === 0 && <p className={`w-full ${SOON}`}>Coming soon</p>}
                </div>
              </section>
            );
          })}
        </div>
        <p className="mt-5 max-w-[640px] text-[13px] leading-[20px] text-[#8a8a8a]">
          {release ? (
            <>
              Version {release.version}. The installers aren&apos;t signed with Apple and Microsoft yet, so your computer asks before it opens Miso the first time. The{" "}
              <a href={`${GITHUB}#install`} className={TEXT_LINK}>
                install guide
              </a>{" "}
              shows what to press.
            </>
          ) : (
            <>
              The installers aren&apos;t out yet. If you know your way around a terminal, you can already{" "}
              <a href={FROM_SOURCE} className={TEXT_LINK}>
                run Miso from its source code
              </a>
              .
            </>
          )}
        </p>

        <ol className="mt-[96px] grid gap-10 border-t border-[#191919] pt-12 md:grid-cols-3 md:gap-8">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <p className="font-mono text-[11px] text-[#5f5f5f]">{String(i + 1).padStart(2, "0")}</p>
              <h2 className="mt-3 text-[17px] font-medium tracking-[-0.03em] text-white">{s.title}</h2>
              <p className="mt-2 text-[13.5px] leading-[21px] text-[#a8a8a8]">{s.body}</p>
            </li>
          ))}
        </ol>

        <div className="mt-[96px] grid gap-8 border-t border-[#191919] pt-12 md:grid-cols-[1fr_2fr]">
          <h2 className="text-[26px] font-medium leading-[32px] tracking-[-0.04em] text-white">Good to know</h2>
          <ul className="space-y-4 text-[14.5px] leading-[23px] tracking-[-0.01em] text-[#bcbcbc]">
            {GOOD_TO_KNOW.map((t) => (
              <li key={t} className="flex gap-4">
                <span aria-hidden className="mt-[11px] h-px w-4 shrink-0 bg-[#4a4a4a]" />
                {t}
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-[96px] flex flex-col items-start justify-between gap-6 rounded-[10px] border border-[#232323] bg-[#141414] p-7 md:flex-row md:items-center">
          <div>
            <h2 className="text-[17px] font-medium tracking-[-0.03em] text-white">Rather not install anything?</h2>
            <p className="mt-1.5 text-[13.5px] leading-[21px] text-[#a8a8a8]">
              Online, everything is included for ${PLAN_LIMITS.pro.priceMonthlyUsd} a month, and it works while your laptop is closed.
            </p>
          </div>
          {open ? (
            <Link href="/auth/signup" className={`shrink-0 ${SECONDARY}`}>
              Try it online
            </Link>
          ) : (
            <p className={`shrink-0 ${SOON}`}>Coming soon</p>
          )}
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
