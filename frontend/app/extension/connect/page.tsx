import { ConnectExtension } from "@/app/components/auth/ConnectExtension";

export const metadata = { title: "Connect the extension", robots: { index: false, follow: false } };

/** Opened by the Chrome extension, which waits for the browser to come back to it with a code. */
export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string | string[]; challenge?: string | string[] }> }) {
  const { id, challenge } = await searchParams;
  const ok = typeof id === "string" && /^[a-p]{32}$/.test(id) && typeof challenge === "string" && /^[\w-]{43}$/.test(challenge);
  return <ConnectExtension request={ok ? { id, challenge } : null} />;
}
