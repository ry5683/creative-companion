"use client";

import { useEffect, useState } from "react";
import {
  DOCK_ICON_EVENT,
  DOCK_THEMES,
  type DockTheme,
  dockIconPath,
  dockManifestPath,
  savedDockTheme,
  saveDockTheme,
} from "@/lib/dockIcon";

/** The Dock icon in use here: the saved choice, else the Mac's current appearance. */
function useDockTheme(): [DockTheme, boolean] {
  // Light until the browser says otherwise, so the server and first render agree.
  const [theme, setTheme] = useState<DockTheme>("light");
  const [chosen, setChosen] = useState(false);
  useEffect(() => {
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => {
      const saved = savedDockTheme();
      setChosen(saved !== null);
      setTheme(saved ?? (dark.matches ? "dark" : "light"));
    };
    update();
    window.addEventListener(DOCK_ICON_EVENT, update);
    dark.addEventListener("change", update);
    return () => {
      window.removeEventListener(DOCK_ICON_EVENT, update);
      dark.removeEventListener("change", update);
    };
  }, []);
  return [theme, chosen];
}

/**
 * The page's install links (the manifest, and Safari's icon), pointing at the
 * chosen icon. React places them in the page's head.
 */
export function DockIconLinks() {
  const [theme] = useDockTheme();
  return (
    <>
      <link rel="manifest" href={dockManifestPath(theme)} />
      <link rel="apple-touch-icon" href={dockIconPath(theme, 180)} sizes="180x180" type="image/png" />
    </>
  );
}

const LABEL: Record<DockTheme, string> = { light: "Light", dark: "Dark" };

/** Light or dark, chosen before adding the app to the Dock. */
export function DockIconChoice() {
  const [theme, chosen] = useDockTheme();
  return (
    <div role="radiogroup" aria-label="Dock icon" className="flex gap-3">
      {DOCK_THEMES.map((option) => {
        const selected = option === theme;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => saveDockTheme(option)}
            className={`flex flex-col items-center gap-1.5 rounded-xl p-2 text-xs font-medium ${
              selected ? "bg-violet-50 text-violet-700 ring-2 ring-violet-600" : "text-stone-700 hover:bg-stone-100"
            }`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={dockIconPath(option, 192)} alt="" width={56} height={56} className="h-14 w-14 rounded-[13px]" />
            {LABEL[option]}
            {selected && !chosen && <span className="sr-only"> (matches your Mac right now)</span>}
          </button>
        );
      })}
    </div>
  );
}
