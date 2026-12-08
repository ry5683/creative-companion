import { useEffect, useState } from "react";
import { ALWAYS_ON_ENABLED } from "@/lib/wakeWord";

/**
 * Hands-free: after each thing you say, the mic opens again by itself, so
 * the whole app can be used by voice without touching it again. It stops
 * when you say "stop listening", tap your square, or say nothing for a few
 * seconds. Off unless turned on (Settings), remembered in this browser.
 * The first tap is still needed: browsers only open the mic after a tap.
 *
 * Hidden for now, with Always on (Ryan, Dec 8: don't offer a listening mode
 * yet). HANDS_FREE_ENABLED follows the same build flag
 * (NEXT_PUBLIC_CC_ALWAYS_ON, lib/wakeWord.ts); off, it's never on, whatever
 * this browser saved, and Settings and setup don't show it.
 */
export const HANDS_FREE_ENABLED = ALWAYS_ON_ENABLED;

const KEY = "cc-hands-free";
const EVENT = "cc-hands-free-change";

export function handsFreeOn(): boolean {
  if (!HANDS_FREE_ENABLED) return false;
  try {
    return window.localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
}

export function setHandsFree(on: boolean): void {
  try {
    window.localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    // Applies until the page closes.
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: on }));
}

export function useHandsFree(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const update = (event?: Event) => setOn(HANDS_FREE_ENABLED && (event instanceof CustomEvent ? event.detail === true : handsFreeOn()));
    update();
    window.addEventListener(EVENT, update);
    return () => window.removeEventListener(EVENT, update);
  }, []);
  return on;
}

/** "Stop listening", "that's all", "I'm done": ends hands-free for now. */
export function isStopListening(text: string): boolean {
  return /^(?:(?:ok(?:ay)?|thanks?|thank you)[, ]+)?(?:stop listening|stop|that'?s all|that'?s it|i'?m done|done for now|go to sleep|goodbye|bye)[.!]*$/i.test(text.trim());
}
