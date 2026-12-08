"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { flushPrefs, syncPrefs } from "@/lib/prefsSync";
import { syncCapture } from "@/lib/site/store";
import { isLandingPage, isPublicPage } from "@/lib/publicPages";
/**
 * Brings your settings and website capture in from your account once a
 * visit, as soon as you're signed in (lib/prefsSync.ts), and sends a change
 * that's still waiting when the page closes.
 */
export function PrefsSync() {
  const pathname = usePathname();
  const done = useRef(false);
  const busy = useRef(false);
  useEffect(() => {
    // Signed out (signing in, or the public landing page), the account can't be reached: tried again on the next page (after signing in).
if (done.current || busy.current || pathname?.startsWith("/sign-in") || isLandingPage(pathname) || isPublicPage(pathname)) return;    busy.current = true;
    void syncPrefs()
      .then(async (ok) => {
        done.current = ok;
        if (ok) await syncCapture();
      })
      .finally(() => {
        busy.current = false;
      });
  }, [pathname]);
  useEffect(() => {
    window.addEventListener("pagehide", flushPrefs);
    return () => window.removeEventListener("pagehide", flushPrefs);
  }, []);
  return null;
}
