import { Briefcase, Building2, Check, CircleAlert, ExternalLink, FileText, MessageSquare, Newspaper, UserRound, Users, X } from "lucide-react";
import type { CheckLine, SentenceCheck, SourceKind } from "shared";
import { Note } from "../common";

/** Why an email is on hold, in the checker's own words. */
export function HoldReasons({ reasons }: { reasons: { code: string; message: string }[] }) {
  if (!reasons.length) return null;
  const unsure = reasons.some((r) => r.code === "unconfirmed_send");
  return (
    <Note tone="warn" icon={<CircleAlert />} title={unsure ? "We can't tell if this email went out" : "On hold until you've had a look"}>
      <ul className="mt-1 grid gap-1">
        {reasons.map((r) => (
          <li key={r.code}>{r.message}</li>
        ))}
      </ul>
    </Note>
  );
}

/** Every check as a tick or a cross. */
export function CheckList({ checks }: { checks: CheckLine[] }) {
  return (
    <ul className="grid gap-1.5">
      {checks.map((c) => (
        <li key={c.label} className="flex gap-2 text-xs">
          {c.ok ? <Check aria-label="OK" className="mt-px size-3.5 shrink-0 text-success" /> : <X aria-label="Needs a look" className="mt-px size-3.5 shrink-0 text-warning" />}
          <span className={c.ok ? "text-muted-foreground" : "text-foreground"}>
            {c.label}
            {c.note && <span className="block text-subtle-foreground">{c.note}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

const ICON: Record<SourceKind, typeof FileText> = { resume: FileText, profile: UserRound, company: Building2, job: Briefcase, news: Newspaper, post: MessageSquare, person: Users };

/** Every sentence that claims something, next to the resume line or page it rests on. */
export function Sources({ evidence, onRemove }: { evidence: SentenceCheck[]; onRemove?: (sentence: string) => void }) {
  const claims = evidence.filter((e) => e.status !== "no_claim");
  if (!claims.length) return <p className="text-xs text-muted-foreground">Nothing in this email needs a source.</p>;
  return (
    <ul className="grid gap-3">
      {claims.map((e, i) => {
        const Icon = e.source ? ICON[e.source.kind] : Check;
        return (
          <li key={`${i}${e.sentence}`} className="text-xs leading-relaxed">
            <p className="text-secondary-foreground">{e.sentence}</p>
            {e.status === "backed" ? (
              <div className="mt-1 flex gap-1.5 text-subtle-foreground">
                <Icon className="mt-0.5 size-3.5 shrink-0 text-success" />
                <div className="min-w-0">
                  <p className="text-muted-foreground">{e.source?.label ?? "Matches what we saved"}</p>
                  {e.source && <p className="line-clamp-2">{e.source.text}</p>}
                  {e.source?.url && (
                    <a href={e.source.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-foreground hover:underline">
                      Open the source <ExternalLink className="size-3" />
                    </a>
                  )}
                </div>
              </div>
            ) : (
              <div className="mt-1 flex gap-1.5 text-warning">
                <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                <p>
                  {e.problems.join(". ")}.{" "}
                  {onRemove && (
                    <button type="button" onClick={() => onRemove(e.sentence)} className="font-medium text-foreground underline underline-offset-2">
                      Remove this sentence
                    </button>
                  )}
                </p>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
