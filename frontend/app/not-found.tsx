import Link from "next/link";
import { StatusPage } from "@/app/components/public/StatusPage";
import { HOME, PRIMARY, SECONDARY } from "@/app/components/public/styles";

export default function NotFound() {
  return (
    <StatusPage word="404" stamp={["RETURN TO SENDER", "NO SUCH PAGE · ADDRESS UNKNOWN"]} title="This page doesn’t exist." sub="It may have moved, or the link is wrong.">
      <Link href={HOME} className={PRIMARY}>
        Back to home
      </Link>
      <Link href="/dashboard" className={SECONDARY}>
        Open Miso
      </Link>
    </StatusPage>
  );
}
