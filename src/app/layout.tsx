import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible_Next, Bricolage_Grotesque, Geist_Mono, Instrument_Sans } from "next/font/google";
import { Suspense, type ReactNode } from "react";
import { AccountBar } from "@/components/AccountBar";
import { DepthLight } from "@/components/DepthLight";
import { DockIconLinks } from "@/components/DockIcon";
import { LookPainter } from "@/components/LookPainter";
import { NativeAppBridge } from "@/components/NativeAppBridge";
import { SmoothDetails } from "@/components/SmoothDetails";
import { ReadAloud } from "@/components/companion/ReadAloud";
import { SpiritColors } from "@/components/companion/SpiritColors";
import { PrefsSync } from "@/components/PrefsSync";
import { PublishTicker } from "@/components/PublishTicker";
import { Walkthrough } from "@/components/Walkthrough";
import { UpgradeSheet } from "@/components/UpgradeSheet";
import { VoiceProvider } from "@/components/VoiceContext";
import { isHosted } from "@/lib/storage";
import { FIRST_PAINT_CSS, THEME_SCRIPT } from "@/lib/theme";
import { HostedProvider } from "@/lib/useHosted";
import { IdleSignOut } from "@/components/IdleSignOut";
import { OldChrome } from "@/components/home/OldChrome";
import { launchImages } from "@/lib/launchScreens";
import "./globals.css";

// Self-hosted at build time: visitors' browsers never contact Google.
// Bricolage Grotesque for display, Instrument Sans for reading (both variable fonts).
const bricolage = Bricolage_Grotesque({ subsets: ["latin"], weight: ["500", "700"], variable: "--font-bricolage", display: "swap" });
const instrument = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-geist-mono", display: "swap" });
// The "Easier to read" font (Settings > Accessibility): only downloaded by people who turn it on.
const atkinson = Atkinson_Hyperlegible_Next({ subsets: ["latin"], variable: "--font-atkinson", display: "swap", preload: false });

export const metadata: Metadata = {
  title: "Creative Companion",
  description: "Turn a shoot into reviewed marketing drafts.",
  // Opens in its own window when added to the Dock or home screen.
  // startupImage: iOS shows the app's own ground while it starts, never plain white (lib/launchScreens).
  appleWebApp: { capable: true, title: "Companion", statusBarStyle: "default", startupImage: launchImages() },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f1ea" },
    { media: "(prefers-color-scheme: dark)", color: "#121210" },
  ],
};

/**
 * The frame around every page: fonts, the theme (set before the page paints), your colors, settings sync,
 * the top bar and the voice bar with the companion. Each page's own content goes in `children`.
 */
export default function RootLayout({ children }: { children: ReactNode }) {
  // CC_STORAGE is set at build time on the host, so this is fixed per deployment.
  const hosted = isHosted();
  return (
    // The theme script sets class="dark" before React loads, so the class may differ from the server's.
    <html lang="en" className={`${bricolage.variable} ${instrument.variable} ${geistMono.variable} ${atkinson.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        {/* Paints the app's ground from the very first frame, before the stylesheet arrives (see FIRST_PAINT_CSS). */}
        <style dangerouslySetInnerHTML={{ __html: FIRST_PAINT_CSS }} />
      </head>
      <body className="min-h-dvh text-stone-900 antialiased">
        {/* The soft light behind every page (the Tour look). */}
        <OldChrome>
          <DepthLight />
        </OldChrome>
        <DockIconLinks />
        {/* The iPhone app's few native touches; nothing in a browser. */}
        <NativeAppBridge />
        {/* It follows the page address too, which isn't known while prerendering. */}
        <Suspense fallback={null}>
          <LookPainter />
        </Suspense>
        <SpiritColors />
        <ReadAloud />
        {/* Every <details> glides open and shut instead of jumping. */}
        <SmoothDetails />
        {/* It follows the page address, which isn't known while prerendering. */}
        <Suspense fallback={null}>
          <PrefsSync />
        </Suspense>
        <HostedProvider hosted={hosted}>
          <VoiceProvider>
          {/* The new Home has its own frame; there only the idle sign-out stays (components/home/OldChrome). */}
          <OldChrome instead={hosted ? <IdleSignOut /> : null}>
            <AccountBar />
            {/* Hosted, the account bar shows it once someone is signed in. */}
            {!hosted && <Walkthrough />}
          </OldChrome>
          {/* Locally, the open app sends scheduled posts when they're due. */}
          {!hosted && <PublishTicker />}
          {children}
          {/* Plans exist only online; the local app is never refused for its plan. */}
          {hosted && <UpgradeSheet />}
          </VoiceProvider>
        </HostedProvider>
      </body>
    </html>
  );
}
