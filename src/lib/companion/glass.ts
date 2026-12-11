/**
 * The glass chip (the Tour look, Dec 10 preview, theme A): how he and your
 * tab are drawn. Each is a small slab of colored glass: a lit front with a
 * shine across its top corner and a bright rim, a darker edge that shows its
 * thickness, and a soft glow in its own color.
 *
 * Everything 3D-ish in the app shares ONE resting angle (Ryan, Dec 10): tipped
 * back a touch (REST_X), so a thin edge shows along the bottom and nothing is
 * turned sideways. While he flies he turns a little from his motion around
 * that angle (at most MAX_TURN), and he comes back to it before he stretches
 * into anything.
 *
 * SVG can't draw true 3D, so the slab is drawn the way it projects: the edge
 * is the same shape, darker, shifted by the thickness times the sine of the
 * angle, with a few slices in between so its sides look solid, and the front
 * narrows by the cosine. At these small angles that matches the preview's CSS
 * 3D (perspective 340px) to within a pixel.
 */

/** The shared resting angle: tipped back this far around the horizontal axis. */
export const REST_X = 10;
/** How far he may turn from his motion while flying (degrees), and his idle sway. */
export const MAX_TURN = 24;
export const SWAY_Y = 10;
export const SWAY_X = 3;
/** The slab's thickness, as a share of its size (12px on a 44px chip, as in the preview). */
export const THICK = 0.27;

const RAD = Math.PI / 180;
const f = (n: number) => n.toFixed(2);

/** An angle he's held at: rx tips back (positive shows the bottom edge), ry turns (positive shows the left side). */
export type Tilt = { rx: number; ry: number };

export const REST: Tilt = { rx: REST_X, ry: 0 };

/** Where the edge sits from the front, and how much the front narrows, for a chip of size `size` at `tilt`. */
export function slabOffset(size: number, tilt: Tilt): { dx: number; dy: number; sx: number; sy: number } {
  const t = size * THICK;
  return {
    dx: -t * Math.sin(tilt.ry * RAD),
    dy: t * Math.sin(tilt.rx * RAD),
    sx: Math.cos(tilt.ry * RAD),
    sy: Math.cos((tilt.rx - REST_X) * RAD),
  };
}

/**
 * The gradients for both chips, reading the personal colors from CSS so
 * personal colors, mood colors and dark mode apply without redrawing:
 * `C` his front, `Y` your tab's front, `H` the shine (a soft white across the
 * top-left), `R` the rim (bright on top, faint around), `EC` and `EY` the edges,
 * `GC` and `GY` the glows.
 */
export function glassDefs(id: string): string {
  const front = (key: string, v: string) =>
    `<linearGradient id="${id}${key}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:color-mix(in srgb, var(${v}), #fff 24%)"/><stop offset="1" style="stop-color:color-mix(in srgb, var(${v}), #000 10%)"/></linearGradient>`;
  const edge = (key: string, v: string) =>
    `<linearGradient id="${id}${key}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:color-mix(in srgb, var(${v}), #000 28%)"/><stop offset="1" style="stop-color:color-mix(in srgb, var(${v}), #000 52%)"/></linearGradient>`;
  const glow = (key: string, v: string, a: number) =>
    `<radialGradient id="${id}${key}"><stop offset="0" style="stop-color:var(${v})" stop-opacity="${a}"/><stop offset="1" style="stop-color:var(${v})" stop-opacity="0"/></radialGradient>`;
  return (
    front("Y", "--you") +
    front("C", "--comp") +
    edge("EY", "--you") +
    edge("EC", "--comp") +
    glow("GY", "--you", 0.34) +
    glow("GC", "--comp", 0.4) +
    `<radialGradient id="${id}H" cx=".28" cy="0" r=".62" gradientTransform="translate(.28 0) scale(1.1 .6) translate(-.28 0)"><stop offset="0" stop-color="#fff" stop-opacity=".62"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>` +
    `<linearGradient id="${id}R" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".85"/><stop offset=".14" stop-color="#fff" stop-opacity=".28"/><stop offset="1" stop-color="#fff" stop-opacity=".16"/></linearGradient>`
  );
}

/**
 * One glass chip. `shape(fill, extra)` draws its outline (a rect or path,
 * with any transform of its own) at the front's position; the edge is drawn
 * by shifting that same outline. `who` picks his colors or your tab's.
 * `glow` (0 to 1) fades the soft glow, which small or busy places drop.
 */
export function glassChip(
  id: string,
  who: "C" | "Y",
  shape: (fill: string, extra?: string) => string,
  box: { x: number; y: number; w: number; h: number },
  tilt: Tilt,
  glow = 1,
): string {
  const size = Math.max(box.w, box.h);
  const { dx, dy } = slabOffset(size, tilt);
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const squash = frontSquash(box, tilt);
  const at = (ox: number, oy: number) => `translate(${f(ox)} ${f(oy)})${squash ? " " + squash : ""}`;
  let s = "";
  if (glow > 0.01) {
    s += `<ellipse cx="${f(cx + dx * 0.5)}" cy="${f(cy + dy * 0.5 + size * 0.14)}" rx="${f(size * 1.15)}" ry="${f(size * 1.05)}" fill="url(#${id}G${who})" opacity="${f(glow)}"/>`;
  }
  // The edge: the outline shifted back, with slices in between so its sides read as solid.
  const slices = Math.hypot(dx, dy) > size * 0.09 ? 4 : 2;
  for (let i = slices; i >= 1; i--) {
    const k = i / slices;
    s += `<g transform="${at(dx * k, dy * k)}">${shape(`url(#${id}E${who})`)}</g>`;
  }
  const front = shape(`url(#${id}${who})`) + shape(`url(#${id}H)`) + shape("none", ` stroke="url(#${id}R)" stroke-width="${f(Math.max(0.8, size * 0.024))}"`);
  s += squash ? `<g transform="${squash}">${front}</g>` : front;
  return s;
}

/** The front narrows with the turn, about its own center: an SVG transform ("" when there's nothing to do). Eyes on the front use it too. */
export function frontSquash(box: { x: number; y: number; w: number; h: number }, tilt: Tilt): string {
  const { sx, sy } = slabOffset(Math.max(box.w, box.h), tilt);
  if (Math.abs(sx - 1) < 0.002 && Math.abs(sy - 1) < 0.002) return "";
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  return `translate(${f(cx)} ${f(cy)}) scale(${f(sx)} ${f(sy)}) translate(${f(-cx)} ${f(-cy)})`;
}

/** Eases one tilt toward another (for coming back to rest), k from 0 (a) to 1 (b). */
export function mixTilt(a: Tilt, b: Tilt, k: number): Tilt {
  return { rx: a.rx + (b.rx - a.rx) * k, ry: a.ry + (b.ry - a.ry) * k };
}

/** His turn from how he's moving (px/s), plus a slow sway when he's idle, around the resting angle. */
export function flightTilt(vx: number, vy: number, t: number, sway: number, still: boolean): Tilt {
  const clampTo = (v: number, m: number) => Math.max(-m, Math.min(m, v));
  if (still) return REST;
  return {
    rx: REST_X + clampTo(-vy * 0.08, 12) + SWAY_X * sway * Math.sin(t * 0.7 + 1),
    ry: clampTo(vx * 0.1, MAX_TURN) + SWAY_Y * sway * Math.sin(t * 0.9),
  };
}
