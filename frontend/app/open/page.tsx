import { notFound } from "next/navigation";
import { OpenMiso } from "@/app/components/auth/OpenMiso";

export const metadata = { title: "Open Miso", robots: { index: false, follow: false } };

/** The way in on somebody's own computer. The website has a sign-in page instead. */
export default function Page() {
  if (process.env.MISO_EDITION !== "local") notFound();
  return <OpenMiso />;
}
