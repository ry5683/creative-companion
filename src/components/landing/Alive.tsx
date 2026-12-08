"use client";

import { useEffect } from "react";
import { reduceMotion } from "@/lib/access";
import { useCompanionMode } from "@/lib/companion/store";

/**
 * What makes the landing page move besides the companion (Ryan: the rest
 * felt static). Everything here only adds data attributes and CSS custom
 * properties; the motion itself is in landing.css, transforms and opacity
 * only, so phones stay at 60fps.
 *
 * - data-reveal: rises into place the first time it scrolls into view
 *   (data-in). --d on the element staggers it.
 * - data-live: its looping detail (the scanning QR code, the drafting chip,
 *   the ticker) plays only while it's on screen (data-on).
 * - data-drift: moves a little slower or faster than the page as you
 *   scroll (--p, -1 to 1 around the middle of the screen).
 * - The steps' rail fills as you read down "How it works" (--fill), the
 *   header firms up once you scroll (data-scrolled), and the top link for
 *   the part you're in is marked (aria-current).
 *
 * With less motion (the device's setting, or the app's) none of it runs
 * and the page is simply all there. "Keep still" in the dock (the companion
 * not flying) also stills the page's loops (data-still), which is the
 * pause control for moving content (WCAG 2.2.2).
 */
export function Alive() {
  const chosen = useCompanionMode();

  useEffect(() => {
    const root = document.querySelector<HTMLElement>("[data-landing]");
    if (!root) return;
    const nav = [...root.querySelectorAll<HTMLAnchorElement>(".cc-lp-nav a")];
    const parts = nav.map((a) => document.getElementById(a.hash.slice(1))).filter((el): el is HTMLElement => !!el);
    const top = root.querySelector<HTMLElement>(".cc-lp-top");
    const scrolled = () => Math.max(window.scrollY, document.body.scrollTop);

    // The top link for the part in the middle of the screen. Kept even with less motion: it isn't motion.
    const mark = () => {
      const mid = innerHeight * 0.4;
      const at = parts.filter((el) => el.getBoundingClientRect().top <= mid).at(-1);
      for (const a of nav) {
        if (at && a.hash === `#${at.id}`) a.setAttribute("aria-current", "location");
        else a.removeAttribute("aria-current");
      }
      top?.toggleAttribute("data-scrolled", scrolled() > 8);
    };

    if (reduceMotion()) {
      let raf = 0;
      const soon = () => {
        if (!raf) raf = requestAnimationFrame(() => ((raf = 0), mark()));
      };
      mark();
      document.addEventListener("scroll", soon, { capture: true, passive: true });
      return () => {
        cancelAnimationFrame(raf);
        document.removeEventListener("scroll", soon, { capture: true });
      };
    }

    // Already on screen (a reload halfway down): shown as is, so nothing blinks out and back.
    const reveals = [...root.querySelectorAll<HTMLElement>("[data-reveal]")];
    for (const el of reveals) {
      const r = el.getBoundingClientRect();
      if (r.top < innerHeight && r.bottom > 0) el.dataset.in = "";
    }
    root.dataset.alive = "";

    const reveal = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          (e.target as HTMLElement).dataset.in = "";
          reveal.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -10% 0px", threshold: 0.08 },
    );
    reveals.filter((el) => !("in" in el.dataset)).forEach((el) => reveal.observe(el));

    const live = new IntersectionObserver((entries) => {
      for (const e of entries) (e.target as HTMLElement).toggleAttribute("data-on", e.isIntersecting);
    });
    root.querySelectorAll("[data-live]").forEach((el) => live.observe(el));

    // Drift and the rail: only what's near the screen is measured each frame.
    const drifts = [...root.querySelectorAll<HTMLElement>("[data-drift]")];
    const near = new Set<HTMLElement>();
    const watch = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const el = e.target as HTMLElement;
          if (e.isIntersecting) near.add(el);
          else near.delete(el);
        }
        soon();
      },
      { rootMargin: "20% 0px" },
    );
    drifts.forEach((el) => watch.observe(el));
    const rail = root.querySelector<HTMLElement>(".cc-lp-steps");
    if (rail) watch.observe(rail);

    let raf = 0;
    const frame = () => {
      raf = 0;
      mark();
      const h = innerHeight;
      for (const el of near) {
        const r = el.getBoundingClientRect();
        if (el === rail) {
          const fill = Math.min(1, Math.max(0, (h * 0.55 - r.top) / r.height));
          el.style.setProperty("--fill", fill.toFixed(4));
          // Each step's square on the rail lights as the fill reaches it.
          for (const dot of el.querySelectorAll<HTMLElement>(".cc-lp-rail-dot")) {
            dot.toggleAttribute("data-lit", dot.getBoundingClientRect().top <= h * 0.55);
          }
          continue;
        }
        const p = Math.min(1, Math.max(-1, (r.top + r.height / 2 - h / 2) / h));
        el.style.setProperty("--p", p.toFixed(4));
      }
    };
    function soon() {
      if (!raf) raf = requestAnimationFrame(frame);
    }
    soon();
    // Captured on the document: on phones the page scrolls inside <body> (globals.css).
    document.addEventListener("scroll", soon, { capture: true, passive: true });
    addEventListener("resize", soon);

    return () => {
      cancelAnimationFrame(raf);
      reveal.disconnect();
      live.disconnect();
      watch.disconnect();
      document.removeEventListener("scroll", soon, { capture: true });
      removeEventListener("resize", soon);
      delete root.dataset.alive;
    };
  }, []);

  // The companion kept still (Calm or Quiet): so is the page.
  useEffect(() => {
    document.querySelector("[data-landing]")?.toggleAttribute("data-still", chosen !== "lively");
  }, [chosen]);

  return null;
}
