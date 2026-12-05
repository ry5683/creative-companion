/**
 * The Dock icon people choose before installing the app: light or dark.
 * Shared by the routes that draw the icons and manifests and by the page,
 * which points its install links at the chosen one.
 *
 * An installed web app keeps the icon it was installed with, so the choice
 * only counts when someone adds the app to the Dock (again).
 */

import { CINEMA, CREAM, INK } from "./mark";

export type DockTheme = "light" | "dark";

export const DOCK_THEMES: readonly DockTheme[] = ["light", "dark"];

/**
 * The mark on its ground. Dark is the main icon: ink ground, the Cinema pair
 * and a cream idea. Light is cream with an ink idea.
 */
export const DOCK_COLORS: Record<DockTheme, { ground: string; you: string; companion: string; idea: string }> = {
  light: { ground: "#f4f1ea", you: CINEMA.you, companion: CINEMA.companion, idea: INK },
  dark: { ground: INK, you: CINEMA.you, companion: CINEMA.companion, idea: CREAM },
};

/** 180 for Safari, 192 and 512 for the manifest. */
export const DOCK_ICON_SIZES = [180, 192, 512] as const;

export const dockThemeOf = (value: string | null | undefined): DockTheme | null =>
  value === "light" || value === "dark" ? value : null;

export const dockIconPath = (theme: DockTheme, size: number) => `/dock-icon/${theme}/${size}`;
export const dockManifestPath = (theme: DockTheme) => `/app-manifest/${theme}`;

/** Kept in this browser only: it matters at install time, on this computer. */
export const DOCK_ICON_KEY = "cc-dock-icon";
/** Fired when the choice changes, so the page's install links follow. */
export const DOCK_ICON_EVENT = "cc-dock-icon-change";

/** The saved choice, or null when there is none (then the dark icon is used). */
export function savedDockTheme(): DockTheme | null {
  try {
    return dockThemeOf(localStorage.getItem(DOCK_ICON_KEY));
  } catch {
    return null;
  }
}

export function saveDockTheme(theme: DockTheme): void {
  try {
    localStorage.setItem(DOCK_ICON_KEY, theme);
  } catch {
    // Private windows may refuse; the choice still applies until the page closes.
  }
  window.dispatchEvent(new CustomEvent(DOCK_ICON_EVENT, { detail: theme }));
}
