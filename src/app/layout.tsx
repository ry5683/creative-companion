import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AccountBar } from "@/components/AccountBar";
import { isHosted } from "@/lib/storage";
import { HostedProvider } from "@/lib/useHosted";
import "./globals.css";

export const metadata: Metadata = {
  title: "Creative Companion",
  description: "Turn a wedding you photographed into reviewed marketing drafts.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#fafaf9",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  // CC_STORAGE is set at build time on the host, so this is fixed per deployment.
  const hosted = isHosted();
  return (
    <html lang="en">
      <body className="min-h-screen bg-stone-50 text-stone-900 antialiased">
        <HostedProvider hosted={hosted}>
          {hosted && <AccountBar />}
          {children}
        </HostedProvider>
      </body>
    </html>
  );
}
