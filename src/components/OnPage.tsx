"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Shows its children on the page itself (the end of <body>) instead of where
 * they're written. Pop-ups opened from the top bar need this: the bar's blur
 * makes anything "fixed" inside it fixed to the bar, not the screen, so a
 * dialog would be squeezed into the 64px bar and cut off.
 */
export function OnPage({ children }: { children: ReactNode }) {
  // False on the server and during hydration, true once in the browser.
  const inBrowser = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  return inBrowser ? createPortal(children, document.body) : null;
}

const noSubscribe = () => () => {};
