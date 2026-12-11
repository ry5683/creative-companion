/**
 * The welcome, "Out of the crowd" (Ryan, Dec 11): a deep field of other
 * people's companions drifts by, soft with distance. He is one of them,
 * somewhere different every time. He notices you (his surprised bell swing
 * and a "!"), turns happy, flies freely to the front and lands resting on
 * your tab, which then glides out from behind him.
 *
 * Pure numbers here; companion/Welcome.tsx moves the DOM with them.
 * Positions are CSS pixels relative to the middle of the screen, z is
 * translateZ (negative = farther away), all seen through PERSPECTIVE.
 */

/** The welcome's camera: one perspective for the crowd and for him. */
export const PERSPECTIVE = 900;

/** How a point at depth `z` is scaled toward the middle of the screen. */
export const depthScale = (z: number) => PERSPECTIVE / (PERSPECTIVE - z);

/**
 * Depth of field, like a camera lens: sharp in the middle distance, softer
 * the farther back, and a little soft when very close. Pixels of blur.
 * `near: false` skips the close-up softness (for him: the camera focuses on him).
 */
export function depthBlur(z: number, near = true): number {
  const far = Math.max(0, (-z - 950) / 550);
  const close = near ? Math.max(0, (z + 380) / 110) : 0;
  return Math.min(3.6, far + close);
}

/** His surprised swing (the same keys as the app's puzzled bell, lively.ts), in degrees. */
const BELL = [0, -16, 14, -11, 8, -5, 3, 0];
export const BELL_MS = 900;

/** The bell swing at `u` (0..1 of BELL_MS), cosine-eased between keys. */
export function bellAt(u: number): number {
  const x = Math.max(0, Math.min(1, u)) * (BELL.length - 1);
  const i = Math.min(BELL.length - 2, Math.floor(x));
  const k = x - i;
  const e = 0.5 - 0.5 * Math.cos(Math.PI * k);
  return BELL[i] + (BELL[i + 1] - BELL[i]) * e;
}

export interface Body {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface Waypoint {
  x: number;
  y: number;
  z: number;
  /** Stop here (settle to rest) instead of passing through. */
  stop?: boolean;
  /** The last stop: home, using the softer home spring. */
  home?: boolean;
}

export interface Spring {
  k: number;
  d: number;
  /** Home spring (stiffness, damping). */
  kh: number;
  dh: number;
  /** Top speed, px per second. */
  max: number;
  /** How close counts as passing a loose waypoint (< 0 never passes). */
  pass: number;
}

/** Drifting along with the crowd, before he notices you. */
export const DRIFT: Spring = { k: 0.5, d: 1.4, kh: 0.5, dh: 1.4, max: 260, pass: -1 };
/** His free flight: soft, a little overshoot, never a straight line. */
export const FLIGHT: Spring = { k: 4.2, d: 2.6, kh: 7, dh: 4.4, max: 1300, pass: 110 };
/** Skipped: straight home, quickly but still smoothly. */
export const RUSH: Spring = { k: 30, d: 11, kh: 30, dh: 11, max: 4000, pass: 160 };

/**
 * One step of spring flight toward the first waypoint. Returns the waypoint
 * when he comes to rest on a stop (it is removed from `route`).
 */
export function flyStep(b: Body, route: Waypoint[], dt: number, s: Spring): Waypoint | null {
  const w = route[0];
  if (!w) return null;
  const k = w.home ? s.kh : s.k;
  const d = w.home ? s.dh : s.d;
  b.vx += (k * (w.x - b.x) - d * b.vx) * dt;
  b.vy += (k * (w.y - b.y) - d * b.vy) * dt;
  b.vz += (k * (w.z - b.z) - d * b.vz) * dt;
  const speed = Math.hypot(b.vx, b.vy, b.vz * 0.2);
  if (speed > s.max) {
    const q = s.max / speed;
    b.vx *= q;
    b.vy *= q;
    b.vz *= q;
  }
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.z += b.vz * dt;
  const near = Math.hypot(w.x - b.x, w.y - b.y, (w.z - b.z) * 0.12);
  const slow = Math.hypot(b.vx, b.vy, b.vz * 0.12) < 18;
  if (w.home || w.stop) {
    if (near < 1.2 && slow) {
      b.x = w.x;
      b.y = w.y;
      b.z = w.z;
      b.vx = b.vy = b.vz = 0;
      route.shift();
      return w;
    }
  } else if (s.pass >= 0 && near < s.pass) route.shift();
  return null;
}

/**
 * Where to put something so it SHOWS at `screen` (offset from the middle of
 * the screen) while sitting at depth `z`, for an element whose resting spot
 * is `base` from the middle. Far things shrink toward the middle, so the
 * depth is undone here.
 */
export function placeOnScreen(screen: { x: number; y: number }, z: number, base: { x: number; y: number }): { x: number; y: number } {
  const k = 1 / depthScale(z);
  return { x: screen.x * k - base.x, y: screen.y * k - base.y };
}

type Rand = () => number;
const between = (r: Rand, a: number, b: number) => a + r() * (b - a);

/**
 * His start in the crowd and where he notices you: any spot on screen, any
 * distance, different every time. `w`, `h`: screen size; `base`: his resting
 * spot from the middle of the screen.
 */
export function planArrival(r: Rand, w: number, h: number, base: { x: number; y: number }) {
  const nz = between(r, -2300, -350);
  const ns = { x: between(r, -0.4, 0.4) * w, y: between(r, -0.36, 0.3) * h };
  const z0 = nz - between(r, 150, 500);
  const s0 = { x: ns.x + between(r, -0.12, 0.12) * w, y: ns.y + between(r, -0.08, 0.08) * h };
  const start = placeOnScreen(s0, z0, base);
  const drift = placeOnScreen(ns, nz, base);
  return {
    body: { x: start.x, y: start.y, z: z0, vx: 0, vy: 0, vz: 0 } as Body,
    drift: { x: drift.x, y: drift.y, z: nz } as Waypoint,
    /** When he notices you, ms after the start. */
    noticeAt: between(r, 1100, 2000),
  };
}

/** After the surprise: a few loose spots to wander through, then home (0, 0, 0). */
export function planFlight(r: Rand, w: number, h: number, fromZ: number): Waypoint[] {
  const n = Math.floor(between(r, 2, 4));
  const route: Waypoint[] = [];
  for (let i = 0; i < n; i++) {
    const k = (i + 1) / (n + 1);
    route.push({ x: between(r, -0.42, 0.42) * w, y: between(r, -0.3, 0.3) * h, z: fromZ * (1 - k) * between(r, 0.5, 1) });
  }
  route.push({ x: 0, y: 0, z: 0, home: true });
  return route;
}

/** The other companions: a deep field around the screen. Sizes are times his size. */
export function planCrowd(r: Rand, w: number, h: number, count: number) {
  return Array.from({ length: count }, (_, i) => ({
    color: i % CROWD_COLORS.length,
    size: between(r, 0.45, 0.9),
    x: between(r, -1.1, 2.1) * w,
    y: between(r, -0.5, 1.5) * h,
    z: between(r, -3100, -300),
    drift: { x: between(r, -60, 60), y: between(r, -30, 30) },
    turn: between(r, -30, 30),
    delay: r() * 900,
    period: between(r, 5000, 8000),
  }));
}

/** Other people's companions wear other colors (never yours). [light, deep] */
export const CROWD_COLORS: [string, string][] = [
  ["#45c2b7", "#148f86"],
  ["#b49cf0", "#7d5fd0"],
  ["#f4a3b8", "#d0607f"],
  ["#9fd36b", "#5f9b2e"],
  ["#7fb8f2", "#3f7fc8"],
  ["#f2d06b", "#c89a2a"],
];
