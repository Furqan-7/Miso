import { post } from "@/app/services/api";

export type SignIn = "google" | "microsoft";
const NEXT = "miso-after-mailbox";

/**
 * Leaves for Google or Microsoft to connect a mailbox. They send the browser back to Settings, which finishes the
 * connection. `next` is the page to go on to from there; without it, people stay in Settings.
 */
export async function leaveToConnect(who: SignIn, next?: string) {
  const { url } = await post<{ url: string }>(`/mailboxes/oauth/${who}/start`);
  try {
    if (next) sessionStorage.setItem(NEXT, next);
    else sessionStorage.removeItem(NEXT);
  } catch {
    /* storage blocked: they stay in Settings */
  }
  window.location.assign(url);
  await new Promise(() => undefined); // the page is leaving; keep the button busy until it's gone
}

/** Where to go now that the mailbox is connected. Asks once. */
export function takeNext() {
  try {
    const next = sessionStorage.getItem(NEXT);
    sessionStorage.removeItem(NEXT);
    return next;
  } catch {
    return null;
  }
}
