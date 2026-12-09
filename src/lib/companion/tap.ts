/**
 * His tap: when the tour presses something for you, he reaches over and
 * presses it himself, so you see what he did. Lively (lively.ts) and the
 * tour's small copy of him in Calm and Quiet (Walkthrough.tsx) both play
 * it from the curve below, so the press lands at the same moment
 * everywhere: the tour shows the ripple on the button at TAP_PRESS_S and
 * only then opens what was tapped, at TAP_S.
 *
 * Browser only for the events; the math is plain and tested.
 */

/** When his body touches the button, in seconds from the start of the tap. */
export const TAP_PRESS_S = 0.34;
/** When the whole tap is over and he's back where he hovered. */
export const TAP_S = 0.72;

const TAP_EVENT = "cc-companion-tap";

const ease = (q: number) => q * q * (3 - 2 * q);
const clamp01 = (q: number) => Math.min(1, Math.max(0, q));

/**
 * How far along the way to the button he is, `e` seconds into a tap: a
 * small wind-up back (below 0), a quick reach (1 is touching it), a short
 * press, then back to where he hovered (0).
 */
export function tapReach(e: number): number {
  if (e <= 0 || e >= TAP_S) return 0;
  if (e < 0.12) return -0.2 * ease(e / 0.12);
  if (e < TAP_PRESS_S) {
    const q = clamp01((e - 0.12) / (TAP_PRESS_S - 0.12));
    return -0.2 + 1.2 * q * q;
  }
  if (e < TAP_PRESS_S + 0.1) return 1;
  return 1 - ease(clamp01((e - TAP_PRESS_S - 0.1) / (TAP_S - TAP_PRESS_S - 0.1)));
}

/** How squashed he is against the button (1 is his usual shape), `e` seconds into a tap. */
export function tapSquash(e: number): number {
  const q = (e - (TAP_PRESS_S - 0.03)) / 0.16;
  return q <= 0 || q >= 1 ? 1 : 1 - 0.14 * Math.sin(Math.PI * q);
}

type Box = { left: number; top: number; right: number; bottom: number };

/**
 * How far he moves to touch the button: from his middle (`x`, `y`, `half`
 * his half-size) straight toward the nearest point of `spot`, until his
 * edge just presses into it. Capped so a far-off spot is never a dash
 * across the screen.
 */
export function tapVector(x: number, y: number, half: number, spot: Box): { dx: number; dy: number } {
  const { x: px, y: py } = tapPoint(x, y, spot);
  const dx = px - x;
  const dy = py - y;
  const far = Math.hypot(dx, dy);
  if (far < 1) return { dx: 0, dy: 0 };
  const go = Math.min(Math.max(far - half + 10, 0), 72);
  return { dx: (dx / far) * go, dy: (dy / far) * go };
}

/**
 * Where on `spot` he touches when he taps from (`x`, `y`): the point of the
 * button nearest him, a little inside its edge. The press shows there
 * (the tour's ripple), not in the button's middle.
 */
export function tapPoint(x: number, y: number, spot: Box): { x: number; y: number } {
  // Aim a little inside the button, and press past its edge, so he visibly pushes into it.
  const inset = Math.min(6, (spot.right - spot.left) / 4, (spot.bottom - spot.top) / 4);
  return {
    x: Math.min(Math.max(x, spot.left + inset), spot.right - inset),
    y: Math.min(Math.max(y, spot.top + inset), spot.bottom - inset),
  };
}

/** Where he last touched while tapping, and when (performance.now() ms), for the ripple. */
let contact: { x: number; y: number; at: number } | null = null;

/** Called each frame of his tap by whichever of him is tapping (Lively, or the tour's guide). */
export function noteTapContact(x: number, y: number): void {
  contact = { x, y, at: typeof performance === "undefined" ? 0 : performance.now() };
}

/** Where he is touching now (within the last half second), or null: the ripple then sits in the button's middle. */
export function tapContact(): { x: number; y: number } | null {
  if (!contact || typeof performance === "undefined" || performance.now() - contact.at > 500) return null;
  return { x: contact.x, y: contact.y };
}

/** Asks him to tap the spot `sel` (a CSS selector). */
export function companionTap(sel: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(TAP_EVENT, { detail: sel }));
}

/** For the companion's components: runs `listener` on every companionTap(). Returns a function that stops listening. */
export function onCompanionTap(listener: (sel: string) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<string>).detail);
  window.addEventListener(TAP_EVENT, handler);
  return () => window.removeEventListener(TAP_EVENT, handler);
}
