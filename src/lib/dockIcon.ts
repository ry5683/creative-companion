/**
 * The Dock icon people choose before installing the app: light or dark.
 * Shared by the routes that draw the icons and manifests and by the page,
 * which points its install links at the chosen one.
 *
 * An installed web app keeps the icon it was installed with, so the choice
 * only counts when someone adds the app to the Dock (again).
 */

export type DockTheme = "light" | "dark";

export const DOCK_THEMES: readonly DockTheme[] = ["light", "dark"];

/** The mark on its ground, as the brand guide sets it: mark-on-light and mark-on-dark. */
export const DOCK_COLOURS: Record<DockTheme, { ground: string; you: string; companion: string }> = {
  light: { ground: "#f7f7f5", you: "#141414", companion: "#4f5fd6" },
  dark: { ground: "#121212", you: "#f4f4f2", companion: "#a7b4ff" },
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

/** The saved choice, or null when there is none (then the Mac's appearance decides). */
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
