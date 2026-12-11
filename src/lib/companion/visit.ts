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
 * Only your square flies, in every mode: it's the microphone. It glows
 * softly and shows sound waves inside while it listens, the same as in the
 * bar. In Calm and Quiet he stays behind in the bar on his own (BarCompanion
 * draws him without your square while it's away); in Lively he keeps flying
 * about. While it's away (data-you-away on <html>) the bar has no square,
 * so there is only ever one microphone on screen.
 *
 * With Less motion, or with no voice bar on the page, nothing flies: the
 * spot itself becomes your square with the waves (see VoiceNote).
 */

import { markDefs, type CompanionState } from "./face";
import { glassChip, REST } from "./glass";
import { companionHold, prefersReducedMotion } from "./store";
import { wavesGlyph } from "@/lib/mark";

/** On <html> while your square is away from the bar. */
export const AWAY_ATTR = "data-you-away";

/** A "Say it" visit is out (your square flew to a spot): a text box letting go mustn't call it home. */
export function visitOut(): boolean {
  return current !== null && !current.stay;
}

/** Your square is out of the bar, listening somewhere else. */
export function youAway(): boolean {
  return typeof document !== "undefined" && document.documentElement.hasAttribute(AWAY_ATTR);
}

export interface Visit {
  /** Nothing flew (Less motion, no bar): the spot itself listens. */
  stay?: boolean;
  /** How loud you are right now, 0 to 1 (its edge swells with it). */
  setLevel(level: number): void;
  /** Listening (false) or thinking while the words are written down (true). */
  think(on: boolean): void;
  /**
   * For listening that stays put (a text box's ring, see components/FieldMic):
   * starts listening (true) or stops (false). A flight ignores it.
   */
  listen(on: boolean): void;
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
function stayVisit(): Visit {
  let done = false;
  companionHold(HOLD, "listen");
  return {
    stay: true,
    setLevel: () => undefined,
    think: (on) => !done && companionHold(HOLD, on ? "think" : "listen"),
    listen: () => undefined,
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
export function visitSpot(spot: HTMLElement): Visit {
  current?.home();
  const mic = document.querySelector<HTMLElement>(".cc-voice-mark");
  const homeBox = mic?.querySelector<HTMLElement | SVGElement>(".cc-voice-mark-size");
  if (!mic || !homeBox || prefersReducedMotion() || typeof requestAnimationFrame !== "function") {
    const visit = stayVisit();
    current = visit;
    return visit;
  }

  const id = `ccv${Math.random().toString(36).slice(2, 8)}`;

  // The flyer: a fixed layer above everything (dialogs included), never in the way of a tap.
  const flyer = document.createElement("div");
  flyer.className = "cc-you-visit";
  flyer.setAttribute("aria-hidden", "true");
  flyer.innerHTML = `<svg viewBox="0 0 100 100" class="cc-you-visit-mark"></svg>`;
  const art = flyer.querySelector("svg") as SVGSVGElement;
  const square = `<defs>${markDefs(id)}</defs>${glassChip(id, "Y", (fill, extra = "") => `<rect x="10" y="10" width="80" height="80" rx="22" fill="${fill}"${extra}/>`, { x: 10, y: 10, w: 80, h: 80 }, REST, 0)}`;

  const homeSize = () => {
    const r = homeBox.getBoundingClientRect();
    return Math.max(24, Math.min(r.width, r.height));
  };
  const size = homeSize();
  flyer.style.width = flyer.style.height = `${size}px`;
  document.body.appendChild(flyer);
  document.documentElement.setAttribute(AWAY_ATTR, "");

  let state: CompanionState = "listen";
  /** Eases from 0 to 1 when the words are being written down: the waves lie down. */
  let settle = 0;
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
  const goBack = (now: number) => {
    phase = "back";
    phaseAt = now;
    backFrom = last;
  };
  companionHold(HOLD, "listen");

  const draw = (t: number) => {
    // Your square alone, with the waves inside once it has landed (flat while the words are written down).
    settle += ((state === "think" ? 1 : 0) - settle) * 0.15;
    const svg = phase === "there" ? square + wavesGlyph(50, 50, 44, t, shown, settle) : square;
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
    // A newer visit may already be out (it replaced this one mid-flight): leave its marks alone.
    if (current === visit || current === null) {
      current = null;
      // A text box you're typing in still holds your square (FieldMic): it stays away from the bar.
      if (!document.querySelector('[data-cc-box]:not([data-cc-box="leaving"])')) document.documentElement.removeAttribute(AWAY_ATTR);
      companionHold(HOLD, null);
    }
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
      // A landing squash, then it holds still: the waves inside show it's listening.
      if (since < LAND_MS) squash = Math.sin((since / LAND_MS) * Math.PI) * 0.14;
      scale = big;
    } else {
      const out = phase === "out";
      const p = Math.min(1, (now - phaseAt) / (out ? OUT_MS : BACK_MS));
      const k = ease(p);
      const a = out ? from : (backFrom ?? to);
      const b = out ? to : from;
      // A curve: up and out to one side, like a jump, never a straight slide.
      const side = b.x >= a.x ? -1 : 1;
      const lift = Math.min(160, Math.hypot(b.x - a.x, b.y - a.y) * 0.35);
      const cx = (a.x + b.x) / 2 + side * lift * 0.6;
      const cy = Math.min(a.y, b.y) - lift;
      x = (1 - k) * (1 - k) * a.x + 2 * (1 - k) * k * cx + k * k * b.x;
      y = (1 - k) * (1 - k) * a.y + 2 * (1 - k) * k * cy + k * k * b.y;
      const s0 = out ? 1 : (backFrom?.scale ?? big);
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
      if (finished) return;
      state = on ? "think" : "listen";
      if (on) level = 0;
      companionHold(HOLD, state === "think" ? "think" : "listen");
    },
    listen: () => undefined,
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
