"use client";

import { useEffect, useState } from "react";
import { PLAN_LIMITS } from "shared";
import { useSession } from "@/app/(app)/AppShell";
import { useAction } from "@/app/hooks/useAction";
import { pushHere, startPush, stopPush } from "@/app/lib/push";
import { put } from "@/app/services/api";
import { Badge, Button, Card, ErrorNote, Input, SwitchField } from "../common";
import { Row } from "./Row";

const digits = (phone: string) => phone.replace(/\D/g, "");

export function NotificationsTab() {
  const { user, local, reload } = useSession();
  const { busy, error, run } = useAction();
  const { push, whatsapp, email } = user.notificationPrefs;
  const [here, setHere] = useState<boolean | null>(null);
  const [phone, setPhone] = useState(user.phone ?? "");
  useEffect(() => {
    void pushHere().then(setHere, () => setHere(false));
  }, []);

  const save = (change: Partial<typeof user.notificationPrefs> & { phone?: string }) => put("/notifications/prefs", { push, whatsapp, email, ...change }).then(reload);
  const on = push && here === true;

  return (
    <div className="space-y-3">
      {error && <ErrorNote>{error}</ErrorNote>}
      <Card className="divide-y">
        <Row title="In Miso" description="The bell: replies, interviews, emails that need you, and new matches in the morning.">
          <div className="flex items-center justify-between gap-4 text-[13px] text-secondary-foreground">
            Always on <Badge tone="ok">On</Badge>
          </div>
        </Row>
        <Row title="Browser" description="A message on this device, even when Miso isn't open.">
          <SwitchField
            label="Show notifications in this browser"
            checked={on}
            disabled={busy !== null || here === null}
            onChange={(wanted) =>
              run(
                "push",
                async () => {
                  if (wanted) await startPush();
                  else await stopPush();
                  // Other browsers keep theirs; this one is signed up or gone by now
                  if (wanted && !push) await save({ push: true });
                  setHere(wanted);
                },
                wanted ? "You'll see new replies here" : "No more notifications in this browser",
              )
            }
          />
        </Row>
        {!local && <Row title="Email" description={`To ${user.email}: replies, interviews, emails or mailboxes that need you, and your weekly report.`}>
          <SwitchField label="Email me" description={user.emailVerified ? undefined : "Confirm your email address first. We sent you a link."} checked={email && user.emailVerified} disabled={busy !== null || !user.emailVerified} onChange={(v) => run("email", () => save({ email: v }), v ? "We'll email you" : "No more emails from us")} />
        </Row>}
        {!local && <Row title="WhatsApp" description="Replies and interviews on your phone.">
          {!PLAN_LIMITS[user.plan].whatsappNotifications ? (
            <p className="flex items-center gap-2 text-[13px] text-secondary-foreground">
              Comes with Pro <Badge tone="violet">Pro</Badge>
            </p>
          ) : (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void run("whatsapp", () => save({ whatsapp: true, phone }), "We'll write to that number");
              }}
            >
              <SwitchField label="Message me on WhatsApp" checked={whatsapp} disabled={busy !== null} onChange={(v) => run("whatsapp", () => save({ whatsapp: v, phone }), v ? "We'll write to that number" : "No more WhatsApp messages")} />
              <div className="flex items-end gap-2">
                <Input label="Number, with the country code" type="tel" placeholder="+91 98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} />
                {whatsapp && digits(phone) !== digits(user.phone ?? "") && (
                  <Button type="submit" variant="secondary" loading={busy === "whatsapp"}>
                    Save
                  </Button>
                )}
              </div>
            </form>
          )}
        </Row>}
      </Card>
    </div>
  );
}
