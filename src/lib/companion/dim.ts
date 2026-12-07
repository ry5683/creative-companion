/**
 * The dim that makes it obvious where he's looking: everything on screen
 * darkens except a rounded hole over the spot he highlights. The hole is
 * cut with a clip path; this builds it.
 */

export type Hole = { x: number; y: number; w: number; h: number };

/** How far the hole reaches past the spot, so the glowing outline around it stays lit. */
export const DIM_PAD = 14;

/**
 * A clip path for a `W` by `H` screen with a rounded hole (none when
 * `hole` is null). Always the same commands, so the browser can glide one
 * hole into the next.
 */
export function dimPath(W: number, H: number, hole: Hole | null): string {
  let path = `M0 0H${W}V${H}H0Z`;
  if (hole) {
    const { x, y, w, h } = hole;
    const rad = Math.max(0, Math.min(20, w / 2, h / 2));
    const f = (n: number) => n.toFixed(1);
    path += `M${f(x + rad)} ${f(y)}H${f(x + w - rad)}A${f(rad)} ${f(rad)} 0 0 1 ${f(x + w)} ${f(y + rad)}V${f(y + h - rad)}A${f(rad)} ${f(rad)} 0 0 1 ${f(x + w - rad)} ${f(y + h)}H${f(x + rad)}A${f(rad)} ${f(rad)} 0 0 1 ${f(x)} ${f(y + h - rad)}V${f(y + rad)}A${f(rad)} ${f(rad)} 0 0 1 ${f(x + rad)} ${f(y)}Z`;
  }
  return `path(evenodd, "${path}")`;
}
