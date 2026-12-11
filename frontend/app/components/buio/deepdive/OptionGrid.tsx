import { DEEP_DIVE, DeepDiveHeading, STAGE_BG } from "./Mockups";

/** Option C: a 2×2 grid ruled with the same hairlines as the logo row. */
export function DeepDiveGrid() {
  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <DeepDiveHeading center />
      <div className="mt-[88px] grid border-y border-[#191919] md:grid-cols-2">
        {DEEP_DIVE.map(({ key, eyebrow, title, body, Mock }, i) => (
          <div
            key={key}
            className={`flex flex-col border-[#191919] ${i % 2 ? "md:border-l" : ""} ${i > 1 ? "border-t" : i === 1 ? "border-t md:border-t-0" : ""}`}
          >
            <div className="px-10 pt-10">
              <p className="text-[12px] font-medium text-[#7a7a7a]">{eyebrow}</p>
              <h3 className="mt-2 text-[22px] font-medium leading-[28px] tracking-[-0.04em] text-white">{title}</h3>
              <p className="mt-2 max-w-[420px] text-[13.5px] leading-[21px] text-[#a8a8a8]">{body}</p>
            </div>
            <div
              className="mt-8 flex flex-1 items-center justify-center px-10 pb-12 pt-4"
              style={{ backgroundImage: STAGE_BG, backgroundSize: "100% 100%, 8px 8px", minHeight: 330 }}
            >
              <Mock />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
