import { ArrowUpRight, Code, Globe, Link2, Play } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, type ReactNode } from "react";
import { LogoMark } from "@/app/components/Logo";
import type { ProofContent } from "@/app/types/api";

interface PublicProof {
  kind: "idea" | "fix" | "demo";
  content: ProofContent;
  company: string;
  updatedAt: string;
  person: { name: string; headline: string | null; links: { github?: string; linkedin?: string; portfolio?: string }; profile: string | null };
}

const BACKEND_URL = (process.env.BACKEND_URL ?? "http://localhost:3001").replace(/\/+$/, "");

/** Once per visit, though the title and the page both need it: every load counts as an opening. */
const load = cache(async (slug: string): Promise<PublicProof | null> => {
  const res = await fetch(`${BACKEND_URL}/api/public/proof/${encodeURIComponent(slug)}`, { cache: "no-store" }).catch(() => null);
  return res?.ok ? res.json() : null;
});

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = await load((await params).slug);
  // Written for one company, so it stays out of search engines
  return { title: p ? `${p.content.headline} · ${p.person.name}` : "Page not found", robots: { index: false, follow: false } };
}

const LINK = "inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-transparent px-3 text-[13px] font-medium text-foreground transition-colors hover:border-border-strong hover:bg-accent [&_svg]:size-3.5 [&_svg]:text-muted-foreground";
const IDEA = { idea: "The idea", fix: "What I'd fix", demo: "What I built" } as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-9">
      <h2 className="text-[11px] font-medium uppercase tracking-wide text-subtle-foreground">{title}</h2>
      <div className="mt-3 text-[15px] leading-relaxed text-secondary-foreground">{children}</div>
    </section>
  );
}

/** What one person would do for one company. They link it in their email. */
export default async function ProofPage({ params }: { params: Promise<{ slug: string }> }) {
  const p = await load((await params).slug);
  if (!p) notFound();
  const { content: c, person } = p;
  return (
    <div className="ui-type min-h-dvh bg-background text-[13px]">
      <main className="mx-auto max-w-2xl px-4 pb-16 pt-16 sm:pt-24">
        <p className="text-[13px] text-muted-foreground">For the team at {p.company}</p>
        <h1 className="display mt-2 text-[32px] leading-tight text-foreground">{c.headline}</h1>
        <p className="mt-3 text-[13px] text-muted-foreground">
          By <span className="text-foreground">{person.name}</span>
          {person.headline && `, ${person.headline}`}
        </p>
        {c.demoUrl && (
          <a className="mt-6 inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-[13px] font-medium text-primary-foreground transition-opacity hover:opacity-90 [&_svg]:size-3.5" href={c.demoUrl} target="_blank" rel="noreferrer">
            <Play /> Try the demo
          </a>
        )}
        {c.noticed && <Section title="What I noticed">{c.noticed}</Section>}
        <Section title={IDEA[p.kind]}>
          <p className="prose-plain">{c.idea}</p>
        </Section>
        {c.steps.length > 0 && (
          <Section title="How I'd start">
            <ol className="space-y-2.5">
              {c.steps.map((s, i) => (
                <li key={s} className="flex gap-3">
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border text-[11px] tabular text-muted-foreground">{i + 1}</span>
                  <span>{s}</span>
                </li>
              ))}
            </ol>
          </Section>
        )}
        {c.project && (
          <Section title="Something close to it that I've built">
            <div className="relative rounded-xl border bg-card p-4 transition-colors hover:border-border-strong">
              <p className="flex items-start justify-between gap-2 text-[14px] font-medium text-foreground">
                {c.project.url ? (
                  <a href={c.project.url} target="_blank" rel="noreferrer" className="after:absolute after:inset-0 hover:underline">
                    {c.project.name}
                  </a>
                ) : (
                  c.project.name
                )}
                {c.project.url && <ArrowUpRight className="size-4 shrink-0 text-subtle-foreground" />}
              </p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{c.project.description}</p>
              {c.project.technologies.length > 0 && <p className="mt-3 text-[11px] text-subtle-foreground">{c.project.technologies.join(" · ")}</p>}
            </div>
          </Section>
        )}
        <div className="mt-10 flex flex-wrap gap-2 border-t pt-6">
          {person.profile && (
            <Link className={LINK} href={`/p/${person.profile}`}>
              More about {person.name.split(" ")[0]}
            </Link>
          )}
          {person.links.github && (
            <a className={LINK} href={person.links.github} target="_blank" rel="noreferrer">
              <Code /> GitHub
            </a>
          )}
          {person.links.portfolio && (
            <a className={LINK} href={person.links.portfolio} target="_blank" rel="noreferrer">
              <Globe /> Portfolio
            </a>
          )}
          {person.links.linkedin && (
            <a className={LINK} href={person.links.linkedin} target="_blank" rel="noreferrer">
              <Link2 /> LinkedIn
            </a>
          )}
        </div>
        <Link href="/" className="mx-auto mt-14 flex w-fit items-center gap-2 text-xs text-subtle-foreground transition-colors hover:text-muted-foreground">
          <LogoMark size={16} className="size-4" /> Made with Miso
        </Link>
      </main>
    </div>
  );
}
