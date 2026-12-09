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
  STAGE_HOLD_S,
  useCompanionMode,
  useShownMode,
  type CompanionMode,
} from "@/lib/companion/store";
import { feelFor, moodNow, expressionNow, EXPR_EVENT } from "@/lib/companion/mood";
import { FEELINGS_EVENT, feelingsNow } from "@/lib/companion/feelings";
import { SPIRIT_EVENT } from "@/lib/companion/spirit";
import { pendingCount, subscribeTips } from "@/lib/companion/tips";
import { youAway } from "@/lib/companion/visit";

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
 * When everything on a shoot is approved, the mark flies up out of the bar
 * to the All done stage, grows big and plays the finale there, then flies
 * back down into the bar (flyToStage).
 *
 * With reduced motion he is drawn once per change, still.
 */
export function BarCompanion({
  className = "h-9 w-9",
  hold = null,
  talking = false,
}: {
  className?: string;
  hold?: "listen" | "think" | null;
  /** He's reading a line out loud: he bobs, your square stays still. */
  talking?: boolean;
}) {
  const shown = useShownMode();
  const chosen = useCompanionMode();
  // Lively: your square waits in the nest while he flies (drawn by LivelyCompanion).
  if (shown === null || shown === "lively") {
    return (
      <span
        aria-hidden
        data-companion-nest={shown === "lively" ? "" : undefined}
        // The box is still there (it's the microphone, and where he docks), but with no outline: Ryan wants it invisible.
        className={`block rounded-[11px] ${className}`}
      />
    );
  }
  return <BarFace className={className} hold={hold} mode={shown} chosen={chosen} talking={talking} />;
}

function BarFace({
  className,
  hold,
  mode,
  chosen,
  talking,
}: {
  className: string;
  hold: "listen" | "think" | null;
  mode: CompanionMode;
  chosen: CompanionMode;
  talking: boolean;
}) {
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
    talking: false,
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
      const g = moodNow();
      const fe = feelingsNow();
      const expr = expressionNow();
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
        feelings: fe,
        expression: expr,
        mood: g,
        talk: L.talking && !still,
        // Your square is off listening somewhere else (a "Say it" spot): he waits here alone.
        youAway: youAway(),
      });
      if (frame.ended) {
        L.state = held();
        L.t0 = t;
      }
      // Your square is the microphone: nothing is drawn on it (the bar adds the waves while it listens).
      const svg = frame.svg;
      if (svg !== drawn) {
        drawn = svg;
        el.innerHTML = svg;
      }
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
      const moving =
        !still &&
        (L.alive ||
          L.state !== "rest" ||
          L.talking ||
          L.closing != null ||
          L.opening != null ||
          Math.abs(moodNow()) > 0.02 ||
          expressionNow() !== "neutral" ||
          filter !== "");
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

    const flight = { stop: () => {} };
    const offReact = onCompanionReact((state, kind) => {
      // In Lively the flying one feels it; here, the bar mark does.
      if (el.dataset.mode !== "lively") feelFor(state);
      if (kind === "stage" && !still) {
        flight.stop();
        flight.stop = flyToStage(el, () => go(state), () => go("bounce"));
      } else go(state);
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
    const onWake = () => L.wake();
    // Your square leaving for a text box or a "Say it" spot (data-you-away): redraw him alone, even at rest in Quiet.
    const away = new MutationObserver(() => {
      drawn = "";
      L.wake();
    });
    away.observe(document.documentElement, { attributes: true, attributeFilter: ["data-you-away"] });
    window.addEventListener("pointermove", onPointer, { passive: true });
    document.addEventListener("focusin", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(SPIRIT_EVENT, onSpirit);
    window.addEventListener(FEELINGS_EVENT, onWake);
    window.addEventListener(EXPR_EVENT, onWake);
    return () => {
      flight.stop();
      away.disconnect();
      window.removeEventListener(SPIRIT_EVENT, onSpirit);
      window.removeEventListener(FEELINGS_EVENT, onWake);
      window.removeEventListener(EXPR_EVENT, onWake);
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

  // Reading a line out loud: he bobs while it plays.
  useEffect(() => {
    const L = life.current;
    L.talking = talking;
    L.wake();
  }, [talking]);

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

/**
 * The All done finale in Calm and Quiet: the mark flies up out of the bar on
 * a curve to the stage above the title (data-companion-stage), growing as it
 * goes, plays `arrive` there (joy: the idea pops) for STAGE_HOLD_S, then
 * flies back down into the bar and lands with `land`. While it's away the
 * bar's slot is empty; tapping the mark still talks, wherever it is.
 *
 * With no stage on the page (or nowhere to measure), it celebrates in place.
 * Returns a function that stops it and puts the mark back at once.
 */
function flyToStage(el: SVGSVGElement, arrive: () => void, land: () => void): () => void {
  let stopped = false;
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let tries = 0;
  const flights: Animation[] = [];
  const stop = () => {
    stopped = true;
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    flights.forEach((a) => a.cancel());
  };
  // All done appears a moment after the last approve: wait for its stage (up to a second).
  const start = () => {
    if (stopped) return;
    const stage = document.querySelector("[data-companion-stage]");
    if (!stage) {
      if (++tries < 60) frame = requestAnimationFrame(start);
      else arrive();
      return;
    }
    const from = el.getBoundingClientRect();
    const to = stage.getBoundingClientRect();
    if (from.height < 1 || to.height < 1 || typeof el.animate !== "function") return arrive();
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    const big = Math.min(3.4, (to.height * 0.9) / from.height);
    const at = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${big.toFixed(2)})`;
    // Up: a curve out to the left, banking, growing on the way.
    const up = el.animate(
      [
        { transform: "none" },
        { transform: `translate(${(dx * 0.2 - 36).toFixed(1)}px, ${(dy * 0.55).toFixed(1)}px) scale(${(1 + (big - 1) * 0.4).toFixed(2)}) rotate(-10deg)`, offset: 0.45 },
        { transform: at },
      ],
      { duration: 1000, easing: "cubic-bezier(0.45, 0.05, 0.3, 1)", fill: "forwards" },
    );
    flights.push(up);
    up.finished
      .then(() => {
        if (stopped) return;
        arrive();
        timer = setTimeout(() => {
          if (stopped) return;
          // Home: a curve out to the right, shrinking back into the slot.
          const down = el.animate(
            [
              { transform: at },
              { transform: `translate(${(dx * 0.55 + 30).toFixed(1)}px, ${(dy * 0.4).toFixed(1)}px) scale(${(1 + (big - 1) * 0.35).toFixed(2)}) rotate(8deg)`, offset: 0.5 },
              { transform: "none" },
            ],
            { duration: 700, easing: "cubic-bezier(0.5, 0, 0.35, 1)" },
          );
          flights.push(down);
          up.cancel();
          down.finished.then(() => !stopped && land()).catch(() => undefined);
        }, STAGE_HOLD_S * 1000);
      })
      .catch(() => undefined);
  };
  el.style.transformOrigin = "50% 50%";
  frame = requestAnimationFrame(start);
  return stop;
}
