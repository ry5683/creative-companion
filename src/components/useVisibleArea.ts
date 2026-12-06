"use client";

import { useEffect, useState, type CSSProperties } from "react";

/**
 * The part of the screen you can actually see, for pop-ups with a text box.
 *
 * On phones the keyboard slides over the page without making it shorter, so
 * a sheet pinned to the bottom of the screen ends up hidden under the
 * keyboard. While `active`, this returns a style that pins the pop-up's
 * backdrop to the visible area instead (above the keyboard, and following
 * along if the browser scrolls). Returns nothing on browsers without
 * window.visualViewport, where the usual full-screen layout is used.
 */
export function useVisibleArea(active: boolean): CSSProperties | undefined {
  const [area, setArea] = useState<{ top: number; height: number } | null>(null);

  useEffect(() => {
    const view = window.visualViewport;
    if (!active || !view) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setArea({ top: view.offsetTop, height: view.height }));
    };
    measure();
    view.addEventListener("resize", measure);
    view.addEventListener("scroll", measure);
    return () => {
      cancelAnimationFrame(frame);
      view.removeEventListener("resize", measure);
      view.removeEventListener("scroll", measure);
      setArea(null);
    };
  }, [active]);

  return area ? { top: area.top, height: area.height, bottom: "auto" } : undefined;
}
