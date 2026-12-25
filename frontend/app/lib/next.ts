/**
 * The page to go to after signing in, or null. The address bar can say anything, so only a page of this
 * site passes: not another site, however the address is spelled ("//evil.com", "/\\evil.com", "/.//evil.com").
 */
export function safeNext(next: string | null | undefined): string | null {
  if (!next) return null;
  try {
    const { origin, pathname, search, hash } = new URL(next, window.location.origin);
    if (origin !== window.location.origin || /^\/[/\\]/.test(pathname) || /^\/(?:auth|open)\b/.test(pathname)) return null;
    return pathname + search + hash;
  } catch {
    return null;
  }
}
