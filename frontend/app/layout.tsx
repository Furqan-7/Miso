import type { Metadata, Viewport } from "next";
import { ToastProvider } from "@/app/components/common";
import "@/app/globals.css";

export const metadata: Metadata = {
  title: { default: "Miso: stop sending forms, start conversations", template: "%s · Miso" },
  description: "Find matching jobs, the right person to email, and send personalised outreach from your own inbox.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0a0a0b", colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
