import { describe, expect, it } from "vitest";
import { ACCESS_SCRIPT, BUBBLE_SCALE, cleanAccess, DEFAULT_ACCESS, PAINTED, TEXT_MAX, TEXT_MIN } from "@/lib/access";
import { speakable } from "@/components/companion/ReadAloud";
import { PREF_KEYS as SERVER_KEYS } from "@/lib/prefs";
import { PREF_KEYS as BROWSER_KEYS } from "@/lib/prefsSync";
import { THEME_SCRIPT } from "@/lib/theme";

describe("accessibility settings", () => {
  it("start from the defaults when nothing is stored", () => {
    expect(cleanAccess(null)).toEqual(DEFAULT_ACCESS);
    expect(cleanAccess("nonsense")).toEqual(DEFAULT_ACCESS);
  });

  it("keep the text size within its range", () => {
    expect(cleanAccess({ textSize: 9 }).textSize).toBe(TEXT_MAX);
    expect(cleanAccess({ textSize: 0.1 }).textSize).toBe(TEXT_MIN);
    expect(cleanAccess({ textSize: "big" }).textSize).toBe(1);
    expect(cleanAccess({ textSize: 1.25 }).textSize).toBe(1.25);
  });

  it("only take the choices that exist", () => {
    expect(cleanAccess({ readAloud: "yes", motion: "none", bubbles: "forever" })).toEqual(DEFAULT_ACCESS);
    expect(cleanAccess({ readAloud: true, motion: "less", bubbles: "longest" })).toMatchObject({ readAloud: true, motion: "less", bubbles: "longest" });
    expect(BUBBLE_SCALE.longest).toBe(3);
  });

  it("take the newer choices only as they exist, and keep the one-letter keys on unless turned off", () => {
    const junk = { contrast: "max", colors: "rainbow", font: "comic", spacing: 3, targets: "huge", focus: true, videos: "never", keys: "no" };
    expect(cleanAccess(junk)).toEqual(DEFAULT_ACCESS);
    expect(cleanAccess({ keys: false }).keys).toBe(false);
    const all = { contrast: "more", colors: "safe", font: "easy", spacing: "roomy", targets: "big", focus: "bold", videos: "tap" };
    expect(cleanAccess(all)).toMatchObject(all);
  });

  it("paint every drawn setting on the page before it shows, from the theme script", () => {
    const html = { attrs: {} as Record<string, string>, style: {} as Record<string, string> };
    const r = { setAttribute: (k: string, v: string) => (html.attrs[k] = v), style: { setProperty: (k: string, v: string) => (html.style[k] = v) } };
    const localStorage = { getItem: () => JSON.stringify({ ...PAINTED, textSize: 1.2 }) };
    new Function("r", "localStorage", ACCESS_SCRIPT)(r, localStorage);
    for (const [key, value] of Object.entries(PAINTED)) expect(html.attrs[`data-${key}`]).toBe(value);
    expect(html.style["--ts"]).toBe("1.2");
  });

  it("are synced with the account like the other settings", () => {
    expect(SERVER_KEYS).toEqual(BROWSER_KEYS);
    expect(BROWSER_KEYS).toContain("cc-access");
    expect(BROWSER_KEYS).toContain("cc-setup");
  });

  it("paint before the page does, from the theme script", () => {
    expect(THEME_SCRIPT).toContain(ACCESS_SCRIPT);
    // The script is valid JavaScript.
    expect(() => new Function(THEME_SCRIPT)).not.toThrow();
  });
});

describe("reading aloud", () => {
  it("speaks his words cleanly, one sentence after another", () => {
    expect(speakable("Next one:", "“Fix” this typo", "")).toBe("Next one: Fix this typo.");
    expect(speakable(undefined, "Saved. I'll remember that.")).toBe("Saved. I'll remember that.");
  });
});
