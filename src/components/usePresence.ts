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

/**
 * A list whose removed items fade out instead of vanishing: each entry says
 * whether it is leaving, and leaving entries stay in place for `exitMs`.
 */
export function useLeavingList<T>(
  items: T[],
  keyOf: (item: T) => string,
  exitMs = 260,
): { item: T; key: string; leaving: boolean }[] {
  const signature = items.map(keyOf).join("\u0000");
  const [shown, setShown] = useState(() => items.map((item) => ({ item, key: keyOf(item), leaving: false })));
  const [seen, setSeen] = useState(signature);
  const [seenItems, setSeenItems] = useState(items);
  if (signature !== seen || items !== seenItems) {
    setSeen(signature);
    setSeenItems(items);
    const current = new Set(items.map(keyOf));
    const next = items.map((item) => ({ item, key: keyOf(item), leaving: false }));
    shown.forEach((entry, index) => {
      if (!current.has(entry.key)) next.splice(Math.min(index, next.length), 0, { ...entry, leaving: true });
    });
    setShown(next);
  }
  useEffect(() => {
    if (!shown.some((entry) => entry.leaving)) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => setShown((list) => list.filter((entry) => !entry.leaving)), still ? 0 : exitMs);
    return () => clearTimeout(timer);
  }, [shown, exitMs]);
  return shown;
}
