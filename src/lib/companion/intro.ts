/**
 * The welcome: the two squares orbit slowly clockwise and come together, the
 * his eyes open, he smiles and hops.
 * Ported from the prototype's `introDOM()` (v40 spacing). Pure geometry in
 * the 100 x 100 box; the Welcome component moves its SVG with it.
 */

import { MOAT, PAIR_D, SQUARE, SQUARE_R } from "../mark";
import { clamp, lerp } from "./face";

/** When the text comes in, and when the welcome leaves by itself. */
export const INTRO_TEXT_AT = 2.55;
export const INTRO_END_AT = 6.4;
/** The squares have met and the idea has popped: safe to leave from here. */
export const INTRO_SETTLED_AT = 2.9;

export interface IntroFrame {
  opacity: number;
  /** Top-left corners and size of the squares. */
  you: { x: number; y: number };
  companion: { x: number; y: number };
  size: number;
  radius: number;
  /** The cut around the overlap, when they overlap. */
  hole: { x: number; y: number; w: number; h: number } | null;
  eyes: { kind: "open" | "happy"; x: number; y: number; openness: number } | null;
}

/** The frame at `e` seconds. Nothing sits between them any more (Dec 11): him resting on your tab is the whole mark. */
export function introFrame(e: number): IntroFrame {
  const S = SQUARE;
  const k1 = clamp(e / 2.1);
  const eased = 1 - Math.pow(1 - k1, 3);
  // A turn and a half, clockwise, ending on the diagonal.
  const a = -Math.PI / 4 - (1 - eased) * Math.PI * 1.5;
  const r = lerp(48, PAIR_D * Math.SQRT2, eased);
  const sc = lerp(0.55, 1, eased);
  const hop = 6 * Math.max(0, Math.sin(Math.PI * clamp((e - 2.75) / 0.4))) + 4 * Math.max(0, Math.sin(Math.PI * clamp((e - 3.2) / 0.3)));
  const w = S * sc;
  const half = w / 2;
  const cx = 50 + r * Math.cos(a) - half;
  const cy = 50 + r * Math.sin(a) - hop - half;
  const yx = 50 - r * Math.cos(a) - half;
  const yy = 50 - r * Math.sin(a) - half;
  const ix = Math.max(yx, cx);
  const iy = Math.max(yy, cy);
  const iw = Math.min(yx + w, cx + w) - ix;
  const ih = Math.min(yy + w, cy + w) - iy;
  const overlaps = iw > 1 && ih > 1;

  const open = clamp((e - 2.5) / 0.18);
  const happy = e > 2.75 && e < 3.9;

  return {
    opacity: clamp(e / 0.45),
    you: { x: yx, y: yy },
    companion: { x: cx, y: cy },
    size: w,
    radius: SQUARE_R * sc,
    hole: overlaps ? { x: ix - MOAT, y: iy - MOAT, w: iw + 2 * MOAT, h: ih + 2 * MOAT } : null,
    eyes: open > 0 ? { kind: happy ? "happy" : "open", x: cx + w * 0.64, y: cy + w * 0.36, openness: open } : null,
  };
}
