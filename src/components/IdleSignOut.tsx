"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import { ACTIVITY_EVENT, HEARTBEAT_MS, IDLE_MS, WARN_MS } from "@/lib/idle";
import { Button } from "./ui";
import { usePresence } from "./usePresence";

/** Shared by every open tab, so working in one keeps the others signed in too. */
const LAST_ACTIVE_KEY = "cc-last-active";
/** What counts as the photographer doing something here. Moving the pointer alone does not. */
const EVENTS = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;

function readShared(): number {
  try {
    return Number(localStorage.getItem(LAST_ACTIVE_KEY)) || 0;
  } catch {
    return 0;
  }
}

function writeShared(time: number): void {
  try {
    localStorage.setItem(LAST_ACTIVE_KEY, String(time));
  } catch {
    // Private windows may refuse; this tab still keeps its own time.
  }
}

/**
 * Signs the photographer out after 2 hours without activity (see lib/idle),
 * with a minute's warning and a way to stay. Edits arriving from Lightroom
 * or Resolve count as activity, so nobody is signed out mid-edit. The
 * server enforces the same limit; this is the friendly side of it.
 */
export function IdleSignOut() {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const warning = usePresence(secondsLeft !== null, 280);
  // Kept while the warning fades out, so it doesn't flash "0 seconds".
  const [shown, setShown] = useState(60);
  if (secondsLeft !== null && secondsLeft !== shown) setShown(secondsLeft);
  const stay = useRef<() => void>(() => undefined);

  useEffect(() => {
    // Opening the page is activity, and the page's own requests just told the server.
    let last = Date.now();
    let told = last;
    let ending = false;
    writeShared(last);

    const tellServer = (now: number) => {
      told = now;
      api("/api/auth/activity", { method: "POST" }).catch(() => undefined);
    };
    const mark = () => {
      const now = Date.now();
      // Every few seconds is plenty; scrolling fires many events.
      if (now - last < 5000) return;
      last = now;
      writeShared(now);
    };
    stay.current = () => {
      last = Date.now();
      writeShared(last);
      tellServer(last);
      setSecondsLeft(null);
    };

    const check = () => {
      if (ending) return;
      const now = Date.now();
      last = Math.max(last, readShared());
      const quiet = now - last;
      if (quiet >= IDLE_MS) {
        ending = true;
        void api("/api/auth/sign-out", { method: "POST", keepalive: true })
          .catch(() => undefined)
          .finally(() => {
            // A full page load, so nothing from the ended session stays in memory.
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination
            window.location.href = "/sign-in?reason=idle";
          });
        return;
      }
      setSecondsLeft(quiet >= IDLE_MS - WARN_MS ? Math.ceil((IDLE_MS - quiet) / 1000) : null);
      if (last > told && now - told >= HEARTBEAT_MS) tellServer(now);
    };

    for (const name of EVENTS) window.addEventListener(name, mark, { passive: true, capture: true });
    window.addEventListener(ACTIVITY_EVENT, mark);
    // Coming back to the tab (or the computer waking) checks at once.
    document.addEventListener("visibilitychange", check);
    const timer = setInterval(check, 1000);
    return () => {
      for (const name of EVENTS) window.removeEventListener(name, mark, { capture: true });
      window.removeEventListener(ACTIVITY_EVENT, mark);
      document.removeEventListener("visibilitychange", check);
      clearInterval(timer);
    };
  }, []);

  if (!warning.mounted) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[var(--cc-below-screen)] z-40 flex justify-center p-4">
      <div
        role="alertdialog"
        aria-labelledby="idle-title"
        aria-describedby="idle-body"
        className={`${warning.leaving ? "cc-sink" : "cc-rise"} glass pointer-events-auto w-full max-w-md rounded-2xl p-4 shadow-lg`}
      >
        <p id="idle-title" className="text-sm font-medium text-stone-900">
          Still there?
        </p>
        <p id="idle-body" className="mt-1 text-sm text-stone-600">
          It&apos;s been quiet for a while, so you&apos;ll be signed out in {shown} second
          {shown === 1 ? "" : "s"} to keep your work private.
        </p>
        <div className="mt-3 flex justify-end">
          <Button variant="primary" onClick={() => stay.current()} autoFocus>
            Stay signed in
          </Button>
        </div>
      </div>
    </div>
  );
}
