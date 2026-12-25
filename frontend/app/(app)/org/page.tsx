"use client";

import { Building, Clock, Ellipsis, GraduationCap, KeyRound, LogOut, RotateCw, ShieldCheck, ShieldOff, Trophy, UserMinus, Users, Video } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, type ReactNode } from "react";
import { STAGE_LABEL, STAGES, type Stage } from "shared";
import { useSession } from "@/app/(app)/AppShell";
import { Badge, Button, Card, CardHeader, ConfirmDialog, CopyButton, ErrorNote, initials, Input, Loading, Note, PageHeader } from "@/app/components/common";
import { Button as UIButton } from "@/app/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/app/components/ui/dropdown-menu";
import { Progress } from "@/app/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
import { useAction } from "@/app/hooks/useAction";
import { useApi } from "@/app/hooks/useApi";
import { cn } from "@/app/lib/utils";
import { post } from "@/app/services/api";
import type { Org } from "@/app/types/api";

interface Student {
  id: string;
  name: string;
  email: string;
  orgRole: "admin" | "member";
  onboardedAt: string | null;
  pipeline: Partial<Record<Stage, number>>;
  sent30d: number;
  replies30d: number;
}
interface Students {
  org: Org & { inviteCode: string };
  students: Student[];
  totals: { students: number; offers: number; interviews: number };
}

/** The same colours as the tracker and dashboard. */
const COLOR: Record<Stage, string> = { found: "var(--muted-foreground)", emailed: "var(--chart-1)", replied: "var(--success)", interview: "var(--warning)", offer: "var(--violet)", rejected: "var(--destructive)" };

function Tile({ label, value, icon, children }: { label: string; value: ReactNode; icon: ReactNode; children?: ReactNode }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between">
        <span className="text-[13px] text-secondary-foreground">{label}</span>
        <span className="flex size-7 items-center justify-center rounded-md bg-muted text-muted-foreground [&_svg]:size-4">{icon}</span>
      </div>
      <p className="mt-3 text-[26px] font-semibold leading-none tracking-tight tabular text-foreground">{value}</p>
      {children}
    </div>
  );
}

/** One stacked bar per student: how their applications split across stages. */
function PipelineBar({ pipeline }: { pipeline: Student["pipeline"] }) {
  const total = STAGES.reduce((a, s) => a + (pipeline[s] ?? 0), 0);
  if (!total) return <span className="text-[11px] text-subtle-foreground">No applications</span>;
  return (
    <div className="flex h-2 w-44 gap-[2px]" role="img" aria-label={STAGES.map((s) => `${STAGE_LABEL[s]} ${pipeline[s] ?? 0}`).join(", ")}>
      {STAGES.filter((s) => pipeline[s]).map((s) => (
        <Tooltip key={s}>
          <TooltipTrigger asChild>
            <span className="h-full rounded-[3px]" style={{ width: `${((pipeline[s] ?? 0) / total) * 100}%`, background: COLOR[s], minWidth: 4 }} />
          </TooltipTrigger>
          <TooltipContent>
            {STAGE_LABEL[s]}: {pipeline[s]}
          </TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}

/** Leaving is the same for a student and for whoever runs the group. */
function LeaveButton({ name, onlyOne }: { name: string; onlyOne?: boolean }) {
  const { user, reload } = useSession();
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState(false);
  const leave = () =>
    run(
      "leave",
      async () => {
        await post("/org/leave");
        setOpen(false);
        await reload();
      },
      `You left ${name}`,
    );
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <LogOut /> Leave
      </Button>
      <ConfirmDialog open={open} title={`Leave ${name}?`} confirm="Leave" danger busy={busy !== null} onClose={() => setOpen(false)} onConfirm={() => void leave()}>
        <p>
          You keep your account and everything in it.
          {user.plan === "college" && " You go back to the trial, or to what's left of it."}
          {onlyOne && ` You're the last one here, so ${name} closes too.`}
        </p>
        {error && (
          <div className="mt-3">
            <ErrorNote>{error}</ErrorNote>
          </div>
        )}
      </ConfirmDialog>
    </>
  );
}

function AdminView() {
  const { user } = useSession();
  const { data, error, reload } = useApi<Students>("/org/students");
  const { busy, run } = useAction({ toastErrors: true });
  const [removing, setRemoving] = useState<Student | null>(null);
  const [rotating, setRotating] = useState(false);
  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Loading />;
  const { org, students, totals } = data;
  const act = (what: string, path: string, body: object | undefined, done: string) =>
    run(
      what,
      async () => {
        await post(path, body);
        setRemoving(null);
        setRotating(false);
        await reload();
      },
      done,
    );
  return (
    <>
      <PageHeader title={org.name} subtitle="How every student's search is going, in numbers. What they write and receive stays private." actions={<LeaveButton name={org.name} onlyOne={students.length === 1} />} />
      {!org.approvedAt && (
        <div className="mb-4">
          <Note tone="warn" icon={<Clock />} title="Waiting for approval">
            We look at every new college. Students can already join with your code; everyone gets the college plan once it&apos;s approved, and we&apos;ll tell you when that happens.
          </Note>
        </div>
      )}
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Seats taken" value={`${totals.students} / ${org.seats}`} icon={<Users />}>
          <Progress value={Math.min(100, (totals.students / Math.max(org.seats, 1)) * 100)} className="mt-3 h-1" aria-label="Seats taken" />
        </Tile>
        <Tile label="In interviews" value={totals.interviews} icon={<Video />} />
        <Tile label="Offers" value={totals.offers} icon={<Trophy />} />
        <Tile label="Invite code" value={<span className="break-all font-mono text-[18px]">{org.inviteCode}</span>} icon={<KeyRound />}>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <CopyButton text={`${location.origin}/auth/signup?invite=${encodeURIComponent(org.inviteCode)}`} label="Copy link" copied="Invite link copied" />
            <Button size="sm" variant="ghost" onClick={() => setRotating(true)}>
              <RotateCw /> New code
            </Button>
          </div>
        </Tile>
      </div>
      <Card className="overflow-hidden">
        <CardHeader
          title="People"
          action={
            <div className="hidden flex-wrap gap-3 text-[11px] text-muted-foreground md:flex">
              {STAGES.map((s) => (
                <span key={s} className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full" style={{ background: COLOR[s] }} />
                  {STAGE_LABEL[s]}
                </span>
              ))}
            </div>
          }
        />
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="pl-4">Name</TableHead>
              <TableHead>Applications</TableHead>
              <TableHead className="text-right">In interviews</TableHead>
              <TableHead className="text-right">Offers</TableHead>
              <TableHead className="text-right">Sent, 30 days</TableHead>
              <TableHead className="text-right">Replies, 30 days</TableHead>
              <TableHead className="w-10 pr-4" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {students.map((s) => (
              <TableRow key={s.id}>
                <TableCell className="pl-4">
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full border bg-muted text-[10px] font-semibold text-secondary-foreground">{initials(s.name)}</span>
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 font-medium text-foreground">
                        {s.name} {s.orgRole === "admin" && <Badge tone="brand">Admin</Badge>}
                      </p>
                      <p className="text-xs text-subtle-foreground">
                        {s.email}
                        {!s.onboardedAt ? " · hasn't set up a profile yet" : ""}
                      </p>
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <PipelineBar pipeline={s.pipeline} />
                </TableCell>
                <TableCell className="text-right tabular">{s.pipeline.interview ?? 0}</TableCell>
                <TableCell className={cn("text-right tabular", (s.pipeline.offer ?? 0) > 0 && "font-semibold text-violet")}>{s.pipeline.offer ?? 0}</TableCell>
                <TableCell className="text-right tabular text-secondary-foreground">{s.sent30d}</TableCell>
                <TableCell className="text-right tabular text-secondary-foreground">{s.replies30d}</TableCell>
                <TableCell className="pr-4">
                  {s.id !== user.id && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <UIButton size="icon-sm" variant="ghost" aria-label={`Actions for ${s.name}`}>
                          <Ellipsis />
                        </UIButton>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {s.orgRole === "admin" ? (
                          <DropdownMenuItem onSelect={() => void act(s.id, `/org/students/${s.id}/role`, { role: "member" }, `${s.name} isn't an admin any more`)}>
                            <ShieldOff /> Take away admin
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem onSelect={() => void act(s.id, `/org/students/${s.id}/role`, { role: "admin" }, `${s.name} is an admin now`)}>
                            <ShieldCheck /> Make admin
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(s)}>
                          <UserMinus className="text-destructive" /> Remove from {org.name}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <ConfirmDialog
        open={removing !== null}
        title={`Remove ${removing?.name ?? ""}?`}
        confirm="Remove"
        danger
        busy={busy === "remove"}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && void act("remove", `/org/students/${removing.id}/remove`, undefined, `${removing.name} removed`)}
      >
        They keep their account and everything in it, but the college plan ends for them. With the invite code they could join again.
      </ConfirmDialog>
      <ConfirmDialog open={rotating} title="Make a new invite code?" confirm="Make a new code" busy={busy === "rotate"} onClose={() => setRotating(false)} onConfirm={() => void act("rotate", "/org/rotate-invite", undefined, "New code ready. The old one no longer works")}>
        Links and codes you shared before stop working. Everyone who already joined stays.
      </ConfirmDialog>
    </>
  );
}

function MemberView({ org }: { org: Org }) {
  return (
    <>
      <PageHeader title={org.name} actions={<LeaveButton name={org.name} />} />
      <div className="space-y-4">
        {!org.approvedAt && (
          <Note tone="warn" icon={<Clock />} title="Waiting for approval">
            We&apos;re still looking at {org.name}. You get the college plan as soon as it&apos;s approved.
          </Note>
        )}
        <Card className="p-5 text-[13px] leading-relaxed text-secondary-foreground">
          <p className="flex items-center gap-2 font-medium text-foreground">
            <GraduationCap className="size-4 text-brand" /> What others here see
          </p>
          <ul className="mt-3 list-disc space-y-1.5 pl-5">
            <li>Your placement cell sees your name, your email address, how many applications you have in each stage, and how many emails you sent and replies you got in the last 30 days. It doesn&apos;t see what you write, to whom, or what they answer.</li>
            <li>Classmates looking at a company you list in your experience see your name and the job you had there, so they can ask you about it.</li>
          </ul>
        </Card>
      </div>
    </>
  );
}

function StartView() {
  const { reload } = useSession();
  const params = useSearchParams();
  const { busy, error, run } = useAction();
  const [name, setName] = useState("");
  const [seats, setSeats] = useState("100");
  const [code, setCode] = useState(params.get("invite") ?? "");
  const create = (e: React.FormEvent) => {
    e.preventDefault();
    void run(
      "create",
      async () => {
        const r = await post<{ pending: boolean }>("/org", { name, seats: Number(seats) });
        await reload();
        return r;
      },
      ({ pending }) => (pending ? "Request sent. We'll look at it soon" : `${name} is ready`),
    );
  };
  const join = (e: React.FormEvent) => {
    e.preventDefault();
    void run(
      "join",
      async () => {
        const r = await post<{ org: { name: string } }>("/org/join", { inviteCode: code });
        await reload();
        return r;
      },
      ({ org }) => `You joined ${org.name}`,
    );
  };
  return (
    <>
      <PageHeader title="College or placement cell" subtitle="One place for a college to see how its students' job search is going. Everyone in it gets the college plan." />
      {error && (
        <div className="mb-4">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}
      <div className="grid items-start gap-4 md:grid-cols-2">
        <Card className="p-5">
          <form onSubmit={join} className="space-y-3">
            <h2 className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
              <KeyRound className="size-4 text-muted-foreground" /> Join with an invite code
            </h2>
            <Input label="Invite code" required value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" />
            <p className="text-xs leading-relaxed text-muted-foreground">Its placement cell will see your name, email address and how your search is going in numbers. Never your emails.</p>
            <Button type="submit" loading={busy === "join"}>
              Join
            </Button>
          </form>
        </Card>
        <Card className="p-5">
          <form onSubmit={create} className="space-y-3">
            <h2 className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
              <Building className="size-4 text-muted-foreground" /> Set one up for your college
            </h2>
            <Input label="College or placement cell" required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
            <Input label="How many people" type="number" required min={1} max={5000} value={seats} onChange={(e) => setSeats(e.target.value)} />
            <Button type="submit" variant="secondary" loading={busy === "create"}>
              Set it up
            </Button>
          </form>
        </Card>
      </div>
    </>
  );
}

export default function OrgPage() {
  const { user, org } = useSession();
  if (org) return user.orgRole === "admin" ? <AdminView /> : <MemberView org={org} />;
  return (
    <Suspense fallback={<Loading />}>
      <StartView />
    </Suspense>
  );
}
