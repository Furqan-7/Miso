"use client";

import { BarChart3, Briefcase, Building2, GraduationCap, Inbox, LayoutDashboard, Pause, Play, Plus, Search, Send, ServerCog, Settings, ShieldCheck, SquareKanban, Users, Zap, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { planAllows } from "shared";
import { useAction } from "@/app/hooks/useAction";
import { api, post } from "@/app/services/api";
import type { Company, Job, User } from "@/app/types/api";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut } from "../ui/command";

/** `also`: other words that find the page. */
const PAGES: { href: string; label: string; also?: string; icon: LucideIcon }[] = [
  { href: "/dashboard", label: "Home", also: "dashboard", icon: LayoutDashboard },
  { href: "/jobs", label: "Jobs", icon: Briefcase },
  { href: "/outreach", label: "Emails", also: "outreach needs approval", icon: Send },
  { href: "/campaigns", label: "Campaigns", icon: Zap },
  { href: "/inbox", label: "Inbox", icon: Inbox },
  { href: "/tracker", label: "Tracker", icon: SquareKanban },
  { href: "/network", label: "People you know", also: "connections introductions", icon: Users },
  { href: "/analytics", label: "Results", also: "analytics", icon: BarChart3 },
  { href: "/deliverability", label: "Email health", also: "deliverability spam", icon: ShieldCheck },
  { href: "/settings", label: "Settings", icon: Settings },
];

/** ⌘K: jump to a page, run an action, or find a job / company by name. */
export function CommandMenu({ open, onOpenChange, user, onSendingChanged }: { open: boolean; onOpenChange: (o: boolean) => void; user: User; onSendingChanged: () => Promise<boolean> }) {
  const router = useRouter();
  const { run } = useAction({ toastErrors: true });
  const [q, setQ] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const query = q.trim();

  useEffect(() => {
    if (query.length < 2) return;
    let alive = true;
    const t = setTimeout(() => {
      Promise.all([api<{ items: Job[] }>(`/jobs?q=${encodeURIComponent(query)}`), api<{ items: Company[] }>(`/companies?q=${encodeURIComponent(query)}`)])
        .then(([j, c]) => {
          if (!alive) return;
          setJobs(j.items.slice(0, 6));
          setCompanies(c.items.slice(0, 5));
        })
        .catch(() => undefined);
    }, 180);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [query]);

  const go = (href: string) => {
    onOpenChange(false);
    setQ("");
    router.push(href);
  };
  const matches = (label: string) => !query || label.toLowerCase().includes(query.toLowerCase());
  const campaigns = planAllows(user.plan, "bulkCampaigns");
  const main = campaigns ? "New campaign" : "Find a job to email";
  const pages: typeof PAGES = [
    ...PAGES,
    ...(user.orgId ? [{ href: "/org", label: "Placement cell", icon: GraduationCap }] : []),
    ...(user.admin ? [{ href: "/admin", label: "Server", icon: ServerCog }] : []),
  ].filter((p) => matches(`${p.label} ${p.also ?? ""}`));
  const setPaused = (paused: boolean) =>
    run(
      "sending",
      async () => {
        onOpenChange(false);
        await post(paused ? "/sending/pause" : "/sending/resume");
        await onSendingChanged();
      },
      paused ? "All sending paused" : "Sending resumed",
    );
  const showResults = query.length >= 2;

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder="Search jobs, companies, pages…" value={q} onValueChange={setQ} />
      <CommandList>
        <CommandEmpty>No results for “{query}”</CommandEmpty>
        {showResults && jobs.length > 0 && (
          <CommandGroup heading="Jobs">
            {jobs.map((j) => (
              <CommandItem key={j.id} value={`job-${j.id}`} onSelect={() => go(`/jobs/${j.id}`)}>
                <Briefcase />
                <span className="truncate text-foreground">{j.title}</span>
                <span className="truncate text-muted-foreground">{j.companyName}</span>
                {j.match && <CommandShortcut>{j.match.score}</CommandShortcut>}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {showResults && companies.length > 0 && (
          <CommandGroup heading="Companies">
            {companies.map((c) => (
              <CommandItem key={c.id} value={`company-${c.id}`} onSelect={() => go(`/companies/${c.id}`)}>
                <Building2 />
                <span className="text-foreground">{c.name}</span>
                {c.domain && <span className="text-muted-foreground">{c.domain}</span>}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {pages.length > 0 && (
          <CommandGroup heading="Go to">
            {pages.map((p) => (
              <CommandItem key={p.href} value={`page-${p.href}`} onSelect={() => go(p.href)}>
                <p.icon />
                {p.label}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        <CommandSeparator />
        {(matches(main) || matches("pause") || matches("resume")) && (
          <CommandGroup heading="Actions">
            {matches(main) && (
              <CommandItem value="action-main" onSelect={() => go(campaigns ? "/campaigns/new" : "/jobs")}>
                {campaigns ? <Plus /> : <Search />} {main}
              </CommandItem>
            )}
            {matches("pause") && (
              <CommandItem value="action-pause" onSelect={() => void setPaused(true)}>
                <Pause /> Pause all sending
              </CommandItem>
            )}
            {matches("resume") && (
              <CommandItem value="action-resume" onSelect={() => void setPaused(false)}>
                <Play /> Resume sending
              </CommandItem>
            )}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}
