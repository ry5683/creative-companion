"use client";

import { useEffect, useId, useRef } from "react";
import { HELD_STATES, eyeColorFor, faceFrame, type CompanionState } from "@/lib/companion/face";
import {
  companionSay,
  effectiveMode,
  heldState,
  onCompanionHold,
  onCompanionReact,
  prefersReducedMotion,
  useCompanionMode,
  useShownMode,
  type CompanionMode,
} from "@/lib/companion/store";
import { feelFor, moodNow } from "@/lib/companion/mood";
import { SPIRIT_EVENT } from "@/lib/companion/spirit";
import { pendingCount, subscribeTips } from "@/lib/companion/tips";

/**
 * The companion in the voice bar (Calm and Quiet). In Calm he looks around,
 * blinks, follows your pointer and what you focus, and reacts in place:
 * listening, thinking, a nod, a droop, joy, a flag. In Quiet his eyes are
 * closed and only the idea moves. Going Quiet, his eyes close and the idea
 * pops; waking, they open and he hops. In Quiet a red dot on the mark says
 * he noticed something (the in-page card has it).
 *
 * His mood shows here too: a soft glow in his color when he's happy, a
 * dimmer, grayer mark when he's sad.
 *
 * With reduced motion he is drawn once per change, still.
 */
export function BarCompanion({ className = "h-9 w-9", hold = null }: { className?: string; hold?: "listen" | "think" | null }) {
  const shown = useShownMode();
  const chosen = useCompanionMode();
  // Lively: your square waits in the nest while he flies (drawn by LivelyCompanion).
  if (shown === null || shown === "lively") {
    return (
      <span
        aria-hidden
        data-companion-nest={shown === "lively" ? "" : undefined}
        className={`block rounded-[11px] border-[1.5px] border-dashed transition-colors duration-500 ${shown === "lively" && chosen === "lively" ? "border-stone-300" : "border-transparent"} ${className}`}
      />
    );
  }
  return <BarFace className={className} hold={hold} mode={shown} chosen={chosen} />;
}

function BarFace({ className, hold, mode, chosen }: { className: string; hold: "listen" | "think" | null; mode: CompanionMode; chosen: CompanionMode }) {
  const svg = useRef<SVGSVGElement>(null);
  const id = `cc${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const life = useRef({
    state: "rest" as CompanionState,
    t0: 0,
    alive: true,
    gaze: { x: -0.3, y: 0.2 },
    target: { x: -0.3, y: 0.2 },
    glance: 6,
    blinkLeft: 0,
    nextBlink: 2,
    closing: null as number | null,
    opening: null as number | null,
    pointer: null as { x: number; y: number; at: number } | null,
    holds: new Map<string, "listen" | "think">(),
    eyeColor: "#191816",
    wake: () => {},
  });
  const firstMode = useRef<string | null>(null);

  // The loop. It runs while something moves, and sleeps when Quiet is at rest.
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const L = life.current;
    const still = prefersReducedMotion();
    const now = () => performance.now() / 1000;
    let raf = 0;
    let last = now();
    let drawn = "";
    let filter = "";

    const held = (): CompanionState => heldState(L.holds) ?? "rest";
    const go = (state: CompanionState) => {
      L.state = state;
      L.t0 = now();
      L.wake();
    };

    const draw = (t: number) => {
      const e = t - L.t0;
      const frame = faceFrame({
        t,
        state: L.state,
        e: still && !HELD_STATES.includes(L.state) ? 99 : e,
        alive: L.alive,
        gaze: L.gaze,
        blinking: L.blinkLeft > 0,
        closing: L.closing == null ? null : t - L.closing,
        opening: L.opening == null ? null : t - L.opening,
        eyeColor: L.eyeColor,
        id,
        badge: !L.alive && L.closing == null && pendingCount() > 0,
      });
      if (frame.ended) {
        L.state = held();
        L.t0 = t;
      }
      if (frame.svg !== drawn) {
        drawn = frame.svg;
        el.innerHTML = frame.svg;
      }
      const g = moodNow();
      const fx = g > 0.05 ? `drop-shadow(0 0 ${(10 * g).toFixed(1)}px var(--comp))` : g < -0.05 ? `saturate(${(1 + 0.6 * g).toFixed(2)}) brightness(${(1 + 0.18 * g).toFixed(2)})` : "";
      if (fx !== filter) {
        filter = fx;
        el.style.filter = fx;
      }
    };

    const tick = () => {
      raf = 0;
      const t = now();
      const dt = Math.min(0.05, t - last);
      last = t;
      if (L.alive && !still) {
        L.nextBlink -= dt;
        if (L.nextBlink <= 0) {
          L.blinkLeft = 0.11;
          L.nextBlink = 2.5 + Math.random() * 4.5;
        }
        L.blinkLeft -= dt;
        // He looks toward your pointer or what you focus for a moment, else glances around.
        const r = el.getBoundingClientRect();
        if (L.pointer && t - L.pointer.at < 2.5) {
          const dx = L.pointer.x - (r.left + r.width * 0.7);
          const dy = L.pointer.y - (r.top + r.height * 0.4);
          const d = Math.hypot(dx, dy) || 1;
          L.target = { x: (dx / d) * Math.min(1, d / 90), y: (dy / d) * Math.min(1, d / 90) };
        } else {
          L.glance -= dt;
          if (L.glance <= 0) {
            L.glance = 2 + Math.random() * 4;
            const a = Math.random() * Math.PI * 2;
            L.target = { x: Math.cos(a), y: Math.sin(a) };
          }
        }
        if (L.state === "listen") L.target = { x: -0.5, y: -0.6 };
        const k = Math.min(1, dt * 8);
        L.gaze = { x: L.gaze.x + (L.target.x - L.gaze.x) * k, y: L.gaze.y + (L.target.y - L.gaze.y) * k };
      }
      draw(t);
      const moving = !still && (L.alive || L.state !== "rest" || L.closing != null || L.opening != null || Math.abs(moodNow()) > 0.02 || filter !== "");
      if (moving && !document.hidden) raf = requestAnimationFrame(tick);
    };
    L.wake = () => {
      if (still) return draw(now());
      if (!raf) {
        last = now();
        raf = requestAnimationFrame(tick);
      }
    };

    L.eyeColor = eyeColorFor(getComputedStyle(el).getPropertyValue("--comp"));
    L.wake();
    draw(now());

    const offReact = onCompanionReact((state) => {
      // In Lively the flying one feels it; here, the bar mark does.
      if (el.dataset.mode !== "lively") feelFor(state);
      go(state);
    });
    const offTips = subscribeTips(() => L.wake());
    const offHold = onCompanionHold((source, state) => {
      if (state) L.holds.set(source, state);
      else L.holds.delete(source);
      if (HELD_STATES.includes(L.state)) go(held());
    });
    const onPointer = (event: PointerEvent) => {
      L.pointer = { x: event.clientX, y: event.clientY, at: now() };
      if (L.alive) L.wake();
    };
    const onFocus = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const r = target.getBoundingClientRect();
      L.pointer = { x: r.left + r.width / 2, y: r.top + r.height / 2, at: now() };
      if (L.alive) L.wake();
    };
    const onVisible = () => {
      if (!document.hidden) L.wake();
    };
    // Free spirit picked a new color: his eyes switch to whichever reads on it.
    const onSpirit = () => {
      L.eyeColor = eyeColorFor(getComputedStyle(el).getPropertyValue("--comp"));
      drawn = "";
      L.wake();
    };
    window.addEventListener("pointermove", onPointer, { passive: true });
    document.addEventListener("focusin", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(SPIRIT_EVENT, onSpirit);
    return () => {
      window.removeEventListener(SPIRIT_EVENT, onSpirit);
      cancelAnimationFrame(raf);
      offReact();
      offTips();
      offHold();
      window.removeEventListener("pointermove", onPointer);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
      L.wake = () => {};
    };
  }, [id]);

  // The voice bar's own listening and thinking.
  useEffect(() => {
    const L = life.current;
    if (hold) L.holds.set("voice-bar", hold);
    else L.holds.delete("voice-bar");
    if (HELD_STATES.includes(L.state)) {
      L.state = heldState(L.holds) ?? "rest";
      L.t0 = performance.now() / 1000;
    }
    L.wake();
  }, [hold]);

  // Switching between Calm and Quiet: eyes close (and the idea pops), or open (and he hops).
  useEffect(() => {
    const L = life.current;
    const now = performance.now() / 1000;
    const first = firstMode.current === null;
    const from = firstMode.current;
    firstMode.current = mode;
    if (first || from === mode) {
      L.alive = mode !== "quiet";
      L.wake();
      return;
    }
    if (mode === "quiet" && L.alive) {
      L.closing = now;
      L.wake();
      companionSay("Going quiet.", 1400);
      const timer = setTimeout(() => {
        L.alive = false;
        L.closing = null;
        L.state = "joy";
        L.t0 = performance.now() / 1000;
        L.wake();
      }, 380);
      return () => clearTimeout(timer);
    }
    if (mode !== "quiet" && !L.alive) {
      L.alive = true;
      L.opening = now;
      L.state = "wake";
      L.t0 = now;
      L.wake();
      companionSay("Mm… I'm up!", 1500);
      const timer = setTimeout(() => {
        L.opening = null;
      }, 1100);
      return () => clearTimeout(timer);
    }
  }, [mode]);

  // Chosen Lively: he wakes up here first (eyes open from Quiet), then flies out.
  useEffect(() => {
    if (chosen !== "lively" || effectiveMode(chosen) !== "lively") return;
    const L = life.current;
    const now = performance.now() / 1000;
    const fromQuiet = !L.alive;
    if (fromQuiet) {
      L.alive = true;
      L.opening = now;
    }
    L.state = "wake";
    L.t0 = fromQuiet ? now : now - 0.5;
    L.wake();
    const timer = setTimeout(() => companionSay(fromQuiet ? "Mm… I'm up!" : "Okay, let's go!", 1500), fromQuiet ? 1100 : 300);
    return () => clearTimeout(timer);
  }, [chosen]);

  return (
    <svg
      ref={svg}
      viewBox="0 0 100 100"
      aria-hidden
      data-companion-home=""
      data-mode={mode}
      className={`overflow-visible ${className}`}
    />
  );
}
