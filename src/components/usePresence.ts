"use client";

import { useEffect, useState } from "react";

/**
 * Keeps something on screen long enough to animate out. While `show` is
 * true it is mounted; when `show` turns false it stays mounted (with
 * `leaving` true) for `exitMs`, then goes. People who turn off motion see
 * it go at once.
 */
export function usePresence(show: boolean, exitMs: number): { mounted: boolean; leaving: boolean } {
  const [rendered, setRendered] = useState(show);
  const [previous, setPrevious] = useState(show);
  if (show !== previous) {
    setPrevious(show);
    if (show) setRendered(true);
  }
  useEffect(() => {
    if (show) return;
    const still = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => setRendered(false), still ? 0 : exitMs);
    return () => clearTimeout(timer);
  }, [show, exitMs]);
  return { mounted: show || rendered, leaving: !show && rendered };
}
