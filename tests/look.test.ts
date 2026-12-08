import { describe, expect, it } from "vitest";
import { cleanLook, contrast, DEFAULT_LOOK, editorVars, onColor, strongOn, swatchesFrom } from "../src/lib/look";
import { THEME_SCRIPT } from "../src/lib/theme";

describe("look", () => {
  it("keeps only known values", () => {
    expect(cleanLook({ from: "nope", you: "red", comp: "#ABCDEF", name: "  Pip the very long companion  ", personality: "playful", editor: "dr" })).toEqual({
      ...DEFAULT_LOOK,
      comp: "#abcdef",
      name: "Pip the very lon",
      personality: "playful",
      editor: "dr",
    });
    expect(cleanLook(null)).toEqual(DEFAULT_LOOK);
  });

  it("deepens a light companion color until buttons read", () => {
    const strong = strongOn("#f5e663", "#ffffff", "#000000");
    expect(contrast(strong, "#ffffff")).toBeGreaterThanOrEqual(4.6);
    const lifted = strongOn("#1b2a6b", "#121210", "#ffffff");
    expect(contrast(lifted, "#121210")).toBeGreaterThanOrEqual(4.6);
    expect(onColor("#f28c38")).toBe("#191816");
    expect(onColor("#1b2a6b")).toBe("#ffffff");
    expect(onColor("#7f7f7f")).toBe("#000000");
  });

  it("spreads an editor's greys over the whole scale", () => {
    const v = editorVars("lrc", "dark");
    expect(v["--ground"]).toBe("#262626");
    expect(v["--color-stone-900"]).toBe("#e4e4e4");
    expect(Object.keys(v).filter((k) => k.startsWith("--color-stone-"))).toHaveLength(11);
  });

  it("finds the colors that stand out in a photo", () => {
    const px: number[] = [];
    // Mostly near-black, a big patch of orange, a smaller patch of teal.
    for (let i = 0; i < 400; i++) px.push(10, 10, 12, 255);
    for (let i = 0; i < 300; i++) px.push(240, 140, 56, 255);
    for (let i = 0; i < 120; i++) px.push(24, 160, 150, 255);
    const out = swatchesFrom(px);
    expect(out).toHaveLength(2);
    expect(out[0]).toBe("#f08c38");
  });

  it("replays the painted colors before the page draws", () => {
    expect(THEME_SCRIPT).toContain("cc-paint");
    expect(() => new Function(THEME_SCRIPT)).not.toThrow();
  });

  it("starts everyone on the landing page in Cinema, never this browser's saved look", () => {
    const html = { style: new Map<string, string>(), dark: false };
    const storage: Record<string, string> = {
      "cc-theme": "dark",
      "cc-paint": JSON.stringify({ mode: "dark", light: { "--comp": "#0000ff" }, dark: { "--comp": "#0000ff" }, editor: null }),
    };
    const run = (pathname: string) => {
      html.style.clear();
      const document = {
        documentElement: {
          classList: { toggle: (_: string, on: boolean) => (html.dark = on) },
          style: { setProperty: (k: string, v: string) => html.style.set(k, v) },
          setAttribute: () => {},
          removeAttribute: () => {},
        },
      };
      const window = { matchMedia: () => ({ matches: false }) };
      const localStorage = { getItem: (k: string) => storage[k] ?? null };
      const sessionStorage = { getItem: () => null };
      new Function("document", "window", "localStorage", "sessionStorage", "location", THEME_SCRIPT)(document, window, localStorage, sessionStorage, { pathname });
    };
    run("/welcome");
    expect(html.style.get("--comp")).toBeUndefined();
    expect(html.dark).toBe(false);
    run("/");
    expect(html.style.get("--comp")).toBe("#0000ff");
    expect(html.dark).toBe(true);
  });
});
