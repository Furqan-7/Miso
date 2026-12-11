"use client";

import { useEffect, useState } from "react";

/** The sticky list of sections beside a legal page. The section being read is lit. */
export function Toc({ items }: { items: { id: string; title: string }[] }) {
  const [active, setActive] = useState(items[0]?.id);

  useEffect(() => {
    const els = items.map((i) => document.getElementById(i.id)).filter((el): el is HTMLElement => el !== null);
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive(top.target.id);
      },
      { rootMargin: "-88px 0px -60% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [items]);

  return (
    <nav aria-label="On this page" className="hidden md:block">
      <div className="sticky top-[40px]">
        <p className="font-mono text-[11px] text-[#666]">On this page</p>
        <ol className="mt-5 space-y-[9px]">
          {items.map((it, i) => {
            const on = it.id === active;
            return (
              <li key={it.id}>
                <a
                  href={`#${it.id}`}
                  aria-current={on ? "location" : undefined}
                  className={`flex gap-3 text-[13px] leading-[18px] tracking-[-0.01em] transition-colors ${on ? "text-white" : "text-[#8a8a8a] hover:text-[#ededed]"}`}
                >
                  <span className={`w-[18px] shrink-0 font-mono text-[10.5px] leading-[18px] transition-colors ${on ? "text-[#bcbcbc]" : "text-[#555]"}`}>
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  {it.title}
                </a>
              </li>
            );
          })}
        </ol>
      </div>
    </nav>
  );
}
