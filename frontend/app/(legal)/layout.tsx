import { PublicFooter, PublicHeader } from "@/app/components/public/Chrome";
import { PAGE } from "@/app/components/public/styles";
import { onlineNow } from "@/app/services/api";

/** Terms and Privacy: the landing page's header and colours around a long document. */
export default async function LegalLayout({ children }: { children: React.ReactNode }) {
  const { open } = await onlineNow();
  return (
    <div className={PAGE}>
      <PublicHeader open={open} />
      {children}
      <PublicFooter />
    </div>
  );
}
