import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { LAUNCH_SIZES, launchImages } from "@/lib/launchScreens";
import { isStaleBuildError, reloadForNewVersion, STALE_RELOAD_GAP_MS } from "@/lib/staleBuild";
import { FIRST_PAINT_CSS } from "@/lib/theme";

/*
 * Ryan (Dec 8): the installed app went bright white and stopped for a moment.
 * Loads must paint the app's ground, iOS needs launch pictures, and an update
 * landing while the app is open must not leave a blank page.
 */
describe("no white flash", () => {
  it("paints the ground before the stylesheet, light and dark", () => {
    expect(FIRST_PAINT_CSS).toMatch(/html\{background-color:var\(--ground,#fafaf9\)/);
    expect(FIRST_PAINT_CSS).toMatch(/html\.dark\{background-color:var\(--ground,#0c0c0d\)/);
    const layout = readFileSync(join(__dirname, "../src/app/layout.tsx"), "utf8");
    expect(layout).toMatch(/FIRST_PAINT_CSS/);
    expect(layout).toMatch(/startupImage: launchImages\(\)/);
  });

  it("has a launch picture for every listed screen, in both themes", () => {
    const images = launchImages();
    for (const { url, media } of images) {
      const size = /\/launch\/(?:light|dark)\/(\d+x\d+)\?/.exec(url)![1];
      expect(LAUNCH_SIZES.has(size)).toBe(true);
      expect(media).toMatch(/prefers-color-scheme: (light|dark)/);
    }
    // iPhone 16 Pro (402 x 874 at 3x), dark.
    expect(images.some((i) => i.url.startsWith("/launch/dark/1206x2622") && /\(prefers-color-scheme: dark\)/.test(i.media))).toBe(true);
    // An iPad on its side.
    expect(LAUNCH_SIZES.has("2388x1668")).toBe(true);
  });

  it("keeps the old screen during full page loads", () => {
    const css = readFileSync(join(__dirname, "../src/app/globals.css"), "utf8");
    expect(css).toMatch(/@view-transition\s*\{\s*navigation: auto;/);
  });

  it("spots errors that only mean the app was updated", () => {
    expect(isStaleBuildError(Object.assign(new Error("Loading chunk 123 failed."), { name: "ChunkLoadError" }))).toBe(true);
    expect(isStaleBuildError(new TypeError("Failed to fetch dynamically imported module: https://x/_next/a.js"))).toBe(true);
    expect(isStaleBuildError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isStaleBuildError(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(isStaleBuildError("nope")).toBe(false);
  });

  it("reloads for a new version at most once a minute", () => {
    const reload = vi.fn();
    vi.stubGlobal("window", { location: { reload } });
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(reloadForNewVersion(1_000_000, storage)).toBe(true);
    expect(reloadForNewVersion(1_000_000 + 5_000, storage)).toBe(false);
    expect(reloadForNewVersion(1_000_000 + STALE_RELOAD_GAP_MS, storage)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });
});
