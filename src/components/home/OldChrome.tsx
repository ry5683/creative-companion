"use client";

import { NEW_LOOK_COOKIE } from "@/lib/newHome";
import { useLayoutEffect, useSyncExternalStore, type ReactNode } from "react";

/**
 * The new Home brings its own frame (rail, bottom bar, companion), so the old
 * one (top bar, voice bar with the flying companion, the welcome, the tour,
 * pop-ups) is not mounted while it is on screen.
 *
 * It used to stay mounted and be hidden by CSS. That broke the app: Next keeps
 * the page you left in the document, hidden, so after a tap on "New shoot" the
 * rule still matched and hid the next page too (a blank screen), and pop-ups
 * from the hidden frame could take the screen over unseen. Now the new Home
 * says when it is showing, and the old frame steps out of the tree.
 *
 * "Showing" follows the new Home's effects, which React tears down when the
 * page is hidden after a navigation and sets up again when you come back.
 */

let shown = 0;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
const tell = () => listeners.forEach((fn) => fn());

/** True while the new Home is the page on screen. */
export function useNewHomeShown(): boolean {
  return useSyncExternalStore(subscribe, () => shown > 0, () => false);
}

/** Put on the new Home: marks it as on screen for as long as it is. */
export function NewHomeShown() {
  useLayoutEffect(() => {
    shown += 1;
    tell();
    // From here the old frame is out of the tree, so new-home.css stops hiding it by CSS.
    document.documentElement.setAttribute("data-nh-live", "");
    // The old welcome and tour stay away for the rest of this visit (lib/newHome newLookHere).
    try {
      sessionStorage.setItem(NEW_LOOK_COOKIE, "on");
    } catch {
      // Private windows may refuse; the cookie still says so.
    }
    return () => {
      shown -= 1;
      tell();
    };
  }, []);
  return null;
}

/** The old frame: left out while the new Home is on screen, `instead` shown in its place. */
export function OldChrome({ children, instead = null }: { children: ReactNode; instead?: ReactNode }) {
  return useNewHomeShown() ? instead : children;
}
