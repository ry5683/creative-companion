"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { isNativeApp } from "@/lib/nativeApp";

/**
 * Only does anything inside the iPhone app (lib/nativeApp.ts): marks the
 * page as the app (html[data-app="ios"]), keeps the status bar's text
 * readable on the app's light or dark ground, and opens the page a tapped
 * notification points to. In a browser it renders nothing and loads nothing.
 */
export function NativeAppBridge() {
  const router = useRouter();

  useEffect(() => {
    if (!isNativeApp()) return;
    const root = document.documentElement;
    root.dataset.app = "ios";
    let stopped = false;
    const cleanups: (() => void)[] = [];

    void import("@capacitor/status-bar").then(({ StatusBar, Style }) => {
      if (stopped) return;
      // Dark text on the cream ground, light text on the dark one; the theme can change at any time (Settings, or the device).
      const paint = () => void StatusBar.setStyle({ style: root.classList.contains("dark") ? Style.Dark : Style.Light }).catch(() => undefined);
      paint();
      const watch = new MutationObserver(paint);
      watch.observe(root, { attributes: true, attributeFilter: ["class"] });
      cleanups.push(() => watch.disconnect());
    });

    void import("@capacitor/push-notifications").then(async ({ PushNotifications }) => {
      if (stopped) return;
      // The server puts the page to open in "url" (lib/social/apns.ts): only ever a path on this site.
      const handle = await PushNotifications.addListener("pushNotificationActionPerformed", ({ notification }) => {
        const url = (notification.data as { url?: unknown } | undefined)?.url;
        if (typeof url === "string" && url.startsWith("/") && !url.startsWith("//")) router.push(url);
      });
      if (stopped) void handle.remove();
      else cleanups.push(() => void handle.remove());
    });

    return () => {
      stopped = true;
      cleanups.forEach((stop) => stop());
    };
  }, [router]);

  return null;
}
