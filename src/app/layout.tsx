import type { Metadata, Viewport } from "next";
import { Albert_Sans, Geist_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { AccountBar } from "@/components/AccountBar";
import { DockIconLinks } from "@/components/DockIcon";
import { Walkthrough } from "@/components/Walkthrough";
import { VoiceProvider } from "@/components/VoiceContext";
import { isHosted } from "@/lib/storage";
import { THEME_SCRIPT } from "@/lib/theme";
import { HostedProvider } from "@/lib/useHosted";
import "./globals.css";

// Self-hosted at build time: visitors' browsers never contact Google.
const albert = Albert_Sans({ subsets: ["latin"], weight: ["300", "400", "500", "600"], variable: "--font-albert", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-geist-mono", display: "swap" });

export const metadata: Metadata = {
  title: "Creative Companion",
  description: "Turn a shoot into reviewed marketing drafts.",
  // Opens in its own window when added to the Dock or home screen.
  appleWebApp: { capable: true, title: "Companion", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f7f5" },
    { media: "(prefers-color-scheme: dark)", color: "#121212" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  // CC_STORAGE is set at build time on the host, so this is fixed per deployment.
  const hosted = isHosted();
  return (
    // The theme script sets class="dark" before React loads, so the class may differ from the server's.
    <html lang="en" className={`${albert.variable} ${geistMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen text-stone-900 antialiased">
        <DockIconLinks />
        <HostedProvider hosted={hosted}>
          <VoiceProvider>
          {hosted && <AccountBar />}
          {/* Hosted, the account bar shows it once someone is signed in. */}
          {!hosted && <Walkthrough />}
          {children}
          </VoiceProvider>
        </HostedProvider>
      </body>
    </html>
  );
}
