import { permanentRedirect } from "next/navigation";

// The landing page used to live here while it was being built. It is now the home page.
export default function MisoRedirect() {
  permanentRedirect("/");
}
