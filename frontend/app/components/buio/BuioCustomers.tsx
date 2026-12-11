function Mirvik() {
  return (
    <svg width="17" height="17" viewBox="0 0 15 15" aria-hidden>
      <circle cx="7.5" cy="7.5" r="6.5" fill="#5c5c5c" />
      <path d="M7.5 1a6.5 6.5 0 0 0 0 13z" fill="#b5b5b5" />
    </svg>
  );
}

function Corvala() {
  return (
    <svg width="16" height="16" viewBox="0 0 15 15" aria-hidden>
      <rect x="0.5" y="0.5" width="14" height="14" rx="3.5" fill="#b5b5b5" />
      <rect x="4" y="4" width="7" height="7" rx="1.5" fill="#0f0f0f" />
    </svg>
  );
}

function Sorvana() {
  return (
    <svg width="19" height="12" viewBox="0 0 17 11" aria-hidden>
      <rect x="0.5" y="1" width="16" height="9" rx="4.5" fill="#5c5c5c" />
      <circle cx="5.5" cy="5.5" r="4.5" fill="#bdbdbd" />
    </svg>
  );
}

function Kalvero() {
  return (
    <svg width="17" height="15" viewBox="0 0 15 13" aria-hidden>
      <rect x="0.5" y="0.5" width="14" height="3" rx="0.8" fill="#b5b5b5" />
      <rect x="0.5" y="5" width="14" height="3" rx="0.8" fill="#b5b5b5" />
      <rect x="0.5" y="9.5" width="14" height="3" rx="0.8" fill="#b5b5b5" />
    </svg>
  );
}

const LOGOS = [
  { name: "Greenhouse", Icon: Mirvik, nudge: "translate-y-0" },
  { name: "Lever", Icon: Corvala, nudge: "translate-y-[4px]" },
  { name: "Ashby", Icon: Sorvana, nudge: "-translate-y-[1px]" },
  { name: "Y Combinator", Icon: Kalvero, nudge: "translate-y-0" },
];

export function BuioCustomers() {
  return (
    <section className="mx-auto max-w-[1144px] px-6 lg:px-0">
      <p className="mt-[97px] text-center text-[14.5px] leading-5 tracking-[-0.01em]">
        <span className="font-medium text-white">Ten job sources, one daily feed.</span>{" "}
        <span className="text-[#a3a3a3]">Scored against your resume.</span>
      </p>
      <div className="mt-[47px] grid grid-cols-2 border-y border-[#191919] md:grid-cols-4">
        {LOGOS.map(({ name, Icon, nudge }, i) => (
          <div
            key={name}
            className={`flex h-[162px] items-center justify-center border-[#191919] ${i > 0 ? "md:border-l" : ""} ${i % 2 ? "border-l md:border-l" : ""}`}
          >
            <span className={`flex items-center gap-[7px] text-[14px] font-medium tracking-[-0.01em] text-[#a8a8a8] ${nudge}`}>
              <Icon />
              {name}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
