import { COMPANY, isPlaceholder } from "./company";
import { Toc } from "./Toc";

export interface LegalSection {
  id: string;
  title: string;
  body: React.ReactNode;
}

/** Type for the running text of a legal page, applied to the section bodies. */
const PROSE = [
  "text-[14.5px] leading-[24px] tracking-[-0.005em] text-[#a8a8a8]",
  "[&_p+p]:mt-3 [&_p+ul]:mt-3 [&_ul+p]:mt-3",
  "[&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5 [&_li]:pl-1 [&_li]:marker:text-[#4a4a4a]",
  "[&_strong]:font-medium [&_strong]:text-[#ededed]",
  "[&_a]:text-[#e8e8e8] [&_a]:underline [&_a]:decoration-[#4a4a4a] [&_a]:underline-offset-[3px] [&_a:hover]:text-white [&_a:hover]:decoration-[#8a8a8a]",
  "[&_code]:rounded-[4px] [&_code]:bg-[#1a1a1a] [&_code]:px-1 [&_code]:py-px [&_code]:font-mono [&_code]:text-[12.5px] [&_code]:text-[#bcbcbc]",
].join(" ");

/** An email address as a link, or as plain text while it is still a placeholder. */
export function Email({ address }: { address: string }) {
  return isPlaceholder(address) ? <strong>{address}</strong> : <a href={`mailto:${address}`}>{address}</a>;
}

/** A legal document: two-tone heading, a short version, then numbered sections beside a sticky index. */
export function LegalDoc({
  eyebrow,
  title,
  sub,
  intro,
  summary,
  sections,
}: {
  eyebrow: string;
  title: string;
  sub: string;
  intro: React.ReactNode;
  summary: React.ReactNode[];
  sections: LegalSection[];
}) {
  return (
    <main className="mx-auto max-w-[1144px] px-6 pb-[120px] lg:px-0">
      <div className="pt-[88px] md:pt-[120px]">
        <p className="font-mono text-[11px] text-[#666]">
          {eyebrow} · Last updated {COMPANY.updated}
        </p>
        <h1 className="mt-5 text-[40px] font-medium leading-[44px] tracking-[-0.05em] md:text-[52px] md:leading-[56px]">
          <span className="block text-white">{title}</span>
          <span className="block text-[#a9a9a9]">{sub}</span>
        </h1>
        <p className="mt-[24px] max-w-[600px] text-[15px] leading-[23px] tracking-[-0.01em] text-[#bcbcbc]">{intro}</p>
      </div>

      <div className="mt-[88px] grid gap-12 md:grid-cols-[230px_minmax(0,1fr)] md:gap-16">
        <Toc items={sections.map(({ id, title }) => ({ id, title }))} />
        <div className="min-w-0 max-w-[700px]">
          <div className="rounded-[10px] border border-[#232323] bg-[#141414] p-6 shadow-[0_20px_60px_-20px_rgba(0,0,0,0.8)] md:p-7">
            <p className="font-mono text-[11px] text-[#666]">The short version</p>
            <ul className="mt-4 space-y-3">
              {summary.map((s, i) => (
                <li key={i} className="flex gap-3 text-[14px] leading-[22px] tracking-[-0.01em] text-[#d4d4d4]">
                  <span className="mt-[3px] flex size-[16px] shrink-0 items-center justify-center rounded-full border border-[#3a3a3a]">
                    <span className="size-[4px] rounded-full bg-[#e8e8e8]" />
                  </span>
                  <span>{s}</span>
                </li>
              ))}
            </ul>
          </div>

          {sections.map((s, i) => (
            <section key={s.id} id={s.id} className="mt-12 scroll-mt-[32px] border-t border-[#191919] pt-10">
              <p className="font-mono text-[11px] text-[#555]">{String(i + 1).padStart(2, "0")}</p>
              <h2 className="mt-2 text-[20px] font-medium leading-[26px] tracking-[-0.035em] text-white">{s.title}</h2>
              <div className={`mt-4 ${PROSE}`}>{s.body}</div>
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}
