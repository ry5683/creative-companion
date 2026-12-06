"use client";

import { useEffect } from "react";

/**
 * Counts this view of the landing page for the founder's Insights page
 * (POST /api/site-visit). No cookie, nothing stored in the browser, and
 * nothing at all when the browser asks not to be tracked.
 */
export function CountVisit() {
  useEffect(() => {
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (nav.doNotTrack === "1" || nav.globalPrivacyControl === true) return;
    const body = new Blob([JSON.stringify({ kind: "view" })], { type: "application/json" });
    if (!nav.sendBeacon?.("/api/site-visit", body)) {
      void fetch("/api/site-visit", { method: "POST", body, keepalive: true }).catch(() => {});
    }
  }, []);
  return null;
}
