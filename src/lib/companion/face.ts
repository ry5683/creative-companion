/**
 * The companion's living mark: the two squares with his eyes on the
 * companion square, drawn frame by frame. Ported from the redesign prototype
 * (v40, `mark()` and `eyesSVG()`), minus the Lively-only extras that arrive
 * with the Lively engine (quirks, shapes, mood color).
 *
 * Pure: give it the time, the state and where he's looking, get SVG back.
 * The squares, idea and badge read the theme's CSS variables, so personal
 * colors and dark mode apply without redrawing.
 */

import { IDEA_K, PAIR_D, SQUARE, SQUARE_R, MOAT } from "../mark";
import type { Feelings } from "./feelings";
import type { ExpressionMood } from "./mood";
import { companionHasLashes } from "../look";
import { browsSvg, eyesSvg, lookFor } from "./eyes";

/** What he's doing. Every state but rest, listen and think ends by itself. */
export type CompanionState =
  | "rest"
  | "listen"
  | "think"
  | "flag"
  | "wake"
  | "nod"
  | "bounce"
  | "sad"
  | "joy"
  | "happy"
  | "confused"
  | "curious"
  | "angry"
  | "barrelroll";

/** States that last until something else replaces them. */
export const HELD_STATES: readonly CompanionState[] = ["rest", "listen", "think"];

export type { EyeKind } from "./eyes";
export { eyesSvg } from "./eyes";

export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const f = (n: number) => n.toFixed(1);

/** Resolves the visual mood expression from active state, persisted expression, long feelings, and short mood. */
export function resolveExpression(
  state: string,
  expression: ExpressionMood = "neutral",
  feelings?: Feelings,
  mood = 0,
): ExpressionMood {
  if (state === "confused") return "confused";
  if (state === "curious" || state === "perk") return "curious";
  if (state === "sad") return "sad";
  if (state === "angry") return "angry";
  if (state === "joy" || state === "happy" || state === "barrelroll") return "happy";
  if (expression !== "neutral") return expression;
  if (feelings) {
    if (feelings.grumpy >= 0.35 && feelings.grumpy >= feelings.hurt) return "angry";
    if (feelings.hurt >= 0.35) return "sad";
    if (feelings.fond >= 0.55 || feelings.proud >= 0.55) return "happy";
  }
  if (mood > 0.45) return "happy";
  if (mood < -0.35) return "sad";
  return "neutral";
}

/** How open the eyes are while they open after Quiet: a sleepy flutter, then awake. */
export function openingEyes(since: number): number {
  if (since < 0.15) return 0.04;
  if (since < 0.7) return Math.max(0.04, ((since - 0.15) / 0.55) ** 2);
  if (since > 0.86 && since < 0.97) return 0.1;
  return 1;
}

/** The lit-square gradients, reading the personal colors from CSS. */
export function markDefs(id: string): string {
  const lit = (key: string, v: string) =>
    `<linearGradient id="${id}${key}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:color-mix(in srgb, var(${v}), #fff 16%)"/><stop offset="1" style="stop-color:color-mix(in srgb, var(${v}), #000 12%)"/></linearGradient>`;
  return (
    lit("Y", "--you") +
    lit("C", "--comp") +
    `<linearGradient id="${id}H" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".36"/><stop offset=".08" stop-color="#fff" stop-opacity=".2"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>`
  );
}

export interface FaceInput {
  /** The clock, in seconds. */
  t: number;
  state: CompanionState;
  /** Seconds since the state began. */
  e: number;
  /** Calm: eyes and body language. Quiet: just the mark (the idea still listens and thinks). */
  alive: boolean;
  /** Where he looks, -1 to 1 on each axis. */
  gaze: { x: number; y: number };
  blinking?: boolean;
  /** Seconds since his eyes began to close (going Quiet). */
  closing?: number | null;
  /** Seconds since his eyes began to open (leaving Quiet). */
  opening?: number | null;
  /** The color of his eyes (dark on light squares). */
  eyeColor: string;
  /** A unique id for the gradients and mask. */
  id: string;
  /** A red dot: something is waiting for you (Quiet). */
  badge?: boolean;
  /** Persistent longer feelings (grumpy, hurt, fond, proud, playful). */
  feelings?: Feelings;
  /** Persistent mood expression carried across docking. */
  expression?: ExpressionMood;
  /** Short mood value (-1 to 1) for half-closed sad eyes / glow. */
  mood?: number;
  /** He's reading a line out loud: only he bobs, your square stays still. */
  talk?: boolean;
  /** Your square is away listening somewhere else (visit.ts): he's drawn alone. */
  youAway?: boolean;
}

export interface FaceFrame {
  svg: string;
  /** The state has played out; go back to rest. */
  ended: boolean;
}

/** One frame of the mark in the 100 x 100 box. */
export function faceFrame(input: FaceInput): FaceFrame {
  const { t, state: st, e, alive } = input;
  const S = SQUARE;
  const R = SQUARE_R;
  const G = MOAT;
  const id = input.id;
  const yx = 50 - PAIR_D - S / 2;
  const yy = 50 + PAIR_D - S / 2;
  let cx = 50 + PAIR_D - S / 2;
  let cy = 50 - PAIR_D - S / 2;
  let sy = 1;
  // At rest the overlap is empty: the idea appears while he listens, thinks or celebrates.
  let idea = 0;
  let happy = false;
  let wide = false;
  let tiltDeg = 0;
  let rollScaleX = 1;
  let barrelArc = 0;
  let ring = 0;
  let flag = 0;
  let ended = false;

  if (st === "listen") {
    if (alive) {
      cx -= 2;
      cy += 2;
    }
    // Steady: the waves in your square show the listening, so nothing else pulses.
    idea = 0.6;
  } else if (st === "think") {
    idea = 0.42;
  } else if (st === "flag") {
    const q = clamp(e / 0.55);
    if (alive) {
      cy -= 9 * Math.sin(Math.PI * q);
      cx += (1 - q) * 3 * Math.sin(e * 30);
    }
    flag = Math.min(1, e / 0.25) * (e < 2.6 ? 1 : clamp(1 - (e - 2.6) / 0.3));
    ended = e > 2.9;
  } else if (st === "wake") {
    if (alive) {
      const a = Math.sin(Math.PI * clamp((e - 0.55) / 0.5));
      sy *= 1 + 0.16 * Math.max(0, a);
      if (e > 1.05 && e < 1.35) cx += Math.sin((e - 1.05) * 48) * 2.4;
      if (e > 1.35) {
        cy -= 10 * Math.sin(Math.PI * clamp((e - 1.35) / 0.36));
        happy = e < 1.75;
      }
    }
    ended = e > 1.8;
  } else if (st === "nod") {
    const k = Math.sin(Math.PI * clamp(e / 0.5));
    if (alive) {
      cy += 3 * k;
      sy *= 1 - 0.04 * k;
    }
    ended = e > 0.6;
  } else if (st === "bounce") {
    if (alive) cy -= 8 * Math.max(0, Math.sin(Math.PI * clamp(e / 0.38)));
    ended = e > 0.45;
  } else if (st === "sad") {
    const k = clamp(e / 0.3) * (e < 1.4 ? 1 : clamp(1 - (e - 1.4) / 0.3));
    if (alive) {
      cy += 4 * k;
      sy *= 1 - 0.05 * k;
    }
    ended = e > 1.8;
  } else if (st === "angry") {
    if (alive) {
      cx += Math.sin(e * 28) * 1.6 * clamp(1 - e / 1.2);
      cy += 1.5;
    }
    ended = e > 1.5;
  } else if (st === "confused") {
    const k = clamp(e / 0.25) * (e < 1.8 ? 1 : clamp(1 - (e - 1.8) / 0.3));
    if (alive) tiltDeg = (-10 + 4 * Math.sin(e * 5)) * k;
    ended = e > 2.1;
  } else if (st === "curious") {
    const k = clamp(e / 0.22) * (e < 1.8 ? 1 : clamp(1 - (e - 1.8) / 0.3));
    if (alive) {
      cy -= 3.5 * k;
      tiltDeg = 8 * k;
      wide = true;
    }
    ended = e > 2.1;
  } else if (st === "happy") {
    if (alive) {
      cy -= 6 * Math.max(0, Math.sin(Math.PI * clamp(e / 0.5)));
      happy = e < 1.5;
    }
    ended = e > 1.8;
  } else if (st === "barrelroll") {
    const q = clamp(e / 1.15);
    const ease = q < 0.5 ? 2 * q * q : 1 - Math.pow(-2 * q + 2, 2) / 2;
    if (alive) {
      cx += 8 * Math.sin(2 * Math.PI * q);
      cy -= 11 * Math.sin(Math.PI * q);
      tiltDeg = 360 * ease;
      const cs = Math.cos(2 * Math.PI * ease);
      rollScaleX = (cs >= 0 ? 1 : -1) * Math.max(0.16, Math.abs(cs));
      barrelArc = Math.sin(Math.PI * q);
      wide = q < 0.7;
      happy = q >= 0.7;
    }
    ended = e > 1.2;
  } else if (st === "joy") {
    if (alive) {
      cy -= Math.max(0, Math.sin(Math.PI * clamp(e / 0.55))) * 10 + Math.max(0, Math.sin(Math.PI * clamp((e - 0.6) / 0.4))) * 5;
      happy = e < 1.8;
    }
    idea = e < 0.2 ? 0 : e < 1.6 ? Math.min(1.12, 1 + 0.12 * Math.sin(Math.PI * clamp((e - 0.2) / 0.3))) : clamp(1 - (e - 1.6) / 0.3);
    ring = e > 0.2 && e < 0.9 ? 1 - (e - 0.2) / 0.7 : 0;
    ended = e > 2.1;
  }

  // Talking out loud: a small quick bob, his square only.
  if (input.talk && alive) {
    cy -= 2.2 * (0.5 + 0.5 * Math.sin(t * 13));
    tiltDeg += 2 * Math.sin(t * 6.5);
  }

  const resolvedExpr = resolveExpression(st, input.expression, input.feelings, input.mood);
  if (alive && tiltDeg === 0) {
    if (resolvedExpr === "confused") tiltDeg = -6;
    else if (resolvedExpr === "curious") tiltDeg = 5;
  }

  // His square stretches up and narrows a touch (or squashes), standing on its base.
  const w = S * (2 - sy) * 0.5 + S * 0.5;
  const h = S * sy;
  const ax = cx + S / 2 - w / 2;
  const ay = cy + S - h;
  const ix = Math.max(yx, ax);
  const iy = Math.max(yy, ay);
  const iw = Math.min(yx + S, ax + w) - ix;
  const ih = Math.min(yy + S, ay + h) - iy;

  const YR = `x="${yx}" y="${yy}" width="${S}" height="${S}" rx="${R}"`;
  const CR = `x="${f(ax)}" y="${f(ay)}" width="${f(w)}" height="${f(h)}" rx="${R}"`;
  const mx = ax + w / 2;
  const my = ay + h / 2;
  const tiltTf =
    tiltDeg || rollScaleX !== 1
      ? ` transform="translate(${f(mx)} ${f(my)}) rotate(${f(tiltDeg)}) scale(${rollScaleX.toFixed(3)} 1) translate(${f(-mx)} ${f(-my)})"`
      : "";
  const away = !!input.youAway;
  const squares =
    (away ? "" : `<rect x="${yx}" y="${yy + 3}" width="${S}" height="${S}" rx="${R}" fill="#000" opacity=".16"/><rect ${YR} fill="url(#${id}Y)"/><rect ${YR} fill="url(#${id}H)"/>`) +
    `<g${tiltTf}><rect x="${f(ax)}" y="${f(ay + 3)}" width="${f(w)}" height="${f(h)}" rx="${R}" fill="#000" opacity=".2"/><rect ${CR} fill="url(#${id}C)"/><rect ${CR} fill="url(#${id}H)"/></g>`;

  let s: string;
  if (iw > 1 && ih > 1 && !away) {
    s =
      `<defs>${markDefs(id)}<mask id="${id}m" maskUnits="userSpaceOnUse" x="-30" y="-60" width="160" height="190"><rect x="-30" y="-60" width="160" height="190" fill="#fff"/>` +
      `<rect x="${f(ix - G)}" y="${f(iy - G)}" width="${f(iw + 2 * G)}" height="${f(ih + 2 * G)}" rx="${R}" fill="#000"/></mask></defs><g mask="url(#${id}m)">${squares}</g>`;
    if (idea > 0.02) {
      const a = iw * idea * IDEA_K;
      const b = ih * idea * IDEA_K;
      const IR = `x="${f(ix + iw / 2 - a / 2)}" y="${f(iy + ih / 2 - b / 2)}" width="${f(a)}" height="${f(b)}" rx="${f(Math.min(6, a * 0.28))}"`;
      s += `<rect ${IR} fill="var(--ink)"/><rect ${IR} fill="url(#${id}H)"/>`;
    }
    if (st === "think") {
      s += `<rect x="${f(ix + 0.5)}" y="${f(iy + 0.5)}" width="${f(iw - 1)}" height="${f(ih - 1)}" rx="5" fill="none" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="3 3" stroke-dashoffset="${f(-t * 14)}"/>`;
    }
    if (ring > 0) {
      const g = (1 - ring) * 10;
      s += `<rect x="${f(ix - g)}" y="${f(iy - g)}" width="${f(iw + 2 * g)}" height="${f(ih + 2 * g)}" rx="7" fill="none" stroke="var(--ink)" stroke-width="1.6" opacity="${f(ring)}"/>`;
    }
  } else {
    s = `<defs>${markDefs(id)}</defs>${squares}`;
  }

  // Eyes stay open while closing or opening plays, even though Quiet has no face.
  const showEyes = alive || input.closing != null || input.opening != null;
  if (showEyes) {
    const gx = clamp(input.gaze.x, -0.35, 1);
    // Never into the cut-out: when looking left he can't look down.
    const gy = clamp(input.gaze.y, -1, gx < 0 ? 0 : 0.35);
    const ex = ax + w * 0.64 + gx * 6;
    const ey = ay + h * 0.36 + gy * 5.5;
    let open = input.blinking ? 0.12 : 1;
    if (input.closing != null) open *= Math.max(0.04, 1 - input.closing / 0.32);
    if (input.opening != null) open *= openingEyes(input.opening);
    // Which eyes fit (eyes.ts). Brows only come out for a real change of mood.
    const look = lookFor({
      state: st,
      expression: input.expression,
      feelings: input.feelings,
      mood: input.mood,
      happy,
      wide,
      surprised: st === "flag",
    });
    // Closing for Quiet or opening from it, he wears his plain eyes.
    const settling = input.closing != null || input.opening != null;
    const eyes = settling ? (happy ? "happy" : "open") : look.eyes;
    const marks = alive && !settling ? browsSvg(look, ex, ey, 7.5, 52, input.eyeColor) : "";
    s += `<g${tiltTf}>${eyesSvg(eyes, ex, ey, 7.5, 52, input.eyeColor, open, t, companionHasLashes())}${marks}</g>`;
  }
  if (barrelArc > 0.05 && alive) {
    const r = S * 0.82;
    s += `<circle cx="${f(mx)}" cy="${f(my)}" r="${f(r)}" fill="none" stroke="var(--comp)" stroke-width="2" stroke-dasharray="20 14" stroke-dashoffset="${f(-e * 120)}" opacity="${f(barrelArc * 0.85)}"/>`;
  }
  if (flag > 0.02 && alive) {
    const px = ax + w * 0.82;
    const top = ay - 30 * flag;
    const wv = Math.sin(t * 9) * 2.4;
    s +=
      `<path d="M${f(px)} ${f(ay + 3)}V${f(top)}" stroke="var(--ink)" stroke-width="2.6" stroke-linecap="round"/>` +
      `<path d="M${f(px)} ${f(top)}Q${f(px + 9)} ${f(top - wv)} ${f(px + 18)} ${f(top + wv * 0.6)}V${f(top + 12 + wv * 0.6)}Q${f(px + 9)} ${f(top + 12 - wv)} ${f(px)} ${f(top + 12)}Z" fill="#d6453d"/>`;
  }
  if (input.badge) {
    s += `<circle cx="${f(ax + w - 3)}" cy="${f(ay + 3)}" r="9" fill="#d6453d" stroke="var(--ground)" stroke-width="3"/>`;
  }
  return { svg: s, ended };
}

/** Eyes dark on a light companion square, cream on a very dark one. */
export function eyeColorFor(companionHex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(companionHex.trim());
  if (!m) return "#191816";
  const n = parseInt(m[1], 16);
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return lum < 0.13 ? "#f3f0e8" : "#191816";
}
