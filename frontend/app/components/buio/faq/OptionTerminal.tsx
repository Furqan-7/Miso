"use client";

import { useEffect, useRef, useState } from "react";
import { FAQS, FaqHeading } from "./shared";

const pad = (n: number) => String(n).padStart(2, "0");

function Caret() {
  return <span className="ml-px inline-block h-[15px] w-[8px] translate-y-[2px] bg-[#e8e8e8]" style={{ animation: "miso-blink 1s steps(1) infinite" }} />;
}

/** Option B: pick a question and a terminal types the answer out, with the last few kept above. */
export function FaqTerminal() {
  const term = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const [log, setLog] = useState<number[]>([]);
  const [cur, setCur] = useState<number | null>(null);
  const [n, setN] = useState(0);

  const ask = (i: number) => {
    if (i === cur) return;
    if (cur !== null) setLog((l) => [...l.filter((x) => x !== cur && x !== i), cur].slice(-3));
    else setLog((l) => l.filter((x) => x !== i));
    setCur(i);
    setN(0);
  };

  useEffect(() => {
    const el = term.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting && !started.current) {
          started.current = true;
          setCur(0);
        }
      },
      { threshold: 0.5 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (cur === null) return;
    const total = FAQS[cur].q.length + FAQS[cur].a.length;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const id = setInterval(() => {
      setN((v) => {
        const next = still ? total : Math.min(total, v + 2);
        if (next >= total) clearInterval(id);
        return next;
      });
    }, 16);
    return () => clearInterval(id);
  }, [cur]);

  const typing = cur === null ? null : FAQS[cur];
  const done = typing !== null && n >= typing.q.length + typing.a.length;

  return (
    <section className="mx-auto grid max-w-[1144px] gap-14 px-6 md:grid-cols-[0.9fr_1.3fr] lg:px-0">
      <style>{`@keyframes miso-blink{50%{opacity:0}}`}</style>
      <dl className="sr-only">
        {FAQS.map((f) => (
          <div key={f.q}>
            <dt>{f.q}</dt>
            <dd>{f.a}</dd>
          </div>
        ))}
      </dl>
      <div>
        <FaqHeading />
        <ul className="mt-[48px] border-t border-[#1f1f1f]">
          {FAQS.map((f, i) => (
            <li key={f.q} className="border-b border-[#1f1f1f]">
              <button
                type="button"
                onClick={() => ask(i)}
                className={`flex w-full items-baseline gap-4 py-3.5 text-left text-[14.5px] tracking-[-0.01em] transition-colors ${
                  cur === i ? "text-white" : "text-[#a8a8a8] hover:text-white"
                }`}
              >
                <span className={`font-mono text-[11px] ${cur === i ? "text-[#e8e8e8]" : "text-[#555]"}`}>{pad(i + 1)}</span>
                {f.q}
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div ref={term} aria-hidden className="relative self-start overflow-hidden rounded-[12px] border border-[#242424] bg-[#0c0c0c] md:sticky md:top-[16vh]">
        <div className="flex items-center gap-1.5 border-b border-[#1d1d1d] bg-[#121212] px-4 py-3">
          {[0, 1, 2].map((i) => (
            <span key={i} className="size-[9px] rounded-full bg-[#2a2a2a]" />
          ))}
          <span className="ml-3 font-mono text-[11px] text-[#6b6b6b]">miso — ask</span>
        </div>
        <div className="flex h-[460px] flex-col justify-end gap-5 overflow-hidden px-6 py-6 font-mono text-[13.5px] leading-[23px] [text-shadow:0_0_10px_rgba(255,255,255,0.18)]">
          {log.map((i) => (
            <div key={i} className="opacity-45">
              <p>
                <span className="text-[#6b6b6b]">$ </span>
                <span className="text-[#e8e8e8]">miso ask &quot;{FAQS[i].q}&quot;</span>
              </p>
              <p className="mt-1 text-[#cfcfcf]">{FAQS[i].a}</p>
            </div>
          ))}
          {typing && (
            <div>
              <p>
                <span className="text-[#6b6b6b]">$ </span>
                <span className="text-white">
                  miso ask &quot;{typing.q.slice(0, n)}
                  {n >= typing.q.length ? '"' : <Caret />}
                </span>
              </p>
              {n > typing.q.length && (
                <p className="mt-1 text-[#e2e2e2]">
                  {typing.a.slice(0, n - typing.q.length)}
                  {!done && <Caret />}
                </p>
              )}
            </div>
          )}
          <p>
            <span className="text-[#6b6b6b]">$ </span>
            {(done || !typing) && <Caret />}
          </p>
        </div>
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(to_bottom,rgba(255,255,255,0.025)_0px,rgba(255,255,255,0.025)_1px,transparent_1px,transparent_3px)]"
        />
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_90%_at_50%_45%,transparent_60%,rgba(0,0,0,0.55))]" />
      </div>
    </section>
  );
}
