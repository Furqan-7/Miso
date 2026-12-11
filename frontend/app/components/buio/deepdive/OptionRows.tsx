import { DEEP_DIVE, DeepDiveHeading, STAGE_BG } from "./Mockups";

/** Option A: one row per feature, text and visual swapping sides. */
export function DeepDiveRows() {
  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <DeepDiveHeading />
      <div className="mt-[88px] space-y-[24px]">
        {DEEP_DIVE.map(({ key, eyebrow, title, body, Mock }, i) => (
          <div key={key} className="grid items-center gap-10 md:grid-cols-2 md:gap-[72px]">
            <div className={i % 2 ? "md:order-2" : ""}>
              <p className="flex items-center gap-3 text-[12px] font-medium tracking-[-0.01em] text-[#7a7a7a]">
                <span className="font-mono text-[11px] text-[#555]">0{i + 1}</span>
                {eyebrow}
              </p>
              <h3 className="mt-4 text-[26px] font-medium leading-[32px] tracking-[-0.04em] text-white">{title}</h3>
              <p className="mt-3 max-w-[400px] text-[14.5px] leading-[22px] tracking-[-0.01em] text-[#a8a8a8]">{body}</p>
            </div>
            <div
              className="flex h-[380px] items-center justify-center border border-[#191919] px-8"
              style={{ backgroundImage: STAGE_BG, backgroundSize: "100% 100%, 8px 8px" }}
            >
              <Mock />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
