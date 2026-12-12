"use client"; // Error boundaries must be Client Components

import Link from "next/link";
import { useEffect } from "react";
import { StatusPage } from "@/app/components/public/StatusPage";
import { HOME, PRIMARY, SECONDARY } from "@/app/components/public/styles";

/** Shown when a page throws. `retry` re-renders the page that failed. */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;

  return (
    <StatusPage
      word="oops"
      fontSize={360}
      stamp={["DELIVERY FAILED", "PLEASE TRY AGAIN"]}
      title="Something went wrong."
      sub="It’s on our side. Try again in a moment."
      note={digest ? `Error ID ${digest}` : undefined}
    >
      <button type="button" onClick={() => retry()} className={PRIMARY}>
        Try again
      </button>
      <Link href={HOME} className={SECONDARY}>
        Back to home
      </Link>
    </StatusPage>
  );
}
