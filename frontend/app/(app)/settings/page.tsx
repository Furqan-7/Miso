"use client";

import { Bell, CreditCard, Mail, ShieldCheck, Sparkles, Target, UserRound, type LucideIcon } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, type ComponentType } from "react";
import { useSession } from "@/app/(app)/AppShell";
import { Loading, PageHeader } from "@/app/components/common";
import { AccountTab } from "@/app/components/settings/AccountTab";
import { AiTab } from "@/app/components/settings/AiTab";
import { MailboxesTab } from "@/app/components/settings/MailboxesTab";
import { NotificationsTab } from "@/app/components/settings/NotificationsTab";
import { PlanTab } from "@/app/components/settings/PlanTab";
import { ProfileTab } from "@/app/components/settings/ProfileTab";
import { SearchTab } from "@/app/components/settings/SearchTab";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/components/ui/tabs";

const TABS: { id: string; label: string; icon: LucideIcon; View: ComponentType; only?: "local" | "cloud" }[] = [
  { id: "profile", label: "Profile", icon: UserRound, View: ProfileTab },
  { id: "search", label: "Job search", icon: Target, View: SearchTab },
  { id: "mailboxes", label: "Mailboxes", icon: Mail, View: MailboxesTab },
  { id: "ai", label: "AI", icon: Sparkles, View: AiTab, only: "local" },
  { id: "plan", label: "Plan & usage", icon: CreditCard, View: PlanTab, only: "cloud" },
  { id: "notifications", label: "Notifications", icon: Bell, View: NotificationsTab },
  { id: "account", label: "Account", icon: ShieldCheck, View: AccountTab },
];

function Settings() {
  const params = useSearchParams();
  const { local } = useSession();
  const tabs = TABS.filter((t) => !t.only || t.only === (local ? "local" : "cloud"));
  const wanted = params.get("tab");
  // Coming back from connecting a mailbox
  const tab = tabs.some((t) => t.id === wanted) ? wanted! : params.get("connect") || params.get("mailbox_error") ? "mailboxes" : "profile";
  // On a phone the row of tabs is wider than the screen
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const [box, it] = [row.current, row.current?.querySelector<HTMLElement>("[data-state=active]")];
    if (box && it) box.scrollLeft = it.offsetLeft - box.offsetLeft - (box.clientWidth - it.offsetWidth) / 2;
  }, [tab]);
  return (
    <>
      <PageHeader title="Settings" subtitle={`Your profile, what you're looking for, the mailboxes we send from and your ${local ? "AI" : "account"}.`} />
      {/* Only the address changes: nothing has to be loaded for it */}
      <Tabs value={tab} onValueChange={(t) => window.history.replaceState(null, "", `/settings?tab=${t}`)}>
        <TabsList ref={row}>
          {tabs.map((t) => (
            <TabsTrigger key={t.id} value={t.id}>
              <t.icon /> {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {tabs.map((t) => (
          <TabsContent key={t.id} value={t.id}>
            <t.View />
          </TabsContent>
        ))}
      </Tabs>
    </>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Settings />
    </Suspense>
  );
}
