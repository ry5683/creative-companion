import { describe, expect, it } from "vitest";
import { eyesSvg, lookFor, type EyeKind } from "../src/lib/companion/eyes";
import type { Feelings } from "../src/lib/companion/feelings";

const calm: Feelings = { grumpy: 0, hurt: 0, fond: 0, proud: 0, playful: 0 };
const feeling = (more: Partial<Feelings>) => ({ ...calm, ...more });

describe("his eyes and brows", () => {
  it("rests with plain eyes and no brows", () => {
    expect(lookFor({ state: "rest", feelings: calm })).toMatchObject({ eyes: "open", brows: null });
  });

  it("never shows brows for everyday good moods", () => {
    for (const look of [
      lookFor({ state: "rest", expression: "happy" }),
      lookFor({ state: "rest", expression: "curious" }),
      lookFor({ state: "rest", feelings: feeling({ fond: 0.9 }) }),
      lookFor({ state: "rest", feelings: feeling({ proud: 0.9 }) }),
      lookFor({ state: "joy", happy: true }),
      lookFor({ state: "adore" }),
      lookFor({ state: "rest", mood: 0.8 }),
      lookFor({ state: "flag", surprised: true }),
    ])
      expect(look.brows).toBeNull();
  });

  it("brings brows out for anger, real sadness and confusion", () => {
    expect(lookFor({ state: "angry" }).brows).toBe("angry");
    expect(lookFor({ state: "rest", expression: "sad" }).brows).toBe("worried");
    expect(lookFor({ state: "rest", expression: "confused" }).brows).toBe("confused");
    expect(lookFor({ state: "rest", feelings: feeling({ grumpy: 0.7 }) }).brows).toBe("angry");
  });

  it("lets mild feelings show in the eyes alone", () => {
    expect(lookFor({ state: "rest", feelings: feeling({ grumpy: 0.4 }) })).toMatchObject({ eyes: "grumpy", brows: null });
    expect(lookFor({ state: "rest", feelings: feeling({ hurt: 0.4 }) })).toMatchObject({ eyes: "sad", brows: null });
    expect(lookFor({ state: "rest", mood: -0.5 })).toMatchObject({ eyes: "sad", brows: null });
  });

  it("cries when he's really hurt", () => {
    expect(lookFor({ state: "rest", feelings: feeling({ hurt: 0.8 }) }).eyes).toBe("crying");
    expect(lookFor({ state: "rest", expression: "sad", feelings: feeling({ hurt: 0.7 }) }).eyes).toBe("crying");
    expect(eyesSvg("crying", 50, 30, 7, 52, "#191816", 1, 0.3)).toContain("#8fd3ff");
  });

  it("has hearts for what he adores, a wink when playful, and sleeps with his eyes shut", () => {
    expect(lookFor({ state: "adore" }).eyes).toBe("love");
    expect(lookFor({ state: "flip", happy: true, feelings: feeling({ playful: 0.7 }) }).eyes).toBe("wink");
    expect(lookFor({ state: "joy", happy: true, feelings: feeling({ playful: 0.7 }) }).eyes).toBe("happy");
    expect(lookFor({ state: "rest", dozing: true, expression: "angry" })).toMatchObject({ eyes: "sleepy", brows: null });
  });

  it("draws every kind of eye", () => {
    const kinds: EyeKind[] = ["open", "closed", "sleepy", "happy", "content", "love", "wink", "squint", "wide", "surprised", "confused", "sad", "crying", "angry", "grumpy"];
    const drawn = kinds.map((k) => eyesSvg(k, 50, 30, 7, 52, "#191816"));
    for (const svg of drawn) expect(svg).not.toContain("NaN");
    expect(new Set(drawn).size).toBe(kinds.length);
  });
});
