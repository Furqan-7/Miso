import type { Metadata } from "next";
import { FaqDeck } from "@/app/components/buio/faq/OptionDeck";
import { FaqFlap } from "@/app/components/buio/faq/OptionFlap";
import { FaqTerminal } from "@/app/components/buio/faq/OptionTerminal";

export const metadata: Metadata = { title: { absolute: "Section options" }, robots: { index: false } };

const OPTIONS = [
  { id: "a", label: "Section 11 · Option A: split-flap board", C: FaqFlap },
  { id: "b", label: "Section 11 · Option B: terminal", C: FaqTerminal },
  { id: "c", label: "Section 11 · Option C: card deck", C: FaqDeck },
];

/** Review page for section designs. Not linked from the site. */
export default function SectionOptions() {
  return (
    <div className="min-h-screen bg-[#0f0f0f] font-sans antialiased [font-optical-sizing:none]">
      {OPTIONS.map(({ id, label, C }) => (
        <div key={id} id={`option-${id}`} className="border-b border-dashed border-[#2a2a2a] pb-[160px] pt-[60px]">
          <p className="mx-auto mb-[80px] max-w-[1144px] px-6 font-mono text-[12px] text-[#666] lg:px-0">{label}</p>
          <C />
        </div>
      ))}
      <div className="h-[60vh]" />
    </div>
  );
}
