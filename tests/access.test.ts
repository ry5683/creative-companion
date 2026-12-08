import { describe, expect, it } from "vitest";
import { ACCESS_SCRIPT, BUBBLE_SCALE, cleanAccess, DEFAULT_ACCESS, TEXT_MAX, TEXT_MIN } from "@/lib/access";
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
