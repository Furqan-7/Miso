"use client";

import { useSession } from "@/app/(app)/AppShell";
import { useAction } from "@/app/hooks/useAction";
import { useEdits } from "@/app/hooks/useEdits";
import { put } from "@/app/services/api";
import { Button, Card, ErrorNote, Input } from "../common";
import { PlaceFields, RoleFields } from "../profile/PreferenceFields";
import { Row } from "./Row";

const here = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** Zones have more than one name: "Asia/Calcutta" is "Asia/Kolkata". */
const sameClock = (a: string, b: string) => {
  const now = new Date();
  try {
    return now.toLocaleString("en", { timeZone: a }) === now.toLocaleString("en", { timeZone: b });
  } catch {
    return false; // still typing
  }
};

/** What the user is looking for, and when they can talk about it. */
export function SearchTab() {
  const { user, profile, reload } = useSession();
  const { busy, error, run } = useAction();
  const { value: p, changed, set, clear } = useEdits(`search:${user.id}`, profile);
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const { experienceLevel, yearsExperience, targetRoles, preferences, timezone, availability, bookingUrl } = p;
    void run(
      "save",
      async () => {
        await put("/profile", { experienceLevel, yearsExperience, targetRoles, preferences, timezone, availability: availability ?? "", bookingUrl: bookingUrl ?? "" });
        if (await reload()) clear(p);
      },
      "Saved, and your jobs are scored again",
    );
  };
  return (
    <Card>
      <form onSubmit={save} className="divide-y">
        <Row title="The work" description="Your match scores are built on this.">
          <RoleFields profile={p} onChange={set} />
        </Row>
        <Row title="Where and for whom" description="Jobs you can't take, because of where they are, stay out of your feed. The rest only changes the score.">
          <PlaceFields profile={p} onChange={set} />
        </Row>
        <Row title="When you can talk" description="If somebody asks for a time, drafts offer only what you write here.">
          <Input label="Times that suit you" placeholder="Weekdays after 5 PM India time" maxLength={300} value={p.availability ?? ""} onChange={(e) => set({ availability: e.target.value })} />
          <Input label="Booking page" placeholder="https://cal.com/you" value={p.bookingUrl ?? ""} onChange={(e) => set({ bookingUrl: e.target.value })} />
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-56 flex-1">
              <Input label="Your time zone" list="zones" required value={p.timezone} onChange={(e) => set({ timezone: e.target.value })} />
              <datalist id="zones">
                {Intl.supportedValuesOf("timeZone").map((z) => (
                  <option key={z} value={z} />
                ))}
              </datalist>
            </div>
            {!sameClock(p.timezone, here()) && (
              <Button type="button" variant="secondary" onClick={() => set({ timezone: here() })}>
                Use {here().replace(/_/g, " ")}
              </Button>
            )}
          </div>
          <p className="text-[11px] text-subtle-foreground">Used for interview reminders and your morning summary. Emails go out in the office hours of the person you write to, or in yours when we don&apos;t know where they are.</p>
        </Row>
        <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 rounded-b-xl bg-card px-5 py-3">
          {error && (
            <div className="min-w-0 flex-1">
              <ErrorNote>{error}</ErrorNote>
            </div>
          )}
          {changed && busy === null && <p className="text-xs text-warning">Changes not saved</p>}
          <Button type="submit" loading={busy === "save"}>
            Save
          </Button>
        </div>
      </form>
    </Card>
  );
}
