"use client";

import { useEffect, useRef } from "react";
import { reduceMotion } from "@/lib/access";
import { onPageScroll, pageScrollY } from "@/lib/pageScroll";

/** How much slower than the page the light moves, and how far it can go (a share of the screen's height). */
const PARALLAX = 0.18;
const MAX_SHIFT = 0.3;

/**
 * The soft light behind every page (the Tour look, see .cc-depth in
 * globals.css): two neutral pools and two slowly drifting orbs. It moves a
 * little slower than the page as you scroll, so the page seems to float
 * above it. With Less motion it stays put.
 */
export function DepthLight() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const place = () => {
      frame = 0;
      const el = ref.current;
      if (!el) return;
      const shift = reduceMotion() ? 0 : Math.min(pageScrollY() * PARALLAX, window.innerHeight * MAX_SHIFT);
      el.style.transform = shift ? `translate3d(0, ${(-shift).toFixed(1)}px, 0)` : "";
    };
    const off = onPageScroll(() => {
      if (!frame) frame = requestAnimationFrame(place);
    });
    place();
    return () => {
      off();
      cancelAnimationFrame(frame);
    };
  }, []);
  return (
    <div ref={ref} className="cc-depth" aria-hidden="true">
      <i />
      <i />
    </div>
  );
}
