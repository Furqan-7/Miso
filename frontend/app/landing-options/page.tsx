import Link from "next/link";
import { Wordmark } from "@/app/components/landing-options/shared";

export const metadata = { title: "Landing options", robots: { index: false } };

const OPTIONS = [
  { id: "a", name: "A · Feature stage", body: "Split hero. Six features as a stepper on the left; a dashboard-styled panel on the right plays a motion scene for each one." },
  { id: "b", name: "B · Live dashboard", body: "Centered hero over a replica of the real dashboard. A cursor walks one application through every feature, with numbered callouts." },
  { id: "c", name: "C · Flow map", body: "Copy beside the sign-in page's live feed, then a lane where one application travels through all six steps as a glowing token." },
];

/** Review index for the three landing hero options. Not linked from the site. */
export default function Page() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-16">
      <Wordmark />
      <h1 className="display mt-10 text-[36px] text-foreground">Landing page · hero options</h1>
      <p className="mt-3 text-[14px] text-muted-foreground">Three takes on the first section, built from the dashboard&apos;s own components and colours. Pick one and the next sections follow its style.</p>
      <div className="mt-8 grid gap-3">
        {OPTIONS.map((o) => (
          <Link key={o.id} href={`/landing-options/${o.id}`} className="rounded-xl border bg-card p-5 transition-colors hover:border-border-strong">
            <p className="text-[15px] font-semibold text-foreground">{o.name}</p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{o.body}</p>
          </Link>
        ))}
      </div>
    </main>
  );
}
