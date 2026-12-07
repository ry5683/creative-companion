import { afterAll, beforeAll, describe, expect, it } from "vitest";

const store = new Map<string, string>();
const g = globalThis as { localStorage?: unknown; window?: unknown };

beforeAll(() => {
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
});
afterAll(() => {
  delete g.localStorage;
});

const base = { mode: "calm" as const, personality: "playful" as const, fs: "him" as const, from: "pick" as const, you: "#112233", comp: "#445566" };

describe("color mixes", () => {
  it("has 12 named presets, Cinema first, each a distinct pair of real colors", async () => {
    const { PRESET_MIXES } = await import("../src/lib/companion/themes");
    expect(PRESET_MIXES).toHaveLength(12);
    expect(PRESET_MIXES[0].name).toBe("Cinema");
    expect(new Set(PRESET_MIXES.map((m) => m.name.toLowerCase())).size).toBe(12);
    expect(new Set(PRESET_MIXES.map((m) => `${m.you}${m.comp}`)).size).toBe(12);
    for (const m of PRESET_MIXES) {
      expect(m.you).toMatch(/^#[0-9a-f]{6}$/);
      expect(m.comp).toMatch(/^#[0-9a-f]{6}$/);
      expect(m.you).not.toBe(m.comp);
    }
  });

  it("keeps your own mix with its colors, personality and behavior, and changes it in place", async () => {
    const { saveTheme, myThemes } = await import("../src/lib/companion/themes");
    g.window = globalThis;
    try {
      expect(saveTheme({ ...base, name: "Client days" })).toBeNull();
      const [mine] = myThemes();
      expect(mine).toMatchObject({ name: "Client days", mode: "calm", personality: "playful", fs: "him", you: "#112233", comp: "#445566" });
      // Editing renames it in place rather than adding a second one.
      expect(saveTheme({ ...base, id: mine.id, name: "Weddings", mode: "lively", you: "#ABCDEF" })).toBeNull();
      expect(myThemes()).toHaveLength(1);
      expect(myThemes()[0]).toMatchObject({ id: mine.id, name: "Weddings", mode: "lively", you: "#abcdef" });
    } finally {
      delete g.window;
    }
  });

  it("won't take a preset's name, a duplicate name, or a missing color", async () => {
    const { saveTheme } = await import("../src/lib/companion/themes");
    g.window = globalThis;
    try {
      expect(saveTheme({ ...base, name: "cinema" })).toMatch(/preset/);
      expect(saveTheme({ ...base, name: "  " })).toMatch(/name/);
      expect(saveTheme({ ...base, name: "Odd", comp: "red" })).toMatch(/colors/);
      saveTheme({ ...base, name: "One" });
      saveTheme({ ...base, name: "Two" });
      const { myThemes } = await import("../src/lib/companion/themes");
      const two = myThemes().find((t) => t.name === "Two")!;
      expect(saveTheme({ ...base, id: two.id, name: "one" })).toMatch(/already/);
    } finally {
      delete g.window;
    }
  });
});
