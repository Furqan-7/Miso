import type { Solid } from "../objects/WireSolid";

/* Follow-ups: one example sequence, from the first email to the reply that stops it. */

export type Beat = {
  key: string;
  day: string;
  title: string;
  body: string;
  state: "sent" | "reply" | "cancelled";
  solid: Solid;
};

export const BEATS: Beat[] = [
  { key: "d0", day: "Day 0", title: "First email", body: "Opens with something specific to them. Sent at 10:00 in their time zone.", state: "sent", solid: "tetra" },
  { key: "d3", day: "Day 3", title: "A new detail", body: "Same thread, one new reason to reply. Never a plain “bumping this”.", state: "sent", solid: "cube" },
  { key: "d7", day: "Day 7", title: "A short nudge", body: "Two lines, still in the thread, still at a good hour for them.", state: "sent", solid: "octa" },
  { key: "d8", day: "Day 8", title: "Maya replied", body: "“Would love to chat next week.” The sequence stops on its own.", state: "reply", solid: "icosa" },
  { key: "d14", day: "Day 14", title: "Last note, cancelled", body: "Nothing more is sent once someone has answered.", state: "cancelled", solid: "torus" },
];

export function FollowUpHeading({ center = false }: { center?: boolean }) {
  return (
    <div className={center ? "text-center" : ""}>
      <h2 className="text-[34px] font-medium leading-[40px] tracking-[-0.045em]">
        <span className="block text-white">Follow-ups on time.</span>
        <span className="block text-[#a9a9a9]">Never after a reply.</span>
      </h2>
      <p className="mt-[24px] text-[14.5px] leading-5 tracking-[-0.01em] text-[#bcbcbc]">
        Day 3, 7 and 14, at 10:00 in their time zone and in the same thread. The moment they answer, it stops.
      </p>
    </div>
  );
}

export function StateTag({ state }: { state: Beat["state"] }) {
  const map = {
    sent: { label: "Sent", cls: "border-[#333] text-[#9a9a9a]" },
    reply: { label: "Reply", cls: "border-[#e8e8e8] text-white" },
    cancelled: { label: "Cancelled", cls: "border-dashed border-[#3a3a3a] text-[#5f5f5f]" },
  }[state];
  return <span className={`rounded-full border px-2 py-[2px] text-[10.5px] ${map.cls}`}>{map.label}</span>;
}
