"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { LOOK_KEY, paint } from "@/lib/look";
import { THEME_KEY } from "@/lib/theme";

const WATCHED = [LOOK_KEY, THEME_KEY];

/**
 * Keeps the page painted with your look (lib/look): once React has started,
 * when the device switches between light and dark (for Match device), and
 * when another tab changes your settings. Again on each new page: the
 * landing page shows Cinema to everyone, and your own look comes back when
 * you leave it (lib/look paint()).
 */
export function LookPainter() {
  const pathname = usePathname();
  useEffect(() => {
    paint();
  }, [pathname]);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const again = () => paint();
    // Only your settings: paint() writes its own replay copy, and repainting on that would bounce between tabs.
    const changed = (e: StorageEvent) => {
      if (e.key === null || WATCHED.includes(e.key)) paint();
    };
    media.addEventListener("change", again);
    window.addEventListener("storage", changed);
    return () => {
      media.removeEventListener("change", again);
      window.removeEventListener("storage", changed);
    };
  }, []);
  return null;
}
