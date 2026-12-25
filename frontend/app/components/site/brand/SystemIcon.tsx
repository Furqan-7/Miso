import type { System } from "@/app/services/releases";

/** A plain drawing of a computer window for each system, in the page's greys instead of the makers' logos. */
export function SystemIcon({ system }: { system: System }) {
  return (
    <svg width="44" height="34" viewBox="0 0 44 34" fill="none" stroke="#5c5c5c" aria-hidden>
      <rect x="0.5" y="0.5" width="43" height="33" rx={system === "windows" ? 2 : 6} />
      <path d="M0.5 9.5h43" />
      {system === "windows" && <path d="M37 3l4 4m0-4l-4 4M30.5 3h4v4h-4zM24 7h4" stroke="#b5b5b5" />}
      {system === "mac" && [6.5, 12, 17.5].map((x) => <circle key={x} cx={x} cy="5" r="1.7" fill="#b5b5b5" stroke="none" />)}
      {system === "linux" && <path d="M6 16l4 3-4 3M13 23h8" stroke="#b5b5b5" strokeWidth="1.4" />}
    </svg>
  );
}
