"use client";

import {
  BarChart3,
  Bell,
  Briefcase,
  ChevronDown,
  CircleHelp,
  Download,
  GraduationCap,
  Inbox,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  PauseCircle,
  Plus,
  Puzzle,
  Search,
  Send,
  ServerCog,
  Settings,
  Share2,
  ShieldCheck,
  SquareKanban,
  UserPlus,
  UserRound,
  Users,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { initials, Loading, Note, timeAgo, useToast } from "@/app/components/common";
import { CommandMenu } from "@/app/components/shell/CommandMenu";
import { LogoMark } from "@/app/components/Logo";
import { Avatar, AvatarFallback, AvatarImage } from "@/app/components/ui/avatar";
import { Button, buttonVariants } from "@/app/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/app/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/app/components/ui/dropdown-menu";
import { Kbd } from "@/app/components/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover";
import { Progress } from "@/app/components/ui/progress";
import { Sheet, SheetContent, SheetTitle } from "@/app/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { forgetAllEdits } from "@/app/hooks/useEdits";
import { stopPush } from "@/app/lib/push";
import { cn } from "@/app/lib/utils";
import { api, post } from "@/app/services/api";
import type { Notification, Org, Profile, User } from "@/app/types/api";

interface Session {
  user: User;
  profile: Profile;
  org: Org | null;
  /** Miso runs on this person's own computer: no account, no plans, no pages for strangers. */
  local: boolean;
  reload: () => Promise<boolean>;
}
const SessionCtx = createContext<Session | null>(null);
export function useSession() {
  const s = useContext(SessionCtx);
  if (!s) throw new Error("useSession outside Shell");
  return s;
}

export interface NavCounts {
  pendingApproval: number;
  /** Emails that failed a check and wait for a look. */
  held: number;
  unhandledReplies: number;
  stages: Record<string, number>;
  sentToday: number;
  dailySendLimit: number;
  mailboxes: number;
  /** A laptop without internet. */
  offline: boolean;
}

const RAIL = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/jobs", label: "Jobs", icon: Briefcase },
  { href: "/outreach", label: "Outreach", icon: Send },
  { href: "/inbox", label: "Inbox", icon: Inbox },
  { href: "/tracker", label: "Tracker", icon: SquareKanban },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
];

const SECTION_TITLES: Record<string, string> = {
  dashboard: "Dashboard",
  jobs: "Jobs",
  companies: "Company",
  outreach: "Outreach",
  campaigns: "Campaigns",
  inbox: "Inbox",
  tracker: "Tracker",
  network: "Connections",
  analytics: "Analytics",
  deliverability: "Deliverability",
  settings: "Settings",
  org: "Placement cell",
  admin: "Server",
};

const STAGE_META = [
  { stage: "found", label: "Found", color: "text-muted-foreground" },
  { stage: "emailed", label: "Emailed", color: "text-brand" },
  { stage: "replied", label: "Replied", color: "text-success" },
  { stage: "interview", label: "Interview", color: "text-warning" },
  { stage: "offer", label: "Offer", color: "text-violet" },
  { stage: "rejected", label: "Closed", color: "text-destructive" },
];

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function avatarUrl(profile: Profile) {
  const gh = (profile.enrichment as { github?: { username?: string } }).github?.username;
  return gh ? `https://github.com/${gh}.png?size=96` : undefined;
}

// ------------------------------------------------------------------ notifications
/** The list opens where you are; opening it marks everything as read. */
function Bells({ side, className }: { side: "right" | "bottom"; className?: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // the path in the query makes this refresh on every navigation
  const { data } = useApi<{ items: Notification[]; unread: number }>(`/notifications?at=${encodeURIComponent(pathname)}`, { live: true });
  const items = data?.items ?? [];
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o && data?.unread) void post("/notifications/read-all").catch(() => undefined);
      }}
    >
      <PopoverTrigger asChild>
        <button aria-label={data?.unread ? `Notifications, ${data.unread} new` : "Notifications"} className={cn("relative flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground", className)}>
          <Bell className="size-[18px]" />
          {!!data?.unread && <span className="absolute right-2 top-2 size-2 rounded-full bg-destructive ring-2 ring-sidebar" />}
        </button>
      </PopoverTrigger>
      <PopoverContent side={side} align="end" className="w-80 p-0">
        <p className="border-b px-3 py-2.5 text-[13px] font-semibold">Notifications</p>
        <ul className="max-h-96 overflow-y-auto">
          {items.length === 0 && <li className="px-3 py-8 text-center text-xs text-muted-foreground">You&apos;re all caught up</li>}
          {items.map((n) => {
            const text = (
              <>
                <p className="text-[13px] text-foreground">{n.title}</p>
                {n.body && <p className="line-clamp-2 text-xs text-muted-foreground">{n.body}</p>}
                <p className="mt-1 text-[11px] text-subtle-foreground">{timeAgo(n.createdAt)}</p>
              </>
            );
            return (
              <li key={n.id} className="border-b last:border-0">
                {n.link ? (
                  <Link href={n.link} onClick={() => setOpen(false)} className="block px-3 py-2.5 hover:bg-accent">
                    {text}
                  </Link>
                ) : (
                  <div className="px-3 py-2.5">{text}</div>
                )}
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

// ------------------------------------------------------------------ rail
function Rail({ session: { user, profile, local }, onSignOut, onHelp }: { session: Session; onSignOut: () => void; onHelp: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Primary" className="hidden w-[52px] shrink-0 flex-col items-center gap-1 py-3 md:flex">
      <Link href="/dashboard" aria-label="Miso dashboard" className="mb-3">
        <LogoMark className="size-7" />
      </Link>
      {RAIL.map((r) => (
        <Tooltip key={r.href}>
          <TooltipTrigger asChild>
            <Link
              href={r.href}
              aria-label={r.label}
              className={cn("flex size-9 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-accent hover:text-foreground", isActive(pathname, r.href) && "bg-accent text-foreground")}
            >
              <r.icon className="size-[18px]" />
            </Link>
          </TooltipTrigger>
          <TooltipContent side="right">{r.label}</TooltipContent>
        </Tooltip>
      ))}
      <div className="mt-auto flex flex-col items-center gap-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <button onClick={onHelp} aria-label="Help and shortcuts" className="flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground">
              <CircleHelp className="size-[18px]" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">Help &amp; shortcuts</TooltipContent>
        </Tooltip>
        <Bells side="right" />
        <Tooltip>
          <TooltipTrigger asChild>
            <Link href="/settings" aria-label="Settings" className={cn("flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground", isActive(pathname, "/settings") && "bg-accent text-foreground")}>
              <Settings className="size-[18px]" />
            </Link>
          </TooltipTrigger>
          <TooltipContent side="right">Settings</TooltipContent>
        </Tooltip>
        <DropdownMenu>
          <DropdownMenuTrigger aria-label="Account" className="mt-1 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Avatar className="size-8 border border-border-strong">
              <AvatarImage src={avatarUrl(profile)} alt="" />
              <AvatarFallback>{initials(user.name)}</AvatarFallback>
            </Avatar>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="end" className="w-56">
            <DropdownMenuLabel className="normal-case tracking-normal">
              <p className="text-[13px] font-medium text-foreground">{user.name}</p>
              <p className="truncate text-[11px] font-normal text-muted-foreground">{user.email}</p>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {!local && user.publicSlug && profile.publicVisible && (
              <DropdownMenuItem asChild>
                <a href={`/p/${user.publicSlug}`} target="_blank" rel="noreferrer">
                  <UserRound /> Public profile
                </a>
              </DropdownMenuItem>
            )}
            <DropdownMenuItem asChild>
              <Link href="/settings">
                <Settings /> Settings
              </Link>
            </DropdownMenuItem>
            {!local && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={onSignOut}>
                  <LogOut /> Sign out
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </nav>
  );
}

// ------------------------------------------------------------------ sidebar
function NavItem({ href, label, icon: Icon, count, onNavigate }: { href: string; label: string; icon: typeof Send; count?: number; onNavigate?: () => void }) {
  const pathname = usePathname();
  const active = isActive(pathname, href);
  return (
    <Link
      href={href}
      onClick={onNavigate}
      className={cn("flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] text-sidebar-foreground transition hover:bg-accent hover:text-foreground", active && "bg-accent font-medium text-foreground")}
    >
      <Icon className={cn("size-4", active ? "text-foreground" : "text-muted-foreground")} />
      {label}
      {!!count && <span className="ml-auto text-[11px] tabular text-muted-foreground">{count}</span>}
    </Link>
  );
}

function SidebarSection({ title, children, defaultOpen = true }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="mt-5">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center justify-between px-2 pb-1.5 text-[11px] font-medium uppercase tracking-wide text-subtle-foreground hover:text-muted-foreground">
        {title}
        <ChevronDown className={cn("size-3.5 transition-transform", !open && "-rotate-90")} />
      </button>
      {open && <div className="flex flex-col gap-0.5">{children}</div>}
    </div>
  );
}

function StageIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={cn("size-4", className)} aria-hidden>
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2.4 1.6" />
      <circle cx="8" cy="8" r="2.4" fill="currentColor" />
    </svg>
  );
}

function Sidebar({ session, counts, onNavigate, onExtension, onSignOut }: { session: Session; counts: NavCounts | null; onNavigate?: () => void; onExtension: () => void; onSignOut?: () => void }) {
  const { user, local } = session;
  const limit = counts?.dailySendLimit ?? 0;
  const used = counts?.sentToday ?? 0;
  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex h-12 items-center justify-between px-3">
        <p className="text-[13px] font-semibold text-foreground">Workspace</p>
        <span className="text-[11px] text-subtle-foreground">{user.plan === "college" && session.org ? session.org.name : "Personal"}</span>
      </div>
      <div className="flex-1 overflow-y-auto px-2 pb-3">
        <Link href="/campaigns/new" onClick={onNavigate} className={cn(buttonVariants({ variant: "outline" }), "mb-3 w-full justify-start gap-2 bg-transparent")}>
          <Plus /> New campaign
        </Link>
        <div className="flex flex-col gap-0.5">
          <NavItem href="/dashboard" label="Home" icon={LayoutDashboard} onNavigate={onNavigate} />
          <NavItem href="/jobs" label="Jobs" icon={Briefcase} onNavigate={onNavigate} />
          <NavItem href="/outreach" label="Needs approval" icon={Send} count={counts?.pendingApproval} onNavigate={onNavigate} />
          {!!counts?.held && (
            <Link href="/outreach?tab=attention" onClick={onNavigate} className="flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] text-warning transition hover:bg-accent">
              <PauseCircle className="size-4" /> On hold
              <span className="ml-auto text-[11px] tabular">{counts.held}</span>
            </Link>
          )}
          <NavItem href="/inbox" label="Inbox" icon={Inbox} count={counts?.unhandledReplies} onNavigate={onNavigate} />
          <NavItem href="/tracker" label="Tracker" icon={SquareKanban} onNavigate={onNavigate} />
        </div>
        <SidebarSection title="Workspace">
          <NavItem href="/campaigns" label="Campaigns" icon={Zap} onNavigate={onNavigate} />
          <NavItem href="/network" label="Connections" icon={Users} onNavigate={onNavigate} />
          <NavItem href="/analytics" label="Analytics" icon={BarChart3} onNavigate={onNavigate} />
          <NavItem href="/deliverability" label="Deliverability" icon={ShieldCheck} onNavigate={onNavigate} />
          {user.orgId && <NavItem href="/org" label="Placement cell" icon={GraduationCap} onNavigate={onNavigate} />}
          {user.admin && <NavItem href="/admin" label="Server" icon={ServerCog} onNavigate={onNavigate} />}
        </SidebarSection>
        <SidebarSection title="Pipeline">
          {STAGE_META.map((s) => (
            <Link key={s.stage} href="/tracker" onClick={onNavigate} className="flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] text-sidebar-foreground transition hover:bg-accent hover:text-foreground">
              <StageIcon className={s.color} />
              {s.label}
              <span className="ml-auto text-[11px] tabular text-muted-foreground">{counts?.stages[s.stage] ?? 0}</span>
            </Link>
          ))}
        </SidebarSection>
        <SidebarSection title="Try">
          {counts && counts.mailboxes === 0 && (
            <Link href="/settings?tab=mailboxes" onClick={onNavigate} className="flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] text-sidebar-foreground hover:bg-accent hover:text-foreground">
              <Mail className="size-4 text-muted-foreground" /> {local ? "Connect your mailbox" : "Connect Gmail or Outlook"}
            </Link>
          )}
          <button onClick={onExtension} className="flex h-8 items-center gap-2.5 rounded-md px-2 text-left text-[13px] text-sidebar-foreground hover:bg-accent hover:text-foreground">
            <Puzzle className="size-4 text-muted-foreground" /> Chrome extension
          </button>
          <Link href="/dashboard?recap=1" onClick={onNavigate} className="flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] text-sidebar-foreground hover:bg-accent hover:text-foreground">
            <Zap className="size-4 text-muted-foreground" /> Weekly AI recap
          </Link>
        </SidebarSection>
        {onSignOut && (
          // On a phone the icon column isn't there, so its last two buttons are here
          <div className="mt-5 flex flex-col gap-0.5 border-t pt-3 md:hidden">
            <NavItem href="/settings" label="Settings" icon={Settings} onNavigate={onNavigate} />
            {!local && (
              <button onClick={onSignOut} className="flex h-8 items-center gap-2.5 rounded-md px-2 text-left text-[13px] text-sidebar-foreground hover:bg-accent hover:text-foreground">
                <LogOut className="size-4 text-muted-foreground" /> Sign out
              </button>
            )}
          </div>
        )}
      </div>
      <div className="m-2 rounded-xl border bg-card p-3">
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-1.5 text-[12px] font-medium text-foreground">
            <Zap className="size-3.5 text-warning" /> {used} of {limit} sends today
          </p>
          {!local && <span className="rounded border border-border-strong px-1.5 py-px text-[10px] capitalize text-muted-foreground">{user.plan}</span>}
        </div>
        <Progress value={limit ? Math.min(100, (used / limit) * 100) : 0} className="mt-2.5" />
        <div className="mt-2.5 flex items-center justify-between text-[11px]">
          <span className="text-subtle-foreground">In the last 24 hours</span>
          {user.plan === "trial" ? (
            <Link href="/settings?tab=plan" className="font-medium text-foreground hover:underline">
              Upgrade
            </Link>
          ) : (
            <span className="text-muted-foreground">{session.user.sendingPaused ? "Paused" : "Sending on"}</span>
          )}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ top bar
function TopBar({ session, onMenu, onSearch }: { session: Session; onMenu: () => void; onSearch: () => void }) {
  const pathname = usePathname();
  const toast = useToast();
  const section = SECTION_TITLES[pathname.split("/")[1] ?? ""] ?? "";
  const { user, profile, org, local } = session;

  const exportCsv = async () => {
    const board = await api<{ columns: Record<string, { company: { name: string }; job: { title: string; url: string } | null; contact: { name: string } | null; stage: string; source: string; updatedAt: string }[]> }>("/crm/board");
    const rows = Object.values(board.columns).flat();
    // A spreadsheet runs a cell that starts with one of these, so it gets a ' in front
    const esc = (v: string) => `"${(v ?? "").replace(/^(?=[=+\-@\t\r])/, "'").replace(/"/g, '""')}"`;
    const csv = ["Company,Role,Contact,Stage,Source,Updated,Link", ...rows.map((r) => [r.company.name, r.job?.title ?? "", r.contact?.name ?? "", r.stage, r.source, r.updatedAt, r.job?.url ?? ""].map(esc).join(","))].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `miso-pipeline-${new Date().toISOString().slice(0, 10)}.csv` });
    a.click();
    URL.revokeObjectURL(url);
    toast(`Exported ${rows.length} applications`);
  };
  const share = async () => {
    if (!profile.publicVisible || !user.publicSlug) {
      toast("Turn on your public profile in Settings to share it", "bad");
      return;
    }
    await navigator.clipboard.writeText(`${location.origin}/p/${user.publicSlug}`);
    toast("Profile link copied");
  };
  const invite = async () => {
    await navigator.clipboard.writeText(`${location.origin}/auth/signup?invite=${encodeURIComponent(org!.inviteCode!)}`);
    toast("Student invite link copied");
  };

  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b px-3 md:px-4">
      <button onClick={onMenu} aria-label="Open menu" className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground lg:hidden">
        <Menu className="size-4" />
      </button>
      <nav aria-label="Breadcrumb" className="hidden shrink-0 items-center gap-1.5 text-[13px] sm:flex">
        <span className="text-muted-foreground">Miso</span>
        <span className="text-subtle-foreground">/</span>
        <span className="font-medium text-foreground">{section}</span>
      </nav>
      <button onClick={onSearch} className="mx-auto flex h-8 w-full min-w-0 max-w-[380px] items-center gap-2 rounded-lg border bg-card px-2.5 text-[13px] text-subtle-foreground transition hover:border-border-strong hover:text-muted-foreground">
        <Search className="size-3.5 shrink-0" />
        <span className="truncate">Search jobs, companies, pages</span>
        <Kbd className="ml-auto hidden sm:inline-flex">⌘K</Kbd>
      </button>
      <div className="flex shrink-0 items-center gap-1.5">
        <Button variant="outline" onClick={exportCsv} className="hidden bg-transparent md:inline-flex">
          <Download /> Export
        </Button>
        {!local && (
          <Button variant="outline" onClick={share} className="hidden bg-transparent sm:inline-flex">
            <Share2 /> Share
          </Button>
        )}
        <Bells side="bottom" className="md:hidden" />
        {org?.inviteCode && org.approvedAt ? (
          <Button onClick={invite}>
            <UserPlus /> Invite
          </Button>
        ) : (
          <Link href="/campaigns/new" className={buttonVariants()}>
            <Plus /> <span className="hidden sm:inline">New campaign</span>
          </Link>
        )}
      </div>
    </header>
  );
}

/** Until the address is confirmed there's no way back in after a forgotten password. */
function ConfirmEmail({ email }: { email: string }) {
  const { busy, run } = useAction({ toastErrors: true });
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <div className="flex items-center gap-3 border-b bg-muted/40 px-3 py-2 text-xs text-muted-foreground md:px-4">
      <Mail className="size-4 shrink-0" />
      <p className="min-w-0 flex-1">
        Confirm your email: we sent a link to <span className="text-foreground">{email}</span>. You need it to reset your password and to get email notices.
      </p>
      <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => run("resend", () => post("/auth/verify/resend"), "Sent. Check your spam folder too")}>
        Send it again
      </Button>
      <button aria-label="Hide" onClick={() => setHidden(true)} className="rounded-md p-1 hover:bg-accent hover:text-foreground">
        <X className="size-3.5" />
      </button>
    </div>
  );
}

/** Everything that has to leave waits by itself; this only says why nothing moves. */
function Offline() {
  return (
    <p role="status" className="flex items-center gap-3 border-b bg-warning/[0.06] px-3 py-2 text-xs text-warning md:px-4">
      <WifiOff className="size-4 shrink-0" /> Miso can&apos;t reach the internet right now. Your emails wait, and go out when you&apos;re back online.
    </p>
  );
}

// ------------------------------------------------------------------ dialogs
function ExtensionDialog({ open, onOpenChange, local }: { open: boolean; onOpenChange: (o: boolean) => void; local: boolean }) {
  const steps = [
    local ? "Click Miso's icon next to the clock and choose “Chrome extension”. Its folder opens. (Running Miso from its source code? Run pnpm build:extension and use extension/dist.)" : "Run pnpm build:extension in the project (or use the extension/ folder as is).",
    "Open chrome://extensions, turn on Developer mode, and choose Load unpacked.",
    `Pick the extension folder, pin Miso, click its icon and choose Sign in. ${local ? "This Miso opens and asks if that's all right" : "You sign in on this site, never in the extension"}.`,
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Chrome extension</DialogTitle>
          <DialogDescription>On a careers page it saves the job, finds who to email and fills in the application form. You press submit.</DialogDescription>
        </DialogHeader>
        <ol className="grid gap-3 text-[13px] text-secondary-foreground">
          {steps.map((t, i) => (
            <li key={t} className="flex gap-3">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full border bg-muted text-[11px] tabular text-foreground">{i + 1}</span>
              {t}
            </li>
          ))}
        </ol>
      </DialogContent>
    </Dialog>
  );
}

function HelpDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const rows = [
    ["⌘K", "Search jobs, companies and pages"],
    ["Undo", "Approved emails wait five minutes, and you can take them back until they leave"],
    ["On hold", "A check failed, so the email waits for you with the reason"],
    ["Pause all", "The switch on the dashboard stops every send at once"],
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Help &amp; shortcuts</DialogTitle>
          <DialogDescription>A few things that make Miso faster.</DialogDescription>
        </DialogHeader>
        <ul className="divide-y rounded-lg border">
          {rows.map(([k, v]) => (
            <li key={k} className="flex items-center gap-3 px-3 py-2.5 text-[13px]">
              <Kbd>{k}</Kbd>
              <span className="text-secondary-foreground">{v}</span>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ shell
export function Shell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { data: session, error: failed, reload } = useApi<Omit<Session, "reload">>("/auth/me");
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [extOpen, setExtOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  // the path in the query makes this refresh on every navigation
  const counts = useApi<NavCounts>(`/nav-counts?at=${encodeURIComponent(pathname)}`, { live: true });

  const newcomer = session !== null && !session.user.onboardedAt;
  useEffect(() => {
    if (newcomer) router.replace("/onboarding");
  }, [newcomer, router]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!session) {
    return (
      <div className="ui-type flex min-h-dvh items-center justify-center bg-background">
        <div className="w-full max-w-md px-4">
          {failed ? (
            <Note tone="bad" title="Your workspace didn't load" action={<Button onClick={() => void reload()}>Try again</Button>}>
              {failed}
            </Note>
          ) : (
            <Loading label="Loading your workspace…" />
          )}
        </div>
      </div>
    );
  }
  const full: Session = { ...session, reload };
  const signOut = async () => {
    // Whoever uses this browser next shouldn't see this account's replies pop up
    await stopPush().catch(() => undefined);
    await post("/auth/logout");
    forgetAllEdits();
    router.push("/auth/signin");
  };
  const fullBleed = pathname === "/dashboard";
  const wide = pathname === "/tracker" || pathname === "/inbox";

  return (
    <SessionCtx.Provider value={full}>
      <div className="ui-type flex h-dvh overflow-hidden bg-[#090909] text-[13px] text-foreground md:p-1.5">
        <div className="flex min-w-0 flex-1 overflow-hidden bg-sidebar md:rounded-2xl md:border md:border-border">
          <Rail session={full} onSignOut={signOut} onHelp={() => setHelpOpen(true)} />
          <aside aria-label="Workspace" className="hidden w-[232px] shrink-0 border-r md:border-l lg:block">
            <Sidebar session={full} counts={counts.data} onExtension={() => setExtOpen(true)} />
          </aside>
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetContent side="left" className="w-[264px] gap-0 p-0">
              <SheetTitle className="sr-only">Navigation</SheetTitle>
              <Sidebar session={full} counts={counts.data} onNavigate={() => setMenuOpen(false)} onExtension={() => setExtOpen(true)} onSignOut={signOut} />
            </SheetContent>
          </Sheet>
          <div className="flex min-w-0 flex-1 flex-col bg-background">
            <TopBar session={full} onMenu={() => setMenuOpen(true)} onSearch={() => setSearchOpen(true)} />
            {!session.local && !session.user.emailVerified && <ConfirmEmail email={session.user.email} />}
            {counts.data?.offline && <Offline />}
            <main id="main" className="relative min-h-0 flex-1 overflow-y-auto">
              {fullBleed ? children : <div className={cn("mx-auto w-full px-4 py-6 md:px-8 md:py-8", !wide && "max-w-6xl")}>{children}</div>}
            </main>
          </div>
        </div>
      </div>
      <CommandMenu open={searchOpen} onOpenChange={setSearchOpen} user={session.user} onSendingChanged={reload} />
      <ExtensionDialog open={extOpen} onOpenChange={setExtOpen} local={session.local} />
      <HelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
    </SessionCtx.Provider>
  );
}
