/**
 * His mood (prototype v29/v30): a glow when he's happy, a dim when he's sad.
 * One value from -1 (sad) to 1 (happy) that springs back to 0, shared by
 * Lively and the bar mark.
 *
 * The rule: mood changes his body language only. It never changes what he
 * says, how good his help is or how fast it comes.
 *
 * Also the Free spirit setting: Off (default), Just him, or Both of you.
 * With it on he turns into anything he fancies, and his color follows his
 * mood (your square's too, more gently, with Both of you). Every few
 * minutes he also picks a whole new favorite color, and the app's accents
 * follow it (spirit.ts). Your chosen colors are always where it settles
 * back to.
 */

import { clamp as cl } from "./face";
import { prefsTouched } from "@/lib/prefsSync";

const now = () => performance.now() / 1000;

export type ExpressionMood = "neutral" | "happy" | "sad" | "angry" | "confused" | "curious";

const EXPR_KEY = "cc-companion-expression";
export const EXPR_EVENT = "cc-companion-expression";

const M = {
  g: 0,
  gv: 0,
  gT: 0,
  gU: 0,
  gS: -9,
  burst: -9,
  at: now(),
  expr: "neutral" as ExpressionMood,
  exprUntil: 0,
};

function loadExpression(): { mood: ExpressionMood; until: number } {
  if (typeof window === "undefined") return { mood: "neutral", until: 0 };
  try {
    const raw = JSON.parse(window.localStorage.getItem(EXPR_KEY) ?? "null") as { mood?: ExpressionMood; until?: number } | null;
    if (raw && raw.mood && typeof raw.until === "number" && raw.until > Date.now()) {
      return { mood: raw.mood, until: raw.until };
    }
  } catch {
    // Ignore storage issues.
  }
  return { mood: "neutral", until: 0 };
}

/**
 * Sets his current expressive mood (happy, sad, angry, confused, curious) and
 * persists it so it carries over when he docks into the voice bar square.
 */
export function setCompanionExpression(mood: ExpressionMood, durationSec = 18): void {
  const untilMs = mood === "neutral" ? 0 : Date.now() + durationSec * 1000;
  M.expr = mood;
  M.exprUntil = untilMs;
  if (typeof window !== "undefined") {
    try {
      if (mood === "neutral") window.localStorage.removeItem(EXPR_KEY);
      else window.localStorage.setItem(EXPR_KEY, JSON.stringify({ mood, until: untilMs }));
    } catch {
      // Ignore storage issues.
    }
    window.dispatchEvent(new CustomEvent(EXPR_EVENT, { detail: mood }));
  }
}

/** His active expressive mood right now (persisted across Lively <-> docked bar). */
export function expressionNow(): ExpressionMood {
  if (M.expr !== "neutral" && Date.now() < M.exprUntil) return M.expr;
  if (typeof window !== "undefined") {
    const saved = loadExpression();
    M.expr = saved.mood;
    M.exprUntil = saved.until;
    if (saved.mood !== "neutral") return saved.mood;
  }
  M.expr = "neutral";
  M.exprUntil = 0;
  return "neutral";
}

/**
 * He feels something for `dur` seconds: 1 is joy, -1 is sad. A weaker
 * feeling of the same kind doesn't cut a stronger one short; a `soft` one
 * (a passing nod) doesn't undo a fresh feeling of the other kind.
 */
export function feel(v: number, dur = 4, soft = false): void {
  const t = now();
  moodNow();
  if (soft && t < M.gU && Math.sign(v) !== Math.sign(M.gT) && t - M.gS < 2.5) return;
  if (t < M.gU && Math.sign(v) === Math.sign(M.gT) && Math.abs(v) < Math.abs(M.gT)) return;
  M.gT = v;
  M.gU = t + dur;
  M.gS = t;
  if (v > 0.4 && t - M.burst > 1.2) M.burst = t;
}

/** How a reaction makes him feel. */
export function feelFor(state: string): void {
  if (state === "sad") {
    feel(-1, 8);
    setCompanionExpression("sad", 18);
  } else if (state === "joy" || state === "loop" || state === "happy") {
    feel(1, 3.5, true);
    setCompanionExpression("happy", 16);
  } else if (state === "flip" || state === "nod") {
    feel(0.6, 2.5, true);
    setCompanionExpression("happy", 10);
  } else if (state === "confused") {
    feel(-0.15, 4, true);
    setCompanionExpression("confused", 12);
  } else if (state === "curious" || state === "perk" || state === "listen") {
    feel(0.2, 4, true);
    setCompanionExpression("curious", 10);
  } else if (state === "angry") {
    feel(-0.5, 6, true);
    setCompanionExpression("angry", 12);
  }
}

/** His mood right now, -1.2 to 1.2. */
export function moodNow(): number {
  const t = now();
  let dt = Math.min(2, t - M.at);
  M.at = t;
  while (dt > 0) {
    const s = Math.min(dt, 1 / 60);
    dt -= s;
    if (t > M.gU) M.gT = 0;
    M.gv += (26 * (M.gT - M.g) - 8 * M.gv) * s;
    M.g = cl(M.g + M.gv * s, -1.2, 1.2);
  }
  return M.g;
}

/** When his last burst of color began (seconds, performance clock). */
export function burstAt(): number {
  return M.burst;
}

/** Kind words light him up, harsh ones dim him. Null when neither. */
export function wordsFeel(text: string): "pos" | "neg" | null {
  const neg = /\b(bad|wrong|hate|terrible|awful|useless|worse|ugh|stupid|annoying|not good|no good|nope)\b/i.test(text);
  const pos = /\b(thanks|thank you|thx|ty|love (it|this|that|you)|great|perfect|nice|awesome|good (job|boy|work|one)|well done|amazing|you'?re (the best|great))\b/i.test(text);
  return neg ? "neg" : pos ? "pos" : null;
}

/* ---------- Free spirit ---------- */

export type FreeSpirit = "off" | "him" | "both";
const FS_KEY = "cc-free-spirit";
/** Fired on window when Free spirit changes. */
export const FS_EVENT = "cc-free-spirit";

let cached: FreeSpirit | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("storage", () => (cached = null));
  // Also when account sync rewrites it (no detail); setFreeSpirit() passes the new value along.
  window.addEventListener(FS_EVENT, (e) => (cached = e instanceof CustomEvent && e.detail ? (e.detail as FreeSpirit) : null));
}

/** True while a page holds Free spirit off (the landing page, which shows its own colors). */
let held = false;

/**
 * Holds Free spirit off on this page, whatever this browser chose, or lets
 * the choice back. The landing page uses it so a visitor's own color
 * whims don't cover the color mixes it offers to try. Nothing is saved.
 */
export function holdFreeSpirit(on: boolean): void {
  if (typeof window === "undefined" || held === on) return;
  held = on;
  cached = null;
  window.dispatchEvent(new CustomEvent(FS_EVENT));
}

/** Free spirit as chosen in this browser (localStorage cc-free-spirit), Off by default. */
export function readFreeSpirit(): FreeSpirit {
  if (held) return "off";
  if (cached) return cached;
  try {
    const v = localStorage.getItem(FS_KEY);
    cached = v === "him" || v === "both" ? v : "off";
  } catch {
    cached = "off";
  }
  return cached;
}

export function setFreeSpirit(v: FreeSpirit): void {
  try {
    if (localStorage.getItem(FS_KEY) !== v) {
      localStorage.setItem(FS_KEY, v);
      prefsTouched();
    }
  } catch {
    // Off again next time.
  }
  cached = v;
  window.dispatchEvent(new CustomEvent(FS_EVENT, { detail: v }));
  if (v !== "off") feel(1, 3);
}

/* ---------- mood colors ---------- */

type RGB = [number, number, number];

export function hexToRgb(hex: string): RGB | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgbToHex(c: RGB): string {
  return `#${c.map((v) => Math.round(cl(v) * 255).toString(16).padStart(2, "0")).join("")}`;
}

function toHsl([r, g, b]: RGB): RGB {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function fromHsl([h, s, l]: RGB): RGB {
  if (!s) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const ch = (t: number) => {
    t = (t + 1) % 1;
    return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
  };
  return [ch(h + 1 / 3), ch(h), ch(h - 1 / 3)];
}

const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const SLEEPY: RGB = [0.37, 0.38, 0.62];
const LOVE: RGB = [1, 0.47, 0.6];

/**
 * A color as his mood would tint it (strength `k`): happy is richer and
 * brighter, sad is drained and grayer, dozing is dusky blue, adoring is a
 * little pink.
 */
export function moodTint(base: RGB, g: number, k: number, how: { dozing?: boolean; adoring?: boolean } = {}): RGB {
  let r = base;
  if (g > 0.12) {
    const [h, s, l] = toHsl(r);
    const a = Math.min(1, g) * k;
    r = fromHsl([h, cl(s + 0.2 * a, 0, 0.92), cl(l + 0.06 * a, 0, 0.72)]);
  } else if (g < -0.12) {
    const [h, s, l] = toHsl(r);
    const a = Math.min(1, -g) * k;
    r = mix(fromHsl([h, s * (1 - 0.75 * a), cl(l - 0.05 * a)]), [0.55, 0.58, 0.63], 0.25 * a);
  }
  if (how.adoring) r = mix(r, LOVE, 0.35 * k);
  if (how.dozing) r = mix(r, SLEEPY, 0.42 * k);
  return r;
}

/**
 * Eases the shown colors toward the mood's each frame. Returns null while
 * they sit on your own colors (nothing to override).
 */
export class MoodColors {
  private c: RGB | null = null;
  private y: RGB | null = null;

  step(base: { you: string; comp: string }, fs: FreeSpirit, how: { dozing?: boolean; adoring?: boolean }, dt: number): { you: string; comp: string } | null {
    const by = hexToRgb(base.you);
    const bc = hexToRgb(base.comp);
    if (!by || !bc) return null;
    const g = moodNow();
    const tc = fs === "off" ? bc : moodTint(bc, g, 1, how);
    const ty = fs === "both" ? moodTint(by, g, 0.6, how) : by;
    const a = Math.min(1, dt * 2.6);
    this.c = this.c ? mix(this.c, tc, a) : bc;
    this.y = this.y ? mix(this.y, ty, a) : by;
    const off = (p: RGB, q: RGB) => p.some((v, i) => Math.abs(v - q[i]) > 0.004);
    if (fs === "off" && !off(this.c, bc) && !off(this.y, by)) return null;
    return { you: rgbToHex(this.y), comp: rgbToHex(this.c) };
  }
}

/** Nothing but kind words ("thanks so much!", "good job"), so there's no command in it to run. */
export function justKind(text: string): boolean {
  if (wordsFeel(text) !== "pos") return false;
  const rest = text
    .toLowerCase()
    .replace(/\b(thanks|thank you|thx|ty|love (it|this|that|you)|great|perfect|nice|awesome|good (job|boy|work|one)|well done|amazing|you'?re (the best|great))\b/g, " ")
    .replace(/\b(so|much|a|lot|very|really|again|buddy|pal|wow|oh|that'?s|it'?s|this is|you|too|mate|dude|little|guy)\b/g, " ")
    .replace(/[^a-z]+/g, " ")
    .trim();
  return rest === "";
}
