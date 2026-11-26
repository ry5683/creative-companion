"use client";

import { useSyncExternalStore } from "react";
import { applyTheme, readThemeChoice, type ThemeChoice } from "@/lib/theme";

const NEXT: Record<ThemeChoice, ThemeChoice> = { auto: "light", light: "dark", dark: "auto" };
const LABEL: Record<ThemeChoice, string> = { auto: "Auto", light: "Light", dark: "Dark" };
const CHANGED = "cc-theme-change";

/** Re-reads the choice when it changes here, and follows the Mac in Auto. */
function subscribe(onChange: () => void): () => void {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const follow = () => {
    if (readThemeChoice() === "auto") applyTheme("auto");
    onChange();
  };
  media.addEventListener("change", follow);
  window.addEventListener(CHANGED, onChange);
  return () => {
    media.removeEventListener("change", follow);
    window.removeEventListener(CHANGED, onChange);
  };
}

/** Auto (follow the Mac) → Light → Dark. Shows what is chosen now. */
export function ThemeToggle() {
  // Unknown on the server; read from this browser once the page is running.
  const choice = useSyncExternalStore<ThemeChoice | null>(subscribe, readThemeChoice, () => null);

  if (!choice) return <span className="inline-block h-9 w-[4.5rem]" aria-hidden />;
  const next = NEXT[choice];
  return (
    <button
      type="button"
      onClick={() => {
        const apply = () => {
          applyTheme(next);
          window.dispatchEvent(new Event(CHANGED));
        };
        // Light and dark crossfade instead of flipping.
        const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (!still && typeof document.startViewTransition === "function") document.startViewTransition(apply);
        else apply();
      }}
      title={`Appearance: ${LABEL[choice]}. Switch to ${LABEL[next]}.`}
      aria-label={`Appearance: ${LABEL[choice]}. Switch to ${LABEL[next]}.`}
      className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-xs font-medium text-stone-600 hover:bg-stone-100 sm:min-h-9"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
        {choice === "dark" ? (
          <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
        ) : choice === "light" ? (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" />
          </>
        ) : (
          <>
            <circle cx="12" cy="12" r="8" />
            <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" stroke="none" />
          </>
        )}
      </svg>
      {LABEL[choice]}
    </button>
  );
}
