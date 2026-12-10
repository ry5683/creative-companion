"use client";

import { useCallback, useEffect, useState } from "react";
import { companionSay } from "./store";

/**
 * Your square in the bar is the microphone, with no mic drawn on it. On
 * your first few visits it says so: it glows softly (breathing, in your
 * color) and he says "Tap your square to talk to me" once (never "tap me":
 * the square is yours, not his). After that, or as soon as you've
 * tapped it once, it rests still like any app's main button.
 *
 * The tip waits until the welcome is over and the mark has landed in the
 * bar, and never talks over the guided tour or setup.
 */

const KEY = "cc-mic-hint";
const SESSION_KEY = "cc-mic-hint-visit";
/** Visits that get the glow and the tip. */
export const HINT_VISITS = 3;

type Hint = { visits: number; used: boolean };

function read(): Hint {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Hint> | null;
    return { visits: Math.max(0, Number(raw?.visits) || 0), used: raw?.used === true };
  } catch {
    return { visits: 0, used: false };
  }
}

function write(h: Hint): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(h));
  } catch {
    // Private mode: the hint shows again next visit; harmless.
  }
}

/** Counts this visit (once per browser session) and says whether the hint is still on. */
function countVisit(): Hint {
  const h = read();
  try {
    if (sessionStorage.getItem(SESSION_KEY) !== "1") {
      sessionStorage.setItem(SESSION_KEY, "1");
      h.visits += 1;
      write(h);
    }
  } catch {
    // No session storage: count nothing.
  }
  return h;
}

/** Whether a hint may show at all: not on a first visit's welcome, the tour or setup. */
function busyScreen(): boolean {
  return (
    !!document.querySelector(".cc-hello, .cc-tour-film, .cc-tour-guide, .cc-tour-dim") ||
    location.pathname.startsWith("/setup") ||
    location.pathname.startsWith("/welcome")
  );
}

/**
 * For the voice bar: `hint` is true while your square should glow. Call
 * `used()` when it's tapped. `off` keeps it all quiet (no microphone here).
 */
export function useMicHint(off: boolean): { hint: boolean; used: () => void } {
  const [hint, setHint] = useState(false);

  useEffect(() => {
    if (off) return;
    const h = countVisit();
    if (h.used || h.visits > HINT_VISITS) return;
    let said = false;
    let calmSince = 0;
    // Poll gently until the welcome has gone and the mark has landed, then glow and say it once.
    const timer = setInterval(() => {
      if (busyScreen()) {
        calmSince = 0;
        return;
      }
      calmSince ||= performance.now();
      if (performance.now() - calmSince < 700) return;
      setHint(true);
      if (!said) {
        said = true;
        companionSay("Tap your square to talk to me.", 3200);
      }
      clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [off]);

  const used = useCallback(() => {
    setHint(false);
    const h = read();
    if (!h.used) write({ ...h, used: true });
  }, []);

  return { hint: hint && !off, used };
}
