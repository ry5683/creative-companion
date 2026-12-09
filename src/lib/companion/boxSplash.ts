/**
 * Your square's moments around a text box (see components/FieldMic.tsx).
 *
 * - leaveBar: tap a box and your square pops out of the voice bar like a
 *   bubble (a few dots burst where it sat) and the bar's copy hides.
 * - splash: it pops in right where your finger landed, then its color washes
 *   out from there to the box's edges. The box's own border (the CSS for
 *   [data-cc-box]) takes the color over as the wash fades, so there is only
 *   ever one border.
 * - drain: leaving, the border shrinks into the mic at the box's end and the
 *   mic pops.
 * - backToBar: your square pops back into the bar.
 *
 * Everything here is drawn on short-lived layers that never take a tap and
 * are gone within a second. They sit in the page and are placed relative to
 * it (inside), never with screen-fixed coordinates: on iPhone those shift
 * while the keyboard pans the page, which once left the mic floating over
 * the tabs above its box. With Less motion nothing is drawn: the
 * border just takes your color, and your square simply leaves and returns.
 */

import { AWAY_ATTR } from "./visit";

/** The pop in or out, and the wash from the fingertip to the edges, in ms. */
const POP_MS = 200;
const WASH_MS = 620;
const DRAIN_MS = 380;
/** The mic's pop as you leave: unhurried, like its pop in (CSS cc-mic-in, 420 ms). */
const MIC_POP_MS = 360;
/** The square that pops in where you tapped, in px. */
const DROP = 26;

const pop = "cubic-bezier(0.3, 1.4, 0.5, 1)";
const settle = "cubic-bezier(0.25, 0.7, 0.3, 1)";

type Point = { x: number; y: number };

/**
 * Where these layers (and the box's mic) live: the page itself. On phones the
 * page scrolls inside <body>, so they scroll with the box on their own.
 */
export function pageLayer(): HTMLElement {
  return document.body;
}

/** A point on screen, as a spot inside `host` for something absolutely positioned there. */
export function inside(host: HTMLElement, at: Point): Point {
  const r = host.getBoundingClientRect();
  return { x: at.x - r.left - host.clientLeft + host.scrollLeft, y: at.y - r.top - host.clientTop + host.scrollTop };
}

/** A layer that covers `box` (same corners) and follows it until it's removed. */
function coverBox(box: Element, className: string, ms: number): HTMLDivElement {
  const layer = document.createElement("div");
  layer.className = className;
  layer.setAttribute("aria-hidden", "true");
  layer.style.borderRadius = getComputedStyle(box).borderRadius;
  const place = () => {
    const r = box.getBoundingClientRect();
    const at = inside(pageLayer(), { x: r.left, y: r.top });
    layer.style.transform = `translate(${at.x}px, ${at.y}px)`;
    layer.style.width = `${r.width}px`;
    layer.style.height = `${r.height}px`;
  };
  pageLayer().appendChild(layer);
  place();
  let frame = requestAnimationFrame(function follow() {
    place();
    frame = requestAnimationFrame(follow);
  });
  setTimeout(() => {
    cancelAnimationFrame(frame);
    layer.remove();
  }, ms);
  return layer;
}

/** A small square in your color centered on `at` (a point on screen), for a pop. */
function dropAt(at: Point, size: number, className = "cc-box-drop"): HTMLDivElement {
  const drop = document.createElement("div");
  drop.className = className;
  drop.setAttribute("aria-hidden", "true");
  drop.style.width = drop.style.height = `${size}px`;
  pageLayer().appendChild(drop);
  const p = inside(pageLayer(), at);
  drop.style.transform = `translate(${p.x - size / 2}px, ${p.y - size / 2}px)`;
  return drop;
}

/** A bubble popping: a few dots of your color fly out from `at` and fade. */
function burst(at: Point): void {
  for (let i = 0; i < 7; i++) {
    const dot = dropAt(at, 6, "cc-box-dot");
    const angle = (i / 7) * Math.PI * 2 + 0.3;
    const reach = 20 + (i % 3) * 4;
    const from = dot.style.transform;
    dot
      .animate(
        [
          { transform: `${from} scale(1)`, opacity: 1 },
          { transform: `${from} translate(${Math.cos(angle) * reach}px, ${Math.sin(angle) * reach}px) scale(0.3)`, opacity: 0 },
        ],
        { duration: 380, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)", fill: "forwards" },
      )
      .finished.then(() => dot.remove(), () => dot.remove());
  }
}

/** Where your square sits in the bar, if the bar is on screen. */
function barSquare(): { el: Element; at: Point } | null {
  const el = document.querySelector(".cc-voice-mark .cc-voice-mark-size");
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.bottom < 0 || r.top > window.innerHeight) return null;
  return { el, at: { x: r.left + r.width / 2, y: r.top + r.height / 2 } };
}

/** Your square pops out of the bar. */
export function leaveBar(calm: boolean): void {
  if (document.documentElement.hasAttribute(AWAY_ATTR)) return;
  const home = barSquare();
  if (home && !calm) burst(home.at);
  document.documentElement.setAttribute(AWAY_ATTR, "");
}

/** Your square pops back into the bar. */
export function backToBar(calm: boolean): void {
  document.documentElement.removeAttribute(AWAY_ATTR);
  const home = barSquare();
  if (!home || calm) return;
  home.el.animate(
    [
      { transform: "scale(0)", opacity: 0 },
      { transform: "scale(1.15)", opacity: 1, offset: 0.6 },
      { transform: "scale(1)", opacity: 1 },
    ],
    { duration: 280, easing: pop },
  );
}

/** Your square pops in at `at` (a point on screen) and washes into `box`. */
export function splash(box: Element, at: Point): void {
  const r = box.getBoundingClientRect();
  const size = Math.max(14, Math.min(DROP, r.height - 10));
  const drop = dropAt(at, size);
  const from = drop.style.transform;
  drop
    .animate(
      [
        // Pops in (the first 200 ms), then melts into the wash.
        { transform: `${from} scale(0)`, opacity: 0 },
        { transform: `${from} scale(1.15)`, opacity: 1, offset: 0.22 },
        { transform: `${from} scale(1)`, opacity: 1, offset: 0.4 },
        { transform: `${from} scale(1.7)`, opacity: 0, borderRadius: "50%" },
      ],
      { duration: POP_MS + 300, easing: settle, fill: "forwards" },
    )
    .finished.then(() => drop.remove(), () => drop.remove());

  const wash = coverBox(box, "cc-box-wash", POP_MS + WASH_MS);
  const c = `${Math.round(at.x - r.left)}px ${Math.round(at.y - r.top)}px`;
  wash.animate(
    [
      { clipPath: `circle(0px at ${c})`, opacity: 1 },
      { clipPath: `circle(0px at ${c})`, opacity: 1, offset: 0.2 },
      { clipPath: `circle(110% at ${c})`, opacity: 1, offset: 0.7 },
      { clipPath: `circle(110% at ${c})`, opacity: 0 },
    ],
    { duration: POP_MS + WASH_MS, easing: settle, fill: "forwards" },
  );
}

/**
 * Leaving: the border drains into the mic, and the mic pops. `micAt` says
 * where the mic sits for a box on screen; it's asked again at each step,
 * since on iPhone the page is still moving while the keyboard closes.
 */
export function drain(box: Element, micAt: (r: DOMRect) => DOMRect): void {
  const r = box.getBoundingClientRect();
  if (r.width < 1) return;
  const mic = micAt(r);
  // The painted mic, so the one that stays and pops is the one that was there.
  const art = getComputedStyle(box).backgroundImage;
  const ring = coverBox(box, "cc-box-ring", DRAIN_MS);
  const c = `${Math.round(mic.left + mic.width / 2 - r.left)}px ${Math.round(mic.top + mic.height / 2 - r.top)}px`;
  ring.animate([{ clipPath: `circle(130% at ${c})` }, { clipPath: `circle(14px at ${c})` }], {
    duration: DRAIN_MS,
    easing: "cubic-bezier(0.5, 0, 0.6, 1)",
    fill: "forwards",
  });
  // The mic stays right where it was, on the box, while the border drains into it,
  // then pops once. It follows the box each frame: on iPhone the page is still
  // moving while the keyboard closes.
  const ghost = dropAt({ x: mic.left + mic.width / 2, y: mic.top + mic.height / 2 }, mic.width, "cc-box-mic-ghost");
  if (art && art !== "none") ghost.style.background = `${art} center / contain no-repeat`;
  // Placed with `translate`, not `transform`: its pop scales it, and a scale would also stretch a transform's offset.
  const start = inside(pageLayer(), { x: mic.left, y: mic.top });
  ghost.style.transform = "";
  ghost.style.translate = `${start.x}px ${start.y}px`;
  let spot = mic;
  let frame = requestAnimationFrame(function follow() {
    const now = box.getBoundingClientRect();
    if (box.isConnected && now.width >= 1) {
      spot = micAt(now);
      const at = inside(pageLayer(), { x: spot.left, y: spot.top });
      ghost.style.translate = `${at.x}px ${at.y}px`;
    }
    frame = requestAnimationFrame(follow);
  });
  const done = () => {
    cancelAnimationFrame(frame);
    ghost.remove();
  };
  setTimeout(() => {
    if (!box.isConnected) return done();
    ghost
      .animate(
        [
          { scale: "1", opacity: 1 },
          { scale: "1.2", opacity: 1, offset: 0.45 },
          { scale: "0", opacity: 0 },
        ],
        { duration: MIC_POP_MS, easing: "cubic-bezier(0.4, 0, 0.7, 1)", fill: "forwards" },
      )
      .finished.then(done, done);
    burst({ x: spot.left + spot.width / 2, y: spot.top + spot.height / 2 });
  }, DRAIN_MS - 60);
}

/** How long a drain takes before your square can pop back into the bar, in ms. */
export const DRAIN_TOTAL_MS = DRAIN_MS + MIC_POP_MS - 60;
