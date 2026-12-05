"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { eyeColorFor } from "@/lib/companion/face";
import { LivelyEngine, type Personality } from "@/lib/companion/lively";
import {
  companionReact,
  companionSay,
  currentHold,
  effectiveMode,
  onCompanionHold,
  onCompanionReact,
  onWelcome,
  readMode,
  setShownMode,
  shownMode,
  useCompanionMode,
  useShownMode,
} from "@/lib/companion/store";

/** The personality changes only how he moves. Settings will let you pick; curious until then. */
const PERSONALITY: Personality = "curious";

const subscribeNothing = () => () => {};

/**
 * Lively mode: the overlay he flies in and the button that lets you poke,
 * drag or nudge him. It also runs the changes between modes:
 *
 * - into Lively: he wakes in the bar (BarCompanion plays it), then flies out;
 * - out of Lively: he glides home and docks, then the bar mark takes over;
 * - the welcome hands the pair over where it drew them.
 */
export function LivelyCompanion() {
  const mounted = useSyncExternalStore(subscribeNothing, () => true, () => false);
  const chosen = useCompanionMode();
  const shown = useShownMode();
  const overlay = useRef<SVGSVGElement>(null);
  const hit = useRef<HTMLButtonElement>(null);
  const engine = useRef<LivelyEngine | null>(null);
  const welcoming = useRef(false);

  // The engine, once its overlay exists.
  useEffect(() => {
    if (!mounted || !overlay.current || !hit.current) return;
    const ov = overlay.current;
    let eyes = "#191816";
    let eyesAt = -1;
    const lively = new LivelyEngine({
      overlay: ov,
      hit: hit.current,
      personality: () => PERSONALITY,
      eyeColor: () => {
        const t = performance.now();
        if (t - eyesAt > 1000) {
          eyesAt = t;
          eyes = eyeColorFor(getComputedStyle(ov).getPropertyValue("--comp"));
        }
        return eyes;
      },
      say: (text, ms) => companionSay(text, ms),
      thinking: () => currentHold() === "think",
      retired: (mode) => {
        setShownMode(mode);
        // Going Quiet ends with the idea popping in the bar.
        if (mode === "quiet") setTimeout(() => companionReact("joy"), 60);
      },
    });
    engine.current = lively;
    const offWelcome = onWelcome((detail) => {
      if (detail.phase === "start") {
        welcoming.current = true;
        lively.stop();
      } else if (shownMode() === "lively") {
        welcoming.current = false;
        lively.handOff(detail.rect);
      }
    });
    const offReact = onCompanionReact((state, kind) => {
      if (shownMode() === "lively") lively.react(state, kind === "stage" ? "stage" : "meet", kind === "stage" ? 2.2 : 1.2);
    });
    const offHold = onCompanionHold((_, state) => {
      if (shownMode() !== "lively") return;
      if (state === "listen") lively.react("listen", "meet", 0.6);
      if (state === "think") lively.go("ponder");
    });
    return () => {
      offWelcome();
      offReact();
      offHold();
      lively.stop();
      engine.current = null;
    };
  }, [mounted]);

  // Starting on a page in Lively (after the welcome, if one is about to play).
  useEffect(() => {
    if (shown !== "lively" || !engine.current) return;
    const lively = engine.current;
    if (lively.cx != null || welcoming.current) return;
    const timer = setTimeout(() => {
      if (!welcoming.current && lively.cx == null && shownMode() === "lively") lively.start("page");
    }, 400);
    return () => clearTimeout(timer);
  }, [shown]);

  // Switching modes.
  useEffect(() => {
    const lively = engine.current;
    if (!lively || shown === null) return;
    const want = effectiveMode(chosen);
    if (want === "lively" && shown !== "lively") {
      // He wakes in the bar first (BarCompanion), then flies out.
      const timer = setTimeout(() => {
        if (effectiveMode(readMode()) !== "lively") return;
        setShownMode("lively");
        lively.start("bar");
      }, shown === "quiet" ? 1900 : 1350);
      return () => clearTimeout(timer);
    }
    if (want !== "lively" && shown === "lively") {
      if (welcoming.current || lively.cx == null) setShownMode(want);
      else lively.retireTo(want === "quiet" ? "quiet" : "calm");
      return;
    }
    if (want === "lively" && shown === "lively") lively.stayLively();
    if (want !== "lively" && shown !== "lively" && want !== shown) setShownMode(want);
  }, [chosen, shown]);

  if (!mounted) return null;
  const on = shown === "lively";
  return createPortal(
    <>
      <svg ref={overlay} aria-hidden className="cc-lively-overlay" style={{ display: on ? "block" : "none" }} />
      <button
        ref={hit}
        type="button"
        aria-label="Your companion"
        className="cc-lively-hit"
        style={{ display: on ? "block" : "none" }}
      />
    </>,
    document.body,
  );
}

