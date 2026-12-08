"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { companionReact, prefersReducedMotion, useShownMode } from "@/lib/companion/store";
import { closeTips, findSpot, openTip, spotlight, useTips } from "@/lib/companion/tips";
import { DIM_PAD, dimPath } from "@/lib/companion/dim";
import { pageScroller } from "@/lib/pageScroll";

/**
 * Mounted once for the whole app. Puts what the companion noticed on screen
 * in every mode; see CompanionTips below.
 */

const subscribeNothing = () => () => {};

/**
 * What every mode shares about tips:
 *
 * - The spotlight: a pulsing outline in his color right on the spot a tip
 *   is about. It lives in the page itself (absolutely placed in the
 *   document), so it scrolls with what it marks at any speed, and follows
 *   it if the layout moves.
 * - The dim: whenever a spot is lit, everything else on screen dims, so
 *   it's obvious where he's looking (tips, the tour, the voice agent's
 *   taps). It never takes clicks: you can keep working under it. The first,
 *   fully guided tour has its own dim that does (Walkthrough.tsx).
 * - Calm and Quiet: something new plays the flag in the bar (Quiet shows a
 *   red dot instead), lights the spot for a few seconds, and leaves the
 *   rest to the in-page card.
 */
export function CompanionTips() {
  const mounted = useSyncExternalStore(subscribeNothing, () => true, () => false);
  const shown = useShownMode();
  const tips = useTips();
  const open = openTip(tips);
  const box = useRef<HTMLDivElement>(null);
  const dim = useRef<HTMLDivElement>(null);

  // Calm and Quiet: the flag, a moment of spotlight, then the card has it.
  const openKey = open?.key ?? null;
  useEffect(() => {
    if (openKey === null || shown === null || shown === "lively") return;
    const now = openTip();
    // A tour stop says itself (Walkthrough.tsx) and stays until answered.
    if (!now || now.tip.stay) return;
    if (shown === "calm" && now.auto) companionReact("flag");
    if (now.tip.at) spotlight(now.tip.at, 7000);
    const timer = setTimeout(() => closeTips(), 7000);
    return () => clearTimeout(timer);
  }, [openKey, shown]);

  // Lively lights the open tip's spot, and every mode a tour stop's; any mode lights a spot asked for a moment.
  const lit = (shown === "lively" || open?.tip.stay) && open?.tip.at ? open.tip.at : null;
  const target = lit ?? tips.spot?.sel ?? null;
  const until = lit ? Infinity : tips.spot?.until ?? 0;

  useEffect(() => {
    const o = box.current;
    if (!o) return;
    const d = dim.current;
    if (!target) {
      o.removeAttribute("data-on");
      d?.removeAttribute("data-on");
      document.querySelectorAll("[data-tip-mark][data-hot]").forEach((m) => m.removeAttribute("data-hot"));
      return;
    }
    const still = prefersReducedMotion();
    let raf = 0;
    let lit: Element | null = null;
    let was = o.dataset.sel;
    /** The dim's hole as last cut, so it's only cut again when the spot moves. */
    let cut = "";
    const place = () => {
      raf = 0;
      const live = Date.now() < until;
      const el = live ? findSpot(target) : null;
      if (lit && lit !== el) lit.removeAttribute("data-hot");
      if (!el) {
        o.removeAttribute("data-on");
        d?.removeAttribute("data-on");
        o.dataset.sel = "";
        // Gone for a moment (a draft being rewritten): keep looking while it's lit.
        if (live) raf = requestAnimationFrame(place);
        return;
      }
      lit = el;
      const mark = el.hasAttribute("data-tip-mark");
      if (mark) el.setAttribute("data-hot", "");
      const r = el.getBoundingClientRect();
      const pad = mark ? 5 : 7;
      if (was !== target && o.hasAttribute("data-on") && !still) {
        // Moving from one spot to the next: it glides over.
        o.setAttribute("data-glide", "");
        d?.setAttribute("data-glide", "");
        setTimeout(() => {
          o.removeAttribute("data-glide");
          d?.removeAttribute("data-glide");
        }, 320);
      }
      was = o.dataset.sel = target;
      // In page coordinates, so it scrolls with what it marks (the page is <body> on phones, the window on computers).
      const page = pageScroller();
      o.style.transform = `translate(${(r.left + page.scrollLeft - pad).toFixed(1)}px,${(r.top + page.scrollTop - pad).toFixed(1)}px)`;
      o.style.width = `${(r.width + pad * 2).toFixed(1)}px`;
      o.style.height = `${(r.height + pad * 2).toFixed(1)}px`;
      o.style.borderRadius = mark ? "9px" : "20px";
      o.setAttribute("data-on", "");
      if (d) {
        const hole = { x: r.left - DIM_PAD, y: r.top - DIM_PAD, w: r.width + DIM_PAD * 2, h: r.height + DIM_PAD * 2 };
        const path = dimPath(innerWidth, innerHeight, hole);
        if (path !== cut) d.style.clipPath = cut = path;
        d.setAttribute("data-on", "");
      }
      // Layout can move under it (a card opening, fonts loading), so it keeps checking.
      raf = requestAnimationFrame(place);
    };
    place();
    return () => {
      cancelAnimationFrame(raf);
      lit?.removeAttribute("data-hot");
      d?.removeAttribute("data-on");
    };
  }, [target, until]);

  if (!mounted) return null;
  return createPortal(
    <>
      <div ref={dim} aria-hidden className="cc-spot-dim" />
      <div ref={box} aria-hidden className="cc-spot" />
    </>,
    document.body,
  );
}
