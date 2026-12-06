"use client";

import { useEffect } from "react";
import { FS_EVENT, readFreeSpirit } from "@/lib/companion/mood";
import { setSpirit } from "@/lib/companion/spirit";
import { useCompanionMode } from "@/lib/companion/store";

/**
 * Lets the companion pick his own colors with Free spirit on (see
 * lib/companion/spirit.ts), on every page. Quiet mode counts as off: a
 * resting companion doesn't recolor the app. Draws nothing itself.
 */
export function SpiritColors() {
  const mode = useCompanionMode();
  useEffect(() => {
    const apply = () => setSpirit(mode === "quiet" ? "off" : readFreeSpirit());
    apply();
    window.addEventListener(FS_EVENT, apply);
    window.addEventListener("storage", apply);
    return () => {
      window.removeEventListener(FS_EVENT, apply);
      window.removeEventListener("storage", apply);
    };
  }, [mode]);
  return null;
}
