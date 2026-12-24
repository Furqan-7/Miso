"use client";

import { Bell, CreditCard, Mail, ShieldCheck, Target, UserRound } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Loading, PageHeader } from "@/app/components/common";
import { AccountTab } from "@/app/components/settings/AccountTab";
import { MailboxesTab } from "@/app/components/settings/MailboxesTab";
import { NotificationsTab } from "@/app/components/settings/NotificationsTab";
import { PlanTab } from "@/app/components/settings/PlanTab";
import { ProfileTab } from "@/app/components/settings/ProfileTab";
import { SearchTab } from "@/app/components/settings/SearchTab";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/components/ui/tabs";

const TABS = [
  { id: "profile", label: "Profile", icon: UserRound, View: ProfileTab },
  { id: "search", label: "Job search", icon: Target, View: SearchTab },
  { id: "mailboxes", label: "Mailboxes", icon: Mail, View: MailboxesTab },
  { id: "plan", label: "Plan & usage", icon: CreditCard, View: PlanTab },
  { id: "notifications", label: "Notifications", icon: Bell, View: NotificationsTab },
  { id: "account", label: "Account", icon: ShieldCheck, View: AccountTab },
];

function Settings() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const wanted = params.get("tab");
  // Coming back from connecting a mailbox
  const tab = TABS.some((t) => t.id === wanted) ? wanted! : params.get("connect") || params.get("mailbox_error") ? "mailboxes" : "profile";
  return (
    <>
      <PageHeader title="Settings" subtitle="Your profile, what you're looking for, the mailboxes we send from and your account." />
      <Tabs value={tab} onValueChange={(t) => router.replace(`${pathname}?tab=${t}`, { scroll: false })}>
        <TabsList>
          {TABS.map((t) => (
            <TabsTrigger key={t.id} value={t.id}>
              <t.icon /> {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {TABS.map((t) => (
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
