import Link from "next/link";
import { Wordmark } from "@/app/components/landing-options/shared";

export const metadata = { title: "Landing options", robots: { index: false } };

const OPTIONS = [
  { id: "a", name: "A · Eclipse", body: "Star field over a planet horizon with a blue rim light. A 3D carousel of glass cards rises from it, one per feature, and the front card plays its motion." },
  { id: "b", name: "B · Beam", body: "A spotlight beam lands on a glowing Miso core. Six light paths fan out to the features and a pulse travels down each one in turn, over a moving grid floor." },
  { id: "c", name: "C · Editorial", body: "A large serif headline, then a bento grid where every feature is a looping motion graphic: radar, people graph, writing, sun path, reply sorting and a climbing chart." },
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
