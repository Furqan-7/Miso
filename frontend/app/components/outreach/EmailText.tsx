import { cn } from "@/app/lib/utils";
import type { EmailBody } from "@/app/types/api";

/** What an email says. Online, an older text comes out of the user's own mailbox, which takes a moment and can fail. */
export function EmailText({ email, className }: { email: EmailBody | null | undefined; className?: string }) {
  if (!email) return <p className={cn("animate-pulse text-xs text-subtle-foreground", className)}>Getting the text from your mailbox…</p>;
  if (!email.body) return <p className={cn("text-xs text-subtle-foreground", className)}>{email.textNote ?? "This email has no text."}</p>;
  return <p className={cn("prose-plain", className)}>{email.body}</p>;
}
