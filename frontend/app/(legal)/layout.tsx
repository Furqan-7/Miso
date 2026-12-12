import { PublicFooter, PublicHeader } from "@/app/components/public/Chrome";
import { PAGE } from "@/app/components/public/styles";

/** Terms and Privacy: the landing page's header and colours around a long document. */
export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={PAGE}>
      <PublicHeader />
      {children}
      <PublicFooter />
    </div>
  );
}
