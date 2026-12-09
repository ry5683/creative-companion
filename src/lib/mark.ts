/**
 * The mark: two rounded squares, yours (bottom-left) and the companion's
 * (top-right). Where they overlap, a moat of the ground is cut out of both,
 * and the idea square sits in the middle of it. The geometry matches the
 * redesign prototype (v40): square centers 16.5 of the 100 box from the
 * middle, the idea 86% of the overlap.
 *
 * Used by the in-app mark (React) and by the icons, which are drawn as SVG
 * strings so the same shapes reach the favicon, the Dock and home screens.
 */

export const PAIR_D = 16.5;
export const IDEA_K = 0.86;
export const SQUARE = 52;
export const SQUARE_R = 12;
/** The cut around the overlap, in the 100 box. */
export const MOAT = 6;

/** The Cinema pair: the default personal colors. */
export const CINEMA = { you: "#f28c38", companion: "#17a398" } as const;
export const INK = "#191816";
export const CREAM = "#f3f0e8";

const r = (n: number) => Math.round(n * 100) / 100;

export const YOU_AT = { x: 50 - PAIR_D - SQUARE / 2, y: 50 + PAIR_D - SQUARE / 2 };
export const COMPANION_AT = { x: 50 + PAIR_D - SQUARE / 2, y: 50 - PAIR_D - SQUARE / 2 };
/** The overlap of the two squares. */
export const OVERLAP = {
  x: COMPANION_AT.x,
  y: YOU_AT.y,
  size: YOU_AT.x + SQUARE - COMPANION_AT.x,
};

/** The idea square at a scale (1 = full size), centered in the overlap. */
export function ideaRect(scale = 1) {
  const size = OVERLAP.size * IDEA_K * scale;
  const c = OVERLAP.x + OVERLAP.size / 2;
  return { x: r(c - size / 2), y: r(OVERLAP.y + OVERLAP.size / 2 - size / 2), size: r(size), rx: r(Math.min(6, size * 0.28)) };
}

export const MOAT_RECT = {
  x: OVERLAP.x - MOAT,
  y: OVERLAP.y - MOAT,
  size: OVERLAP.size + 2 * MOAT,
};

/** Mixes a hex color toward white (amount > 0) or black (amount < 0). */
export function tint(hex: string, amount: number): string {
  const n = parseInt(hex.replace("#", ""), 16);
  const to = amount > 0 ? 255 : 0;
  const a = Math.abs(amount);
  const ch = (v: number) => Math.round(v + (to - v) * a).toString(16).padStart(2, "0");
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

export interface MarkSvgOptions {
  you: string;
  companion: string;
  /** The idea square's color. */
  idea: string;
  /** Fill the box with a ground, for icons. */
  ground?: string;
  /** Size of the mark within the box (1 fills it). Only with a ground. */
  scale?: number;
  /** A soft light-to-dark gradient on the ground, as photo apps do. */
  groundGradient?: boolean;
}

/**
 * The mark as a standalone SVG (100 x 100). Lit squares: a gradient, a top
 * sheen and a soft lift shadow, like the app.
 */
export function markSvg({ you, companion, idea, ground, scale = 1, groundGradient = true }: MarkSvgOptions): string {
  const sq = (p: { x: number; y: number }, fill: string, shadow: number) =>
    `<rect x="${p.x}" y="${p.y + 3}" width="${SQUARE}" height="${SQUARE}" rx="${SQUARE_R}" fill="#000" opacity="${shadow}"/>` +
    `<rect x="${p.x}" y="${p.y}" width="${SQUARE}" height="${SQUARE}" rx="${SQUARE_R}" fill="url(#${fill})"/>` +
    `<rect x="${p.x}" y="${p.y}" width="${SQUARE}" height="${SQUARE}" rx="${SQUARE_R}" fill="url(#h)"/>`;
  const grad = (id: string, c: string) =>
    `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${tint(c, 0.16)}"/><stop offset="1" stop-color="${tint(c, -0.12)}"/></linearGradient>`;
  const i = ideaRect();
  const defs =
    `<defs>${grad("y", you)}${grad("c", companion)}` +
    `<linearGradient id="h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".36"/><stop offset=".08" stop-color="#fff" stop-opacity=".2"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
    (ground ? `<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${groundGradient ? tint(ground, 0.1) : ground}"/><stop offset="1" stop-color="${groundGradient ? tint(ground, -0.08) : ground}"/></linearGradient>` : "") +
    `<mask id="m" maskUnits="userSpaceOnUse" x="-10" y="-10" width="120" height="120"><rect x="-10" y="-10" width="120" height="120" fill="#fff"/>` +
    `<rect x="${MOAT_RECT.x}" y="${MOAT_RECT.y}" width="${MOAT_RECT.size}" height="${MOAT_RECT.size}" rx="${SQUARE_R}" fill="#000"/></mask></defs>`;
  const pair =
    `<g mask="url(#m)">${sq(YOU_AT, "y", 0.16)}${sq(COMPANION_AT, "c", 0.2)}</g>` +
    `<rect x="${i.x}" y="${i.y}" width="${i.size}" height="${i.size}" rx="${i.rx}" fill="${idea}"/>` +
    `<rect x="${i.x}" y="${i.y}" width="${i.size}" height="${i.size}" rx="${i.rx}" fill="url(#h)"/>`;
  const body = ground
    ? `<rect width="100" height="100" fill="url(#g)"/><g transform="translate(${r(50 - 50 * scale)} ${r(50 - 50 * scale)}) scale(${scale})">${pair}</g>`
    : pair;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${defs}${body}</svg>`;
}

/**
 * Sound waves inside your square while it listens: four short bars that rise
 * and fall. Your square is the microphone, so there's no mic drawn on it;
 * the waves are how it shows it's listening. (cx, cy) is their center and
 * size their tallest height, in the drawing's own units. `t` is the clock in
 * seconds, `level` how loud you are (0 to 1, lifts them a little), and
 * `settle` (0 to 1) lays them down to short dots once you've stopped.
 */
export function wavesGlyph(cx: number, cy: number, size: number, t: number, level = 0, settle = 0): string {
  const w = size * 0.16;
  const gap = size * 0.1;
  const x0 = cx - (4 * w + 3 * gap) / 2;
  let out = "";
  for (let i = 0; i < 4; i += 1) {
    const swing = 0.5 + 0.5 * Math.sin(t * 7 + i * 1.9);
    const tall = (0.3 + 0.7 * swing) * (0.85 + 0.15 * Math.min(1, level));
    const h = Math.max(w, size * (tall * (1 - settle) + 0.25 * settle));
    out += `<rect x="${(x0 + i * (w + gap)).toFixed(2)}" y="${(cy - h / 2).toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${(w / 2).toFixed(2)}"/>`;
  }
  return `<g class="cc-waves" fill="var(--on-you, #191816)" fill-opacity="0.82">${out}</g>`;
}

/** The part of your square his square doesn't cover, in the full mark: where the waves go. */
export const YOU_FREE_SPOT = { x: 26.5, y: 74.5, size: 25 } as const;
