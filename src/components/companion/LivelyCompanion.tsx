"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { bornLeft } from "@/lib/companion/born";
import { eyeColorFor } from "@/lib/companion/face";
import { LivelyEngine } from "@/lib/companion/lively";
import { companionName, readLook, useLook } from "@/lib/look";
import {
  companionReact,
  companionSay,
  currentHold,
  effectiveMode,
  onCompanionHold,
  onCompanionPet,
  onCompanionReact,
  onCompanionSay,
  onWelcome,
  prefersReducedMotion,
  readMode,
  setShownMode,
  STAGE_HOLD_S,
  shownMode,
  useCompanionMode,
  useShownMode,
} from "@/lib/companion/store";
import { onCompanionTap } from "@/lib/companion/tap";
import { anyTips, closeTips, openTip, openTips, pendingCount, showTip, tipState, useTips, type Tip } from "@/lib/companion/tips";
import { TipBody } from "./TipBody";
import { bubbleMs } from "@/lib/access";
import { Named } from "../Named";
import * as status from "@/lib/companion/status";


const subscribeNothing = () => () => {};
/** How long a tip that stays until answered (a tour stop) may stay: a day. */
const STAY_MS = 86_400_000;

/**
 * Lively mode: the overlay he flies in and the button that lets you poke,
 * drag or nudge him. It also runs the changes between modes:
 *
 * - into Lively: he wakes in the bar (BarCompanion plays it), then flies out;
 * - out of Lively: he glides home and docks, then the bar mark takes over;
 * - the welcome hands the pair over where it drew them.
 *
 * It also draws his speech bubble (a tip, or a short line), which the engine
 * places beside him each frame, with a tail to his body.
 */
export function LivelyCompanion() {
  const mounted = useSyncExternalStore(subscribeNothing, () => true, () => false);
  const chosen = useCompanionMode();
  const shown = useShownMode();
  const overlay = useRef<SVGSVGElement>(null);
  const hit = useRef<HTMLButtonElement>(null);
  const engine = useRef<LivelyEngine | null>(null);
  const welcoming = useRef(false);
  const bubble = useRef<HTMLDivElement>(null);
  const tail = useRef<SVGSVGElement>(null);
  const tips = useTips();
  const open = openTip(tips);
  // A closed tip's words stay a moment, so they can fade into him as he shrinks back from the box.
  const [kept, setKept] = useState(open);
  if (open && open.key !== kept?.key) setKept(open);
  useEffect(() => {
    if (open || !kept) return;
    const timer = setTimeout(() => setKept(null), 900);
    return () => clearTimeout(timer);
  }, [open, kept]);
  const who = companionName(useLook());
  /** A short line in the bubble (Lively's companionSay). */
  const [line, setLine] = useState<{ text: string; key: number } | null>(null);
  // What the bubble showed last stays in it while it fades out, so the next tip never flashes into a plain bubble
  // before he flies off to become its box. A line he's saying does the same (see aim below).
  const [fading, setFading] = useState<typeof open>(null);
  const fadingNow = useRef(false);
  const shownTip = fading ?? (line ? null : (open ?? kept));
  const lastShown = useRef(shownTip);
  // Hovered or focused (either one): the bubble's clock stops.
  const held = useRef({ hover: false, focus: false });
  const hold = (part: "hover" | "focus", on: boolean) => {
    held.current[part] = on;
    if (engine.current) engine.current.bubHold = held.current.hover || held.current.focus;
  };

  // The engine, once its overlay exists.
  useEffect(() => {
    if (!mounted || !overlay.current || !hit.current) return;
    const ov = overlay.current;
    let eyes = "#191816";
    let eyesAt = -1;
    const lively = new LivelyEngine({
      overlay: ov,
      hit: hit.current,
      // The personality (Settings) changes only how he moves.
      personality: () => readLook().personality,
      eyeColor: () => {
        const t = performance.now();
        if (t - eyesAt > 1000) {
          eyesAt = t;
          eyes = eyeColorFor(getComputedStyle(ov).getPropertyValue("--comp"));
        }
        return eyes;
      },
      say: (text, ms) => companionSay(text, ms),
      pending: () => pendingCount(),
      bubble: () => bubble.current,
      tail: () => tail.current,
      bubbleDone: (kind) => {
        if (kind === "tip") closeTips();
        else setLine(null);
      },
      poke: () => {
        if (!anyTips()) return false;
        openTips("Still open:");
        return true;
      },
      thinking: () => currentHold() === "think",
      retired: (mode) => {
        setShownMode(mode);
        // Going Quiet ends with the idea popping in the bar.
        if (mode === "quiet") setTimeout(() => companionReact("joy"), 60);
      },
    });
    engine.current = lively;
    // For testing by hand: localStorage cc-debug = 1 puts the engine on window.__lively.
    try {
      if (localStorage.getItem("cc-debug")) {
        const w = window as unknown as { __lively?: LivelyEngine; __tip?: (tip: Tip) => void; __status?: typeof status };
        w.__lively = lively;
        w.__tip = (tip) => showTip("debug", tip);
        w.__status = status;
      }
    } catch {
      // No storage, no hook.
    }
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
      if (shownMode() === "lively") lively.react(state, kind === "stage" ? "stage" : "meet", kind === "stage" ? STAGE_HOLD_S : 1.2);
    });
    // The tour presses something: he reaches over and presses it.
    const offTap = onCompanionTap((sel) => {
      if (shownMode() === "lively") lively.tap(sel);
    });
    // His lines go in the bubble beside him (unless a tip is open there).
    const offSay = onCompanionSay((text, ms) => {
      if (shownMode() !== "lively" || lively.cx == null) return;
      if (lively.sayLine(ms)) setLine((was) => ({ text, key: (was?.key ?? 0) + 1 }));
    });
    // On a phone, touching the page puts a tip away; it waits on his badge.
    const onTouch = (event: TouchEvent) => {
      const b = lively.bub;
      if (!b || b.kind !== "tip" || !b.ready || innerWidth > 700 || performance.now() / 1000 - b.at < 0.8) return;
      if (event.target instanceof Element && event.target.closest(".cc-bubble, .cc-lively-hit")) return;
      if (openTip()?.tip.stay || openTip()?.tip.status) return;
      closeTips();
    };
    addEventListener("touchstart", onTouch, { passive: true });
    const offHold = onCompanionHold((_, state) => {
      if (shownMode() !== "lively") return;
      if (state === "listen") lively.react("listen", "meet", 0.6);
      if (state === "think") lively.go("ponder");
    });
    // The helper pet: shapes you ask for, things you mention, a heart on approve.
    const offPet = onCompanionPet((request) => {
      const here = shownMode() === "lively" && lively.cx != null;
      if (request.type === "shape" || request.type === "parade") {
        if (!here) return companionSay(request.type === "shape" ? "I can only change shape in Lively mode." : "Switch me to Lively and I'll show you.", 2400);
        if (request.type === "shape") void lively.pet.ask(request.noun);
        else void lively.pet.showShapes(request.all);
        return;
      }
      if (!here) return;
      if (request.type === "approved") return lively.pet.approved();
      // Something he loves in what you typed (only the core list, so everyday words don't set him off).
      void lively.pet.load().then((S) => {
        const k = S.likeOf(request.text, false);
        if (k) setTimeout(() => lively.pet.sees(k, "word"), 1500);
      });
    });
    return () => {
      offPet();
      offWelcome();
      offReact();
      offSay();
      offTap();
      removeEventListener("touchstart", onTouch);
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

  // A tip opens or closes: he flies beside its spot, and the bubble opens once he lands.
  const openKey = open?.key ?? null;
  // Before paint: a new tip replacing one that's showing in a plain bubble keeps the old words while it fades.
  useLayoutEffect(() => {
    const lively = engine.current;
    const prev = lastShown.current;
    if (!lively || openKey === null || !prev || prev.key === openKey || shown !== "lively") return;
    if (!document.querySelector(".cc-bubble[data-on]:not([data-box])")) return;
    fadingNow.current = true;
    setFading(prev);
    lively.hideBubble();
    const timer = setTimeout(() => {
      fadingNow.current = false;
      setFading(null);
    }, 240);
    return () => {
      clearTimeout(timer);
      fadingNow.current = false;
      setFading(null);
    };
  }, [openKey, shown]);
  useLayoutEffect(() => {
    lastShown.current = shownTip;
  });
  useEffect(() => {
    const lively = engine.current;
    if (!lively) return;
    if (openKey === null) {
      if (lively.bub?.kind === "tip") lively.hideBubble();
      return;
    }
    if (shown !== "lively") return;
    // A new tip starts with its clock running (the old buttons are gone).
    held.current = { hover: false, focus: false };
    const now = openTip(tipState());
    if (!now) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const aim = () => {
      if (lively.cx == null) {
        timer = setTimeout(aim, 400);
        return;
      }
      // The old words are still fading out of the bubble (above): wait for them.
      if (fadingNow.current) {
        timer = setTimeout(aim, 60);
        return;
      }
      // He's still saying a line: it fades out first, then the tip takes the bubble.
      if (lively.bub?.kind === "msg" && document.querySelector(".cc-bubble[data-on]")) {
        lively.hideBubble();
        timer = setTimeout(aim, 240);
        return;
      }
      setLine(null);
      // He hovers right beside the spot, wherever it is (the bottom bar too). A tour stop stays until it's answered.
      lively.point(now.tip.at, now.auto, now.tip.stay || now.tip.status ? STAY_MS : bubbleMs(10000), {
        part: now.tip.status ? "work" : "tip",
        small: !!now.tip.status?.small,
      });
    };
    const go = () => {
      // A fix just landed: the next one waits until its idea-born burst has
      // played, so the page doesn't scroll and the bubble doesn't move over it.
      const wait = bornLeft();
      if (wait > 0) {
        timer = setTimeout(go, wait);
        return;
      }
      // You asked to see it: the exact spot scrolls into view first.
      const spot = !now.auto && !now.tip.stay && now.tip.at ? document.querySelector(now.tip.at.split(" || ")[0]) : null;
      const r = spot?.getBoundingClientRect();
      if (spot && r && (r.top < 90 || r.bottom > innerHeight - 120)) {
        spot.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
        timer = setTimeout(aim, 450);
      } else aim();
    };
    go();
    return () => clearTimeout(timer);
  }, [openKey, shown]);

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
        aria-label={pendingCount() ? `${who} noticed ${pendingCount()} ${pendingCount() === 1 ? "thing" : "things"}` : who}
        className="cc-lively-hit"
        style={{ display: on ? "block" : "none" }}
      />
      <svg ref={tail} aria-hidden className="cc-bubble-tail" style={{ display: on ? "block" : "none" }} />
      <div
        ref={bubble}
        className="cc-bubble"
        data-big={shownTip ? "" : undefined}
        style={{ display: on ? "block" : "none" }}
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse") hold("hover", true);
        }}
        onPointerLeave={() => hold("hover", false)}
        onFocus={() => hold("focus", true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) hold("focus", false);
        }}
      >
        {shownTip ? (
          <div
            key={shownTip.key}
            className="cc-bubble-card"
            data-status={shownTip.tip.status ? (shownTip.tip.status.small ? "toast" : "work") : undefined}
            role={open ? (shownTip.tip.status ? "status" : "dialog") : undefined}
            aria-hidden={open ? undefined : true}
            aria-label={open ? (shownTip.tip.stay ? `${who}'s tour` : shownTip.tip.status ? who : `${who} noticed something`) : undefined}
          >
            <TipBody open={shownTip} />
            {!shownTip.tip.stay && !shownTip.tip.status && (
              <>
                <button type="button" className="cc-bubble-x" aria-label="Dismiss" onClick={() => closeTips()}>
                  ×
                </button>
                <i className="cc-bubble-time" aria-hidden>
                  <b data-bubble-time="" />
                </i>
              </>
            )}
          </div>
        ) : (
          <div key={line?.key ?? 0} className="cc-bubble-card" role="status" aria-live="polite">
            {line ? <Named text={line.text} youOnly /> : ""}
          </div>
        )}
        {/* His eyes, when he has stretched into the box (Tour look): it's him, not a box with him beside it. */}
        <i className="cc-box-face" aria-hidden>
          <b />
          <b />
        </i>
      </div>
    </>,
    document.body,
  );
}

