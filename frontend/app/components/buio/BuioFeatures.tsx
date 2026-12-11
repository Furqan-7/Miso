const STROKE = { fill: "none", stroke: "#d4d4d4", strokeWidth: 1, vectorEffect: "non-scaling-stroke" as const };

const FEATURES = [
  {
    title: "Jobs",
    body: ["Roles from ten sources, deduplicated", "and scored 0–100 against your resume."],
    shape: (
      <svg width="132" height="132" viewBox="0 0 132 132" aria-hidden>
        <circle cx="66" cy="66" r="65" {...STROKE} />
      </svg>
    ),
  },
  {
    title: "People",
    body: ["Founders and hiring managers, with", "each email checked before you send."],
    shape: (
      <svg width="104" height="104" viewBox="0 0 104 104" aria-hidden>
        <rect x="1" y="1" width="102" height="102" {...STROKE} />
      </svg>
    ),
  },
  {
    title: "Outreach",
    body: ["Personal emails from your own inbox,", "with follow-ups on day 3, 7 and 14."],
    shape: (
      <svg width="132" height="114" viewBox="0 0 132 114" aria-hidden>
        <path d="M66 1 131 113H1Z" {...STROKE} strokeLinejoin="miter" />
      </svg>
    ),
  },
  {
    title: "Replies",
    body: ["Replies sorted with a drafted answer,", "and every application tracked to offer."],
    shape: (
      <svg width="122" height="138" viewBox="0 0 122 138" aria-hidden>
        <path d="M61 1 121 35.5v67L61 137 1 102.5v-67Z" {...STROKE} />
      </svg>
    ),
  },
];

// Light rising from the bottom edge of the panel, a little stronger where the columns meet.
const PANEL_BG = [
  ...[0, 25, 50, 75, 100].map(
    (x) => `radial-gradient(70px 125px at ${x}% 100%, rgba(255,255,255,0.075), rgba(255,255,255,0) 100%)`,
  ),
  "linear-gradient(180deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.008) 45%, rgba(255,255,255,0.045) 72%, rgba(255,255,255,0.155) 100%)",
].join(",");

export function BuioFeatures() {
  return (
    <section className="mx-auto max-w-[1144px] px-6 pb-24 lg:px-0">
      <h2 className="mt-[189px] text-[34px] font-medium leading-[40px] tracking-[-0.045em]">
        <span className="block text-white">Every step to the offer.</span>
        <span className="block text-[#a9a9a9]">Nothing to copy-paste.</span>
      </h2>
      <p className="mt-[24px] text-[14.5px] leading-5 tracking-[-0.01em] text-[#bcbcbc]">
        Find roles, reach the right person, follow up and track every reply, all from your own inbox.
      </p>

      <div className="mt-[120px] hidden h-[230px] grid-cols-4 md:grid" style={{ backgroundImage: PANEL_BG }}>
        {FEATURES.map((f) => (
          <div key={f.title} className="relative">
            <div className="absolute inset-x-0 top-[87px] flex -translate-y-1/2 justify-center">{f.shape}</div>
          </div>
        ))}
      </div>

      <div className="mt-[25px] grid grid-cols-1 gap-10 sm:grid-cols-2 md:grid-cols-4 md:gap-0">
        {FEATURES.map((f) => (
          <div key={f.title}>
            <div className="mb-6 flex justify-center md:hidden">{f.shape}</div>
            <h3 className="text-[15.5px] font-medium leading-5 tracking-[-0.01em] text-white">{f.title}</h3>
            <p className="mt-[11px] max-w-[272px] text-[13px] leading-[18px] tracking-[-0.005em] text-[#a8a8a8]">
              {f.body[0]}
              <br className="hidden md:block" /> {f.body[1]}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
