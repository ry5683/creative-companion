"use client";

import { useEffect } from "react";
import { paint } from "@/lib/look";

/**
 * Keeps the page painted with your look (lib/look): once React has started,
 * when the device switches between light and dark (for Match device), and
 * when another tab changes your settings.
 */
export function LookPainter() {
  useEffect(() => {
    paint();
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const again = () => paint();
    media.addEventListener("change", again);
    window.addEventListener("storage", again);
    return () => {
      media.removeEventListener("change", again);
      window.removeEventListener("storage", again);
    };
  }, []);
  return null;
}
