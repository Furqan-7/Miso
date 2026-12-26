"use client";

import { AtSign, BadgeCheck, ChevronDown, Code, Link2, Newspaper, Pencil, PenLine, ShieldQuestion, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { Badge, Button, dateOf, ErrorNote, initials, Input, plural, Select, StatusPill } from "@/app/components/common";
import { ContactActions } from "@/app/components/outreach/Composer";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/app/components/ui/collapsible";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/app/components/ui/dialog";
import { useAction } from "@/app/hooks/useAction";
import { patch, post } from "@/app/services/api";
import type { Contact, Job } from "@/app/types/api";

const ROLE_LABEL: Record<string, string> = { founder: "Founder", cto: "CTO / Eng lead", hiring_manager: "Hiring manager", recruiter: "Recruiter", engineer: "Engineer", other: "Contact" };
const EMAIL_STATUS: Record<string, { label: string; tone: "ok" | "warn" | "bad" | "neutral" }> = {
  valid: { label: "Confirmed", tone: "ok" },
  catch_all: { label: "Can't be confirmed", tone: "warn" },
  risky: { label: "Risky", tone: "warn" },
  unknown: { label: "Not confirmed", tone: "neutral" },
  invalid: { label: "Doesn't work", tone: "bad" },
};
const EMAIL_SOURCE: Record<Contact["emailSource"], string> = {
  published: "Printed on their own site or job post",
  smtp: "Our guess, and their mail server knows it",
  api: "From a contact database",
  reply: "They wrote to you from it",
  user: "Typed in by you",
  guess: "Our guess from how the company writes its addresses",
};
const sourceOf = (c: Contact) => EMAIL_SOURCE[c.emailSource === "guess" && c.emailStatus === "valid" ? "smtp" : c.emailSource];

export function EmailStatus({ contact }: { contact: Contact }) {
  if (!contact.email) return <StatusPill>No email yet</StatusPill>;
  const printed = contact.emailSource === "published" && contact.emailStatus !== "valid" && contact.emailStatus !== "invalid";
  const status = printed ? { label: "On their site", tone: "ok" as const } : (EMAIL_STATUS[contact.emailStatus] ?? EMAIL_STATUS.unknown);
  return (
    <span className="inline-flex flex-wrap items-center gap-2" title={sourceOf(contact)}>
      <span className="font-mono text-xs text-secondary-foreground">{contact.email}</span>
      <StatusPill tone={status.tone}>{contact.emailStatus === "invalid" ? status.label : `${status.label} · ${contact.emailConfidence}%`}</StatusPill>
    </span>
  );
}

function EditContact({ contact, onClose, onSaved }: { contact: Contact; onClose: () => void; onSaved: () => void }) {
  const { busy, error, run } = useAction();
  const [form, setForm] = useState({ title: contact.title ?? "", email: contact.email ?? "", linkedinUrl: contact.linkedinUrl ?? "", twitterUrl: contact.twitterUrl ?? "", githubUrl: contact.githubUrl ?? "" });
  const field = (k: keyof typeof form) => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) });
  const save = () =>
    run(
      "save",
      () => patch<{ toApprove: number }>(`/contacts/${contact.id}`, { ...form, email: form.email || undefined }),
      (r) => (r.toApprove ? `Saved. ${plural(r.toApprove, "email")} need${r.toApprove === 1 ? "s" : ""} your OK again, because the address changed` : "Saved"),
    ).then((r) => {
      if (!r) return;
      onClose();
      onSaved();
    });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit {contact.name}</DialogTitle>
          <DialogDescription>Your changes are for you alone. Other people on Miso keep what they had.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Input label="Title" {...field("title")} />
          <Input label="Email" type="email" required={Boolean(contact.email)} {...field("email")} />
          <Input label="LinkedIn" inputMode="url" {...field("linkedinUrl")} />
          <Input label="X" inputMode="url" {...field("twitterUrl")} />
          <Input label="GitHub" inputMode="url" {...field("githubUrl")} />
          {error && (
            <div className="sm:col-span-2">
              <ErrorNote>{error}</ErrorNote>
            </div>
          )}
          <DialogFooter className="sm:col-span-2">
            <Button type="submit" loading={busy === "save"}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** One person: who they are, how sure we are of the address, and writing to them. `jobs` are the ones an email could be about. `main`: writing to this one is the page's main action. */
export function ContactRow({ contact, jobs = [], main = false, onChange }: { contact: Contact; jobs?: Pick<Job, "id" | "title">[]; main?: boolean; onChange?: () => void }) {
  const { busy, run } = useAction({ toastErrors: true });
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  // With several jobs open, which one the email is about is the user's choice, never ours
  const [jobId, setJobId] = useState(jobs.length === 1 ? jobs[0].id : "");
  const verify = () =>
    run(
      "v",
      () => post<{ verification: { status: string; reason: string; blocked?: boolean } }>(`/contacts/${contact.id}/verify`),
      ({ verification: v }) => (v.status === "valid" ? "Confirmed: this address exists" : v.status === "invalid" ? "This address doesn't exist" : v.status === "catch_all" ? "Their server accepts every address, so nobody can tell" : v.blocked ? `${v.reason}. It stays “Not confirmed”` : "Their server wouldn't say"),
    ).then(() => onChange?.());
  const posts = () => run("p", () => post<{ contact: Contact }>(`/contacts/${contact.id}/posts`), (r) => (r.contact.recentPosts.length ? "Found recent posts" : "We found nothing recent by them")).then(() => onChange?.());
  const links = [
    contact.linkedinUrl && { href: contact.linkedinUrl, label: "LinkedIn", icon: Link2 },
    contact.twitterUrl && { href: contact.twitterUrl, label: "X", icon: AtSign },
    contact.githubUrl && { href: contact.githubUrl, label: "GitHub", icon: Code },
  ].filter(Boolean) as { href: string; label: string; icon: typeof Link2 }[];

  return (
    <div className="px-4 py-3.5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full border bg-muted text-xs font-semibold text-secondary-foreground">{initials(contact.name)}</span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-foreground">
            {contact.name}
            <Badge>{ROLE_LABEL[contact.role] ?? contact.role}</Badge>
            {contact.leftAt && <Badge tone="bad">Left the company ({dateOf(contact.leftAt)})</Badge>}
          </p>
          {contact.title && <p className="text-xs text-muted-foreground">{contact.title}</p>}
          <div className="mt-1.5">
            <EmailStatus contact={contact} />
          </div>
          {contact.email && <p className="mt-1 text-[11px] text-subtle-foreground">{sourceOf(contact)}</p>}
          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-subtle-foreground">
            {links.map((l) => (
              <a key={l.label} className="inline-flex items-center gap-1 hover:text-foreground" href={l.href} target="_blank" rel="noreferrer">
                <l.icon className="size-3" /> {l.label}
              </a>
            ))}
            <span>{contact.ownerUserId ? "Only you see this person" : `Found via ${contact.source}`}</span>
          </div>
          {contact.recentPosts.length > 0 && (
            <ul className="mt-2 space-y-1">
              {contact.recentPosts.slice(0, 3).map((p) => (
                <li key={p.title} className="flex items-start gap-1.5 text-xs text-muted-foreground">
                  <Newspaper className="mt-0.5 size-3 shrink-0 text-subtle-foreground" />
                  <span className="min-w-0">
                    <span className="text-subtle-foreground">{p.source}: </span>
                    {p.url ? (
                      <a href={p.url} target="_blank" rel="noreferrer" className="hover:text-foreground hover:underline">
                        {p.title}
                      </a>
                    ) : (
                      p.title
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {contact.emailCandidates.length > 1 && !contact.emailCandidates.some((c) => c.status === "valid") && (
            <Collapsible className="mt-2">
              <CollapsibleTrigger className="group flex items-center gap-1 text-[11px] text-subtle-foreground hover:text-muted-foreground">
                <ChevronDown className="size-3 transition-transform group-data-[state=open]:rotate-180" /> Other likely addresses
              </CollapsibleTrigger>
              <CollapsibleContent>
                <ul className="mt-1.5 space-y-0.5 font-mono text-[11px] text-muted-foreground">
                  {contact.emailCandidates.map((c) => (
                    <li key={c.email}>
                      {c.email} · {c.confidence}%{c.status ? ` · ${(EMAIL_STATUS[c.status] ?? EMAIL_STATUS.unknown).label.toLowerCase()}` : ""}
                    </li>
                  ))}
                </ul>
              </CollapsibleContent>
            </Collapsible>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap gap-1.5">
          {contact.email && (
            <Button size="sm" variant="ghost" loading={busy === "v"} onClick={verify}>
              {contact.emailStatus === "valid" ? <BadgeCheck /> : <ShieldQuestion />} Verify
            </Button>
          )}
          <Button size="sm" variant="ghost" loading={busy === "p"} onClick={posts}>
            <Newspaper /> Recent posts
          </Button>
          <Button size="sm" variant="ghost" aria-label={`Edit ${contact.name}`} onClick={() => setEditing(true)}>
            <Pencil />
          </Button>
          <Button size="sm" variant={main && !open && !contact.leftAt ? "primary" : "secondary"} onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? <X /> : <PenLine />} {open ? "Close" : "Write"}
          </Button>
        </div>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
            <div className="mt-3.5 space-y-3 border-t pt-3.5 sm:ml-12">
              {jobs.length > 1 && (
                <Select label="What is it about?" value={jobId} onChange={(e) => setJobId(e.target.value)} className="max-w-md">
                  <option value="">No job in particular</option>
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.title}
                    </option>
                  ))}
                </Select>
              )}
              <ContactActions key={jobId} contact={contact} jobId={jobId || undefined} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {editing && <EditContact contact={contact} onClose={() => setEditing(false)} onSaved={() => onChange?.()} />}
    </div>
  );
}
