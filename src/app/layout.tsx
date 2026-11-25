import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AccountBar } from "@/components/AccountBar";
import { isHosted } from "@/lib/storage";
import { THEME_SCRIPT } from "@/lib/theme";
import { HostedProvider } from "@/lib/useHosted";
import "./globals.css";

export const metadata: Metadata = {
  title: "Creative Companion",
  description: "Turn a wedding you photographed into reviewed marketing drafts.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f2f4" },
    { media: "(prefers-color-scheme: dark)", color: "#141218" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  // CC_STORAGE is set at build time on the host, so this is fixed per deployment.
  const hosted = isHosted();
  return (
    // The theme script sets class="dark" before React loads, so the class may differ from the server's.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen text-stone-900 antialiased">
        <HostedProvider hosted={hosted}>
          {hosted && <AccountBar />}
          {children}
        </HostedProvider>
      </body>
    </html>
  );
}
