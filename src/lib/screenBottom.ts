/**
 * Keeps things pinned to the bottom of the screen (the voice bar, bottom
 * sheets) where you can see and tap them.
 *
 * position: fixed; bottom: 0 means "the bottom of the layout viewport". On
 * iPhone that isn't always the bottom of what you can see:
 *
 * - In the installed app (Home Screen), iOS 26 and 27 can size the page as if
 *   it were the whole screen while drawing it below the status bar, so the
 *   bottom ~60px are off the glass. CSS catches this one by comparing the
 *   layout height with 100svh / 100dvh (see "--cc-below-screen" in
 *   globals.css).
 * - After the keyboard closes, iOS can leave the visible area panned away
 *   from the layout viewport. window.visualViewport tells us by how much, so
 *   this file measures it and lifts the bar by that much.
 *
 * Both write into CSS variables; .cc-voice-dock and the bottom sheets read
 * them through --cc-below-screen.
 */

/** What we can read about the screen at a moment. */
export interface ScreenReading {
  /** The layout viewport's height: what bottom: 0 is measured from. */
  layoutHeight: number;
  /** window.visualViewport: the part actually on the glass. */
  viewTop: number;
  viewHeight: number;
  /** Pinch zoom. Zoomed in, the gap is the person's doing: leave it. */
  scale: number;
  /** The keyboard is (or may be) up: it covers the bottom on purpose. */
  typing: boolean;
}

/**
 * How many px of the layout viewport's bottom are off the screen, so the bar
 * can be lifted by that much. 0 whenever it can't be sure: while typing,
 * zoomed, or for gaps under a pixel.
 */
export function hiddenBelow(r: ScreenReading): number {
  if (r.typing || Math.abs(r.scale - 1) > 0.01) return 0;
  const gap = r.layoutHeight - (r.viewTop + r.viewHeight);
  // More than half the screen hidden isn't a stuck pan; it's a reading taken mid-change.
  if (gap < 1 || gap > r.layoutHeight / 2) return 0;
  return Math.round(gap);
}

/** True while a text box that brings up the keyboard has focus. */
export function keyboardMayBeUp(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable || el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true;
  if (el.tagName !== "INPUT") return false;
  const type = (el as HTMLInputElement).type;
  return !["button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"].includes(type);
}

/**
 * Watches the screen and keeps --cc-view-gap on <html> equal to hiddenBelow().
 * On phones it also undoes a stuck pan: the window itself never scrolls there
 * (<body> is the scroller, see lib/pageScroll.ts), so a window scroll left
 * over after the keyboard closes is put back to 0 (never while typing or
 * pinch-zoomed, when the pan is on purpose). Returns a stop function.
 */
export function watchScreenBottom(): () => void {
  const view = window.visualViewport;
  const root = document.documentElement;
  const phone = window.matchMedia("(max-width: 760px)");
  let frame = 0;
  let shown = -1;

  const measure = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const typing = keyboardMayBeUp();
      const zoomed = !!view && Math.abs(view.scale - 1) > 0.01;
      if (phone.matches && !typing && !zoomed && (window.scrollX !== 0 || window.scrollY !== 0)) window.scrollTo(0, 0);
      const gap = view
        ? hiddenBelow({ layoutHeight: root.clientHeight, viewTop: view.offsetTop, viewHeight: view.height, scale: view.scale, typing })
        : 0;
      if (gap === shown) return;
      shown = gap;
      root.style.setProperty("--cc-view-gap", `${gap}px`);
    });
  };

  // The keyboard closing shows up as focus leaving plus a visualViewport resize;
  // iOS sometimes settles a moment later, so look again shortly after.
  const later = () => {
    measure();
    window.setTimeout(measure, 350);
  };
  measure();
  view?.addEventListener("resize", measure);
  view?.addEventListener("scroll", measure);
  window.addEventListener("resize", measure);
  window.addEventListener("orientationchange", later);
  window.addEventListener("pageshow", later);
  document.addEventListener("focusout", later);
  document.addEventListener("visibilitychange", later);
  return () => {
    cancelAnimationFrame(frame);
    view?.removeEventListener("resize", measure);
    view?.removeEventListener("scroll", measure);
    window.removeEventListener("resize", measure);
    window.removeEventListener("orientationchange", later);
    window.removeEventListener("pageshow", later);
    document.removeEventListener("focusout", later);
    document.removeEventListener("visibilitychange", later);
    root.style.removeProperty("--cc-view-gap");
  };
}
