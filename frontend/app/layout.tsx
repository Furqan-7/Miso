import type { Metadata, Viewport } from "next";
import { ToastProvider } from "@/app/components/common";
import "@/app/globals.css";

export const metadata: Metadata = {
  title: { default: "Miso: don't just apply, email the person hiring", template: "%s · Miso" },
  description: "Miso finds jobs that fit, finds who's hiring and writes the email. You approve it, and it goes from your own inbox.",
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
