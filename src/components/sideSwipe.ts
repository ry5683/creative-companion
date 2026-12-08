"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * How the Settings strip (SideSections) moves sideways.
 *
 * It used to be a native scroll-snap strip. A hard flick on a phone flew
 * past four or five sections before it stopped, and it could come to rest
 * a little off. So the browser no longer scrolls it at all
 * (overflow-x: hidden, touch-action: pan-y in globals.css), and this file
 * moves it instead:
 *
 * - A finger drags the section along with it. Let go past a fifth of the
 *   width, or with a quick flick, and it slides to the next or previous
 *   section, never further. Otherwise it slides back.
 * - A trackpad's sideways swipe moves one section, then waits for that
 *   swipe (and its coasting afterwards) to end before another counts.
 * - Every slide ends exactly on a section's edge.
 *
 * Up and down is left to the page: as soon as a finger moves more up than
 * sideways, this lets go. A mouse never drags (it selects text instead).
 * Sliders, and anything inside a section that scrolls sideways on its
 * own, keep their own swipes.
 */

/** How long a slide to the next section takes, in ms. Longer jumps (a tab a few along) take a little longer. */
const SLIDE_MS = 380;
/** How far a finger must move, in px, before we decide whether it's going sideways or up and down. */
const DECIDE_PX = 8;
/** Let go past this share of the width and it moves on. */
const PAST_SHARE = 0.2;
/** Or flick faster than this, in px per ms, past MIN_FLICK_PX. */
const FLICK_SPEED = 0.35;
const MIN_FLICK_PX = 16;
/** Past the first or last section the strip only gives a little, like a rubber band. */
const EDGE_GIVE = 0.3;
/** Trackpads: sideways travel that counts as a swipe, and the quiet gap that ends one. */
const WHEEL_PX = 30;
const WHEEL_QUIET_MS = 220;

/** The running slide on each strip, so a new one (or a finger) can stop it. */
const running = new WeakMap<HTMLElement, number>();

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

function stopGlide(el: HTMLElement) {
  const frame = running.get(el);
  if (frame !== undefined) cancelAnimationFrame(frame);
  running.delete(el);
}

/**
 * Slides the strip so section `index` fills it, ending exactly on its edge.
 * `jump` moves there at once (Less motion, or on arrival).
 * While it slides, the strip carries data-moving, so nothing else decides
 * which section is showing until it's there.
 */
export function glideStripTo(el: HTMLElement, index: number, jump = false) {
  stopGlide(el);
  const to = index * el.clientWidth;
  const from = el.scrollLeft;
  if (jump || Math.abs(to - from) < 1) {
    el.scrollLeft = to;
    delete el.dataset.moving;
    return;
  }
  const sections = Math.abs(to - from) / Math.max(1, el.clientWidth);
  const ms = Math.min(SLIDE_MS + 60 * Math.max(0, sections - 1), 620);
  const start = performance.now();
  el.dataset.moving = "slide";
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / ms);
    el.scrollLeft = from + (to - from) * easeOut(t);
    if (t < 1) {
      running.set(el, requestAnimationFrame(step));
      return;
    }
    running.delete(el);
    // Lined up to the pixel, even if the width rounded along the way.
    el.scrollLeft = index * el.clientWidth;
    delete el.dataset.moving;
    // Let the strip check where it came to rest.
    el.dispatchEvent(new Event("scrollend"));
  };
  running.set(el, requestAnimationFrame(step));
}

/** A slider, a text box, or something inside the section that scrolls sideways by itself: its own swipe wins. */
function ownSwipe(target: EventTarget | null, strip: HTMLElement): boolean {
  let node = target instanceof Element ? target : null;
  if (node?.closest('input[type="range"], textarea, [data-own-swipe]')) return true;
  while (node && node !== strip) {
    if (node instanceof HTMLElement && node.scrollWidth > node.clientWidth + 1) {
      const x = getComputedStyle(node).overflowX;
      if (x === "auto" || x === "scroll") return true;
    }
    node = node.parentElement;
  }
  return false;
}

/**
 * Wires the finger and trackpad swipes onto the strip. `activeRef` is the
 * section showing (or being slid to); `show(i)` moves to section i the same
 * way a tab press does.
 */
export function useOneSwipe(track: RefObject<HTMLDivElement | null>, activeRef: RefObject<number>, show: (i: number) => void) {
  // The latest show(), without re-wiring the listeners each time it changes.
  const showRef = useRef(show);
  useEffect(() => {
    showRef.current = show;
  }, [show]);

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const last = () => el.children.length - 1;

    // ---- A finger (or a pen) on the strip ----
    let drag: { id: number; x0: number; y0: number; left0: number; from: number; way: "side" | "page" | null; lastX: number; lastT: number; speed: number } | null = null;
    let eatClick = false;

    const down = (e: PointerEvent) => {
      if (e.pointerType === "mouse" || !e.isPrimary || ownSwipe(e.target, el)) return;
      // Caught mid-slide: hold it where it is, and count from the section it was going to.
      stopGlide(el);
      drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, left0: el.scrollLeft, from: activeRef.current, way: null, lastX: e.clientX, lastT: e.timeStamp, speed: 0 };
    };

    const move = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id || drag.way === "page") return;
      const dx = e.clientX - drag.x0;
      const dy = e.clientY - drag.y0;
      if (!drag.way) {
        if (Math.hypot(dx, dy) < DECIDE_PX) return;
        drag.way = Math.abs(dx) > Math.abs(dy) ? "side" : "page";
        if (drag.way === "page") return;
        el.dataset.moving = "finger";
        el.setPointerCapture?.(e.pointerId);
      }
      // How fast the finger is going, smoothed a little.
      const dt = Math.max(1, e.timeStamp - drag.lastT);
      drag.speed = 0.6 * ((e.clientX - drag.lastX) / dt) + 0.4 * drag.speed;
      drag.lastX = e.clientX;
      drag.lastT = e.timeStamp;
      // Follows the finger, but never more than one section away from where it started.
      const w = el.clientWidth;
      const lo = Math.max(0, drag.from - 1) * w;
      const hi = Math.min(last(), drag.from + 1) * w;
      let left = drag.left0 - dx;
      if (left < lo) left = lo - (lo - left) * EDGE_GIVE;
      if (left > hi) left = hi + (left - hi) * EDGE_GIVE;
      el.scrollLeft = left;
    };

    const up = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      const was = drag;
      drag = null;
      if (was.way !== "side") return;
      // A drag isn't a tap: don't let it press whatever the finger lifted over.
      eatClick = true;
      setTimeout(() => (eatClick = false), 400);
      const dx = e.type === "pointercancel" ? 0 : e.clientX - was.x0;
      const flick = Math.abs(dx) > MIN_FLICK_PX && Math.abs(was.speed) > FLICK_SPEED && Math.sign(was.speed) === Math.sign(dx);
      const far = Math.abs(dx) > el.clientWidth * PAST_SHARE;
      const step = far || flick ? -Math.sign(dx) : 0;
      const to = Math.min(Math.max(was.from + step, 0), last());
      delete el.dataset.moving;
      if (to !== activeRef.current) showRef.current(to);
      else glideStripTo(el, to);
    };

    const click = (e: MouseEvent) => {
      if (!eatClick) return;
      eatClick = false;
      e.preventDefault();
      e.stopPropagation();
    };

    // ---- A trackpad's sideways swipe ----
    let wheelSum = 0;
    let wheelLocked = false;
    let wheelLast = 0;
    let wheelLockedAt = 0;
    let wheelQuiet: ReturnType<typeof setTimeout> | undefined;
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || ownSwipe(e.target, el)) return;
      // Ours: the browser mustn't also treat it as Back or Forward.
      e.preventDefault();
      clearTimeout(wheelQuiet);
      wheelQuiet = setTimeout(() => {
        wheelLocked = false;
        wheelSum = 0;
      }, WHEEL_QUIET_MS);
      const size = Math.abs(e.deltaX);
      // A trackpad keeps sending a fading glide after a swipe; a fresh, stronger push is a new swipe.
      // (Only once the first swipe has had time to start fading, so its own speeding up never counts twice.)
      if (wheelLocked && e.timeStamp - wheelLockedAt > 300 && size > Math.max(12, wheelLast * 2)) wheelLocked = false;
      wheelLast = size;
      if (wheelLocked) return;
      wheelSum += e.deltaX;
      if (Math.abs(wheelSum) < WHEEL_PX) return;
      const to = Math.min(Math.max(activeRef.current + Math.sign(wheelSum), 0), last());
      wheelSum = 0;
      wheelLocked = true;
      wheelLockedAt = e.timeStamp;
      if (to !== activeRef.current) showRef.current(to);
    };

    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("click", click, true);
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      stopGlide(el);
      clearTimeout(wheelQuiet);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("click", click, true);
      el.removeEventListener("wheel", wheel);
    };
  }, [track, activeRef]);
}
