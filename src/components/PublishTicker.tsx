"use client";

import { useEffect } from "react";

/**
 * The local app has no server running on a schedule, so while it's open it
 * asks itself once a minute to send any posts that are due. Online, a
 * scheduled job does this instead (docs/publishing.md), so the layout leaves this out.
 */
export function PublishTicker() {
  useEffect(() => {
    const tick = () => void fetch("/api/publish/run", { method: "POST" }).catch(() => undefined);
    const first = setTimeout(tick, 5_000);
    const every = setInterval(tick, 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, []);
  return null;
}
