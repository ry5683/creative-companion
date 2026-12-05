import { describe, expect, it } from "vitest";
import { justKind, moodTint, wordsFeel, hexToRgb, rgbToHex } from "../src/lib/companion/mood";
import { quirkPose, QUIRK } from "../src/lib/companion/pet";
import { BUILT, canDraw, geoD, geoEyes, geoOf, likeOf, shapeKey, shapeSvg, textFits } from "../src/lib/companion/shapes";
import { cleanShape, partSvg } from "../src/lib/companion/shapes/parts";
import { paradeAsk, shapeAsk } from "../src/lib/companion/store";
import { MockProvider } from "../src/lib/ai/mock";
import { drawShape } from "../src/lib/shapeDraw";

const colors = { body: "url(#C)", sheen: "url(#H)", comp: "#17a398", you: "#f28c38", ink: "#191816", ground: "#f4f1ea" };

describe("his shapes", () => {
  it("has the hand-drawn ones, the library and 21 geometric bodies", () => {
    expect(BUILT.length).toBeGreaterThanOrEqual(290);
    expect(BUILT.slice(0, 3)).toEqual(["cat", "dog", "cup"]);
    expect(BUILT.filter((k) => geoOf(k))).toHaveLength(21);
    expect(new Set(BUILT).size).toBe(BUILT.length);
  });

  it("draws every built-in shape without throwing, and nothing at m = 0", () => {
    for (const k of BUILT) {
      const s = shapeSvg(k, 1, 1.3, colors);
      if (!geoOf(k)) expect(s.back + s.front, k).not.toBe("");
      expect(s.back + s.front).not.toMatch(/NaN|undefined/);
    }
    expect(shapeSvg("cat", 0, 1, colors)).toEqual({ back: "", front: "" });
  });

  it("finds the shape you mean: exact names first, then words, else the noun itself", () => {
    expect(shapeKey("a tulip")).toBe("tulip");
    expect(shapeKey("kittens")).toBe("cat");
    expect(shapeKey("octagon")).toBe("octagon");
    expect(shapeKey("kite")).toBe("kite");
    expect(shapeKey("kite shape")).toBe("kiteshape");
    expect(shapeKey("a Giraffe!")).toBe("giraffe");
    expect(shapeKey("an Accordion!")).toBe("accordion");
    expect(canDraw("accordion")).toBe(false);
  });

  it("matches only the things he loves when you're just chatting", () => {
    expect(likeOf("my cat Comet", false)).toBe("cat");
    expect(likeOf("what time is it", false)).toBeNull();
  });

  it("reads a draft for fits, skipping everyday words", () => {
    expect(textFits("Latte art and a croissant at the café")).toEqual(expect.arrayContaining(["croissant"]));
    expect(textFits("You can watch the key moments")).toEqual([]);
  });

  it("morphs his body and keeps his eyes inside it", () => {
    const d = geoD("triangle", 1, 26, 26, 26, 26);
    expect(d.startsWith("M")).toBe(true);
    expect(d.endsWith("Z")).toBe(true);
    // The rounded square at m = 0 reaches the box corner diagonal; a circle doesn't.
    const [ex, ey, sp] = geoEyes("kite", 1, 26, 26, 26, 26, 30, 22, 7.3, 52);
    expect(ex).toBeGreaterThan(10);
    expect(ey).toBeLessThan(26);
    expect(sp).toBeLessThanOrEqual(7.3);
  });
});

describe("shapes Claude draws", () => {
  it("keeps only safe parts and rebuilds them", () => {
    const shape = cleanShape({
      back: [
        { t: "circle", cx: 10, cy: 10, r: 5, fill: "you" },
        { t: "path", d: "M0 0 L10 10 Z", fill: "url(javascript:alert(1))" },
        { t: "path", d: "M0 0 <script>", fill: "ink" },
        { t: "rect", x: 0, y: 0, w: 999, h: 5 },
      ],
      front: [{ t: "poly", pts: [0, 0, 10, 0, 5, 8], fill: "#ABCDEF", stroke: "ink", sw: 40 }],
      say: "Moo<b>!",
    });
    expect(shape?.back).toHaveLength(2);
    expect(shape?.back[1]).toMatchObject({ t: "path", fill: "body" });
    expect(shape?.say).toBe("Moob!");
    const svg = partSvg(shape!.front[0], { body: "B", you: "Y", ink: "K", light: "L" });
    expect(svg).toContain('fill="#abcdef"');
    expect(svg).toContain('stroke-width="8"');
    expect(cleanShape({ back: [{ t: "circle", cx: 1, cy: 1, r: 1 }] })).toBeNull();
  });

  it("asks the provider and returns a checked costume (offline stand-in)", async () => {
    const result = await drawShape("a Giraffe", { provider: new MockProvider() });
    expect(result.name).toBe("giraffe");
    expect(result.shape?.back.length).toBeGreaterThan(0);
  });
});

describe("asking him", () => {
  it("hears 'turn into…' but not 'be quiet'", () => {
    expect(shapeAsk("turn into a giraffe")).toBe("giraffe");
    expect(shapeAsk("Can you become a whale?")).toBe("whale");
    expect(shapeAsk("be a cactus")).toBe("cactus");
    expect(shapeAsk("be quiet")).toBeNull();
    expect(shapeAsk("approve the carousel")).toBeNull();
  });

  it("hears 'show me your shapes'", () => {
    expect(paradeAsk("show me your shapes")).toEqual({ all: false });
    expect(paradeAsk("show me all your shapes!")).toEqual({ all: true });
    expect(paradeAsk("show me the blog")).toBeNull();
  });
});

describe("his mood", () => {
  it("tells kind words from harsh ones", () => {
    expect(wordsFeel("thanks!")).toBe("pos");
    expect(wordsFeel("ugh, that's wrong")).toBe("neg");
    expect(wordsFeel("approve it")).toBeNull();
    expect(justKind("Thanks so much!")).toBe(true);
    expect(justKind("great, approve it")).toBe(false);
  });

  it("tints his color: richer when happy, grayer when sad", () => {
    const base = hexToRgb("#17a398")!;
    expect(rgbToHex(moodTint(base, 0, 1))).toBe("#17a398");
    const sat = (c: number[]) => Math.max(...c) - Math.min(...c);
    expect(sat(moodTint(base, 1, 1))).toBeGreaterThan(sat(base));
    expect(sat(moodTint(base, -1, 1))).toBeLessThan(sat(base) * 0.5);
  });
});

describe("his quirks", () => {
  it("each plays out and ends", () => {
    for (const st of Object.keys(QUIRK) as (keyof typeof QUIRK)[]) {
      const d = QUIRK[st]!;
      expect(quirkPose(st, d / 2, 1).ended, st).toBe(false);
      expect(quirkPose(st, d + 0.01, 1).ended, st).toBe(true);
    }
  });

  it("closes his eyes mid-yawn and opens his mouth", () => {
    const p = quirkPose("yawn", 1.2, 1);
    expect(p.eyes).toBe("closed");
    expect(p.mouth).toBeGreaterThan(0.9);
  });
});
