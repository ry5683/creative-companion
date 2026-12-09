import type { CapacitorConfig } from "@capacitor/cli";

/**
 * The iPhone app (docs/ios-app.md): a native shell that opens the live
 * site, so every merge to main reaches the app without an App Store
 * update. Only the shell itself (this file, folder ios/) needs a new build.
 *
 * CC_APP_URL points a build at another copy of the site (a preview), e.g.
 * CC_APP_URL=https://preview.example.com npx cap sync ios
 */
const site = process.env.CC_APP_URL?.trim() || "https://creative-companion.app";

const config: CapacitorConfig = {
  appId: "app.creativecompanion.ios",
  appName: "Creative Companion",
  // Only used when the site can't be reached: ios-shell/offline.html says so and offers to try again.
  webDir: "ios-shell",
  // Lets the site tell it's inside the app (lib/nativeApp.ts NATIVE_APP_AGENT).
  appendUserAgent: "CreativeCompanioniOS",
  server: {
    url: site,
    errorPath: "offline.html",
    // Sign in with Apple's pages stay inside the app; every other site opens in Safari.
    allowNavigation: ["appleid.apple.com", "*.supabase.co"],
  },
  ios: {
    // The page draws under the status bar and home indicator and pads itself with env(safe-area-inset-*), like the Home Screen app.
    contentInset: "never",
    // The cream ground, so nothing flashes white before the page paints (dark mode: AppViewController.swift).
    backgroundColor: "#f4f1ea",
    scheme: "Creative Companion",
  },
  plugins: {
    // The web view shrinks above the keyboard, so the voice bar and text boxes sit on top of it.
    Keyboard: { resize: "native" },
  },
};

export default config;
