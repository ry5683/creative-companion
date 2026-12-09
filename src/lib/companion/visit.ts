/**
 * Your square leaves the voice bar to listen somewhere else.
 *
 * Wherever you can speak instead of type (Teach me, a shoot's note, an
 * answer, feedback, setup), the microphone is your square in the bar. When
 * you tap "Say it" there, your square jumps up out of the bar on a curve,
 * lands on that spot with a little squash, listens there (breathing, its
 * edge swelling with your voice), thinks while the words are written down,
 * then flies back home into the bar.
 *
 * What flies is what sits in the bar: your square alone in Lively (he keeps
 * flying about on his own and perks up to listen), the whole mark in Calm
 * and Quiet. The bar's own copy is hidden while it's away (data-you-away on
 * <html>), so there is only ever one of it on screen.
 *
 * With Less motion, or with no voice bar on the page, nothing flies: the
 * spot shows its own still mic (see VoiceNote).
 *
 * A perch (visitSpot with { perch: true }) is the same flight for a text
 * box you're typing in (see components/FieldMic): your square sits on the
 * box's corner, quiet, until you tap it to talk, then listens right there.
 */

import { faceFrame, eyeColorFor, type CompanionState } from "./face";
import { companionHold, prefersReducedMotion, shownMode } from "./store";
import { markDefs } from "./face";
import { micGlyph } from "@/lib/mark";

/** On <html> while your square is away from the bar. */
export const AWAY_ATTR = "data-you-away";

/** Your square is out of the bar, listening somewhere else. */
export function youAway(): boolean {
  return typeof document !== "undefined" && document.documentElement.hasAttribute(AWAY_ATTR);
}

export interface Visit {
  /** How loud you are right now, 0 to 1 (its edge swells with it). */
  setLevel(level: number): void;
  /** Listening (false) or thinking while the words are written down (true). */
  think(on: boolean): void;
  /**
   * For a perch (see perchOn): starts listening there (true), or goes back
   * to sitting quietly on the box (false). A listening visit ignores it.
   */
  listen(on: boolean): void;
  /** The spot moved to another place (a perch's next box): it flies there from where it is. */
  hop(): void;
  /** Flies back into the bar. Safe to call more than once. */
  home(): void;
}

/** The hold name used for his listening and thinking while your square is away. */
const HOLD = "speak-into";
/** Up out of the bar, and back down, in ms. */
const OUT_MS = 720;
const BACK_MS = 620;
/** The landing squash, in ms. */
const LAND_MS = 260;

let current: Visit | null = null;

/** A visit that flies nothing: he still listens and thinks wherever he is. */
function stayVisit(perched = false): Visit {
  let done = false;
  let listening = !perched;
  if (listening) companionHold(HOLD, "listen");
  return {
    setLevel: () => undefined,
    hop: () => undefined,
    think: (on) => !done && listening && companionHold(HOLD, on ? "think" : "listen"),
    listen: (on) => {
      if (done || !perched) return;
      listening = on;
      companionHold(HOLD, on ? "listen" : null);
    },
    home: () => {
      if (done) return;
      done = true;
      companionHold(HOLD, null);
    },
  };
}

const ease = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const center = (r: DOMRect) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

/**
 * Sends your square from the voice bar to `spot` (an element about the size
 * of a big button) and keeps it there, following the spot as the page
 * scrolls, until home() is called. Only one visit at a time: a new one sends
 * the last one home first.
 */
export function visitSpot(spot: HTMLElement, options: { perch?: boolean } = {}): Visit {
  const perched = options.perch === true;
  current?.home();
  const mic = document.querySelector<HTMLElement>(".cc-voice-mark");
  const homeBox = mic?.querySelector<HTMLElement | SVGElement>(".cc-voice-mark-size");
  if (!mic || !homeBox || prefersReducedMotion() || typeof requestAnimationFrame !== "function") {
    const visit = stayVisit(perched);
    current = visit;
    return visit;
  }

  const mode = shownMode();
  const lively = mode === "lively";
  const id = `ccv${Math.random().toString(36).slice(2, 8)}`;

  // The flyer: a fixed layer above everything (dialogs included), never in the way of a tap.
  const flyer = document.createElement("div");
  flyer.className = "cc-you-visit";
  flyer.setAttribute("aria-hidden", "true");
  flyer.innerHTML =
    `<span class="cc-you-visit-ring"></span><span class="cc-you-visit-ring cc-you-visit-ring-comp"></span>` +
    `<svg viewBox="0 0 100 100" class="cc-you-visit-mark"></svg>`;
  const art = flyer.querySelector("svg") as SVGSVGElement;
  // His eyes switch to whichever color reads on his square (as in the bar).
  const eyeColor = eyeColorFor(getComputedStyle(document.documentElement).getPropertyValue("--comp"));
  const square = `<defs>${markDefs(id)}</defs><rect x="10" y="10" width="80" height="80" rx="22" fill="url(#${id}Y)"/><rect x="10" y="10" width="80" height="80" rx="22" fill="url(#${id}H)"/>`;

  const homeSize = () => {
    const r = homeBox.getBoundingClientRect();
    return Math.max(24, Math.min(r.width, r.height));
  };
  const size = homeSize();
  flyer.style.width = flyer.style.height = `${size}px`;
  document.body.appendChild(flyer);
  document.documentElement.setAttribute(AWAY_ATTR, "");

  // A perch sits quietly on its box until you start talking there.
  let state: CompanionState = perched ? "rest" : "listen";
  let stateAt = performance.now() / 1000;
  let level = 0;
  let shown = 0;
  let phase: "out" | "there" | "back" = "out";
  let phaseAt = performance.now();
  let frame = 0;
  let finished = false;
  let drawn = "";
  /** Where it was last drawn, so a flight home can start from mid-air. */
  let last: { x: number; y: number; scale: number } | null = null;
  let backFrom: { x: number; y: number; scale: number } | null = null;
  /** Where a hop starts (null: from the bar). */
  let outFrom: { x: number; y: number; scale: number } | null = null;
  const goBack = (now: number) => {
    phase = "back";
    phaseAt = now;
    backFrom = last;
  };
  if (!perched) companionHold(HOLD, "listen");
  flyer.toggleAttribute("data-perch", perched);

  const draw = (t: number) => {
    let svg: string;
    if (lively) {
      // Your square alone; the mic on it says what it's doing here.
      svg = square + micGlyph(50, 50, 40);
    } else {
      svg = faceFrame({ t, state, e: t - stateAt, alive: mode !== "quiet", gaze: { x: -0.5, y: -0.6 }, eyeColor, id }).svg;
    }
    if (svg !== drawn) {
      drawn = svg;
      art.innerHTML = svg;
    }
  };

  const finish = () => {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(frame);
    flyer.remove();
    document.documentElement.removeAttribute(AWAY_ATTR);
    companionHold(HOLD, null);
    if (current === visit) current = null;
  };

  const tick = () => {
    frame = 0;
    if (finished) return;
    const now = performance.now();
    const t = now / 1000;
    const from = center(mic.getBoundingClientRect());
    const spotBox = spot.getBoundingClientRect();
    // The spot went away (its dialog closed, the page changed): come home.
    if (phase !== "back" && (!spot.isConnected || spotBox.width < 1)) goBack(now);
    const to = spot.isConnected && spotBox.width >= 1 ? center(spotBox) : from;
    const big = spot.isConnected && spotBox.width >= 1 ? Math.min(spotBox.width, spotBox.height) / size : 1;
    // The voice swells it a little; the shown level eases so it never jitters.
    shown += (level - shown) * 0.25;
    flyer.style.setProperty("--cc-level", shown.toFixed(2));

    let x: number;
    let y: number;
    let scale: number;
    let rot = 0;
    let squash = 0;
    if (phase === "there") {
      x = to.x;
      y = to.y;
      const since = now - phaseAt;
      // Landing squash, then a slow breath while it listens.
      if (since < LAND_MS) squash = Math.sin((since / LAND_MS) * Math.PI) * 0.14;
      scale = big * (1 + (state === "listen" ? 0.04 * Math.sin(t * 2.6) : state === "rest" ? 0.02 * Math.sin(t * 1.6) : 0));
    } else {
      const out = phase === "out";
      const p = Math.min(1, (now - phaseAt) / (out ? OUT_MS : BACK_MS));
      const k = ease(p);
      const a = out ? (outFrom ?? from) : (backFrom ?? to);
      const b = out ? to : from;
      // A curve: up and out to one side, like a jump, never a straight slide.
      const side = b.x >= a.x ? -1 : 1;
      const lift = Math.min(160, Math.hypot(b.x - a.x, b.y - a.y) * 0.35);
      const cx = (a.x + b.x) / 2 + side * lift * 0.6;
      const cy = Math.min(a.y, b.y) - lift;
      x = (1 - k) * (1 - k) * a.x + 2 * (1 - k) * k * cx + k * k * b.x;
      y = (1 - k) * (1 - k) * a.y + 2 * (1 - k) * k * cy + k * k * b.y;
      const s0 = out ? (outFrom?.scale ?? 1) : (backFrom?.scale ?? big);
      const s1 = out ? big : 1;
      // A little bigger mid-air, as if it's closer to you.
      scale = s0 + (s1 - s0) * k + Math.sin(p * Math.PI) * 0.18;
      rot = Math.sin(p * Math.PI) * 12 * -side;
      squash = -Math.sin(p * Math.PI) * 0.08;
      if (p >= 1) {
        if (out) {
          phase = "there";
          phaseAt = now;
        } else {
          finish();
          return;
        }
      }
    }
    last = { x, y, scale };
    flyer.style.transform =
      `translate(${(x - size / 2).toFixed(1)}px, ${(y - size / 2).toFixed(1)}px) rotate(${rot.toFixed(1)}deg) ` +
      `scale(${(scale * (1 + squash)).toFixed(3)}, ${(scale * (1 - squash)).toFixed(3)})`;
    flyer.toggleAttribute("data-there", phase === "there" && state === "listen");
    draw(t);
    frame = requestAnimationFrame(tick);
  };

  const visit: Visit = {
    setLevel: (n) => {
      level = Math.max(0, Math.min(1, n));
    },
    think: (on) => {
      if (finished || state === "rest") return;
      state = on ? "think" : "listen";
      stateAt = performance.now() / 1000;
      if (on) level = 0;
      companionHold(HOLD, state === "think" ? "think" : "listen");
    },
    hop: () => {
      if (finished || phase === "back" || !last) return;
      outFrom = last;
      phase = "out";
      phaseAt = performance.now();
    },
    listen: (on) => {
      if (finished || !perched || phase === "back") return;
      state = on ? "listen" : "rest";
      stateAt = performance.now() / 1000;
      if (!on) level = 0;
      companionHold(HOLD, on ? "listen" : null);
    },
    home: () => {
      if (finished || phase === "back") return;
      level = 0;
      goBack(performance.now());
      companionHold(HOLD, null);
    },
  };
  current = visit;
  draw(performance.now() / 1000);
  frame = requestAnimationFrame(tick);
  return visit;
}
