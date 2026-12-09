"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useYourSquare } from "@/lib/yourSquare";
import { CheckIcon } from "./icons";
import { toReviewLabel, useWaitingState } from "./NavTabs";

/**
 * Your square in the bar as a quiet status light (lib/yourSquare.ts says
 * why). Drawn inside the voice bar's mark button, over your square, and
 * never moves it:
 *
 * - Something new waiting for your yes: the count pops onto its corner once
 *   and stays until you've been to Home (where that list is). No glow: a
 *   soft breathing glow means "tap your square to talk" (lib/companion/micHint.ts),
 *   only on your first few visits.
 * - Photos being added: it fills from the bottom in your color.
 * - Photos all in, or a change saved: a small check pops on its corner.
 * - Offline: it dims until you're back.
 *
 * Every color is your square's own (var(--you)). With Less motion the count
 * and the check fade in instead of popping.
 */

/** How many waiting shoots you've already seen on Home. */
const SEEN_KEY = "cc-waiting-seen";
/** How long the check stays, in ms. */
const CHECK_MS = 1600;

const isHome = (path: string) => path === "/" || path.startsWith("/projects/");

function readSeen(): number | null {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    return raw === null ? null : Number(raw) || 0;
  } catch {
    return null;
  }
}

const SEEN_EVENT = "cc-waiting-seen";

function writeSeen(n: number): void {
  try {
    localStorage.setItem(SEEN_KEY, String(n));
  } catch {
    // Private mode: it just glows again next time.
  }
  window.dispatchEvent(new Event(SEEN_EVENT));
}

function subscribeSeen(listener: () => void): () => void {
  window.addEventListener(SEEN_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(SEEN_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}

/** True while something new waits that you haven't looked at on Home yet. */
function useSomethingNew(): { fresh: boolean; waiting: number } {
  const path = usePathname() ?? "/";
  const { n: waiting, loaded } = useWaitingState();
  const seen = useSyncExternalStore(subscribeSeen, readSeen, () => null);
  useEffect(() => {
    if (!loaded) return;
    // First time ever, or you're on Home looking at the list: what's there now counts as seen.
    // Fewer waiting than before (you approved some): lower the mark so the next one glows.
    const stored = readSeen();
    if (stored === null || isHome(path) || waiting < stored) {
      if (stored !== waiting) writeSeen(waiting);
    }
  }, [loaded, waiting, path]);
  return { fresh: loaded && seen !== null && waiting > seen, waiting };
}

function subscribeOnline(listener: () => void): () => void {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

/** Everything your square shows right now, worked out once for both parts below. */
function useSquareView() {
  const { adding, addedAt, savedAt } = useYourSquare();
  const online = useOnline();
  const { fresh, waiting } = useSomethingNew();

  // The check: after photos are all in, or a change is saved. Keyed so it pops each time.
  const last = Math.max(addedAt, savedAt);
  const [gone, setGone] = useState(0);
  useEffect(() => {
    if (!last) return;
    const timer = setTimeout(() => setGone(last), CHECK_MS);
    return () => clearTimeout(timer);
  }, [last]);
  const check = last > 0 && gone !== last ? last : 0;

  const words = !online
    ? "You're offline. Your changes will save when you're back."
    : adding
      ? `Adding photos: ${adding.done} of ${adding.total}`
      : fresh
        ? `New: ${toReviewLabel(waiting)}`
        : "";
  return { adding, online, fresh, waiting, check, words };
}

/** The light itself: goes inside the voice bar's mark button, over your square. */
export function YourSquareLight() {
  const { adding, online, fresh, waiting, check } = useSquareView();
  const filled = adding ? Math.max(0.06, adding.done / adding.total) : 0;
  return (
    <span className="cc-you-status" data-offline={online ? undefined : ""} aria-hidden>
      {adding && (
        <span className="cc-you-fill-box">
          <span className="cc-you-fill" style={{ transform: `scaleY(${filled})` }} />
        </span>
      )}
      {fresh && online && !adding && (
        <span key={waiting} className="cc-you-count cc-count-pop">
          {waiting > 9 ? "9+" : waiting}
        </span>
      )}
      {check > 0 && online && (
        <span key={check} className="cc-you-check cc-count-pop">
          <CheckIcon className="h-3 w-3" />
        </span>
      )}
    </span>
  );
}

/** The same, in words, for screen readers. Goes outside the button so it isn't read as the button's name. */
export function YourSquareWords() {
  const { words } = useSquareView();
  return (
    <span className="sr-only" role="status">
      {words}
    </span>
  );
}
