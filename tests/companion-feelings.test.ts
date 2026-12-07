import { describe, expect, it } from "vitest";
import { apply, describe as say, fade, strongest, type Feelings } from "../src/lib/companion/feelings";
import { feelingTint } from "../src/lib/companion/spirit";

const calm: Feelings = { grumpy: 0, hurt: 0, fond: 0, proud: 0, playful: 0 };

describe("his longer feelings", () => {
  it("takes one nudge as play, and repeated violent ones make him grumpy slower", () => {
    let f = apply(calm, "nudge", 0);
    expect(strongest(f)).toBeNull();
    expect(f.playful).toBeGreaterThan(f.grumpy);
    for (let i = 1; i <= 5; i++) f = apply(f, "nudge", i);
    expect(strongest(f)).toBe("grumpy");
    expect(f.grumpy).toBeGreaterThan(0.45);
  });

  it("is easy to make up with", () => {
    let f: Feelings = { ...calm, grumpy: 0.9 };
    f = apply(apply(f, "pet"), "pet");
    expect(f.grumpy).toBeLessThan(0.25);
    expect(apply({ ...calm, hurt: 0.8 }, "kind").hurt).toBeLessThan(0.4);
  });

  it("fades on its own, grumpiness quickly and fondness slowly", () => {
    const f = fade({ ...calm, grumpy: 0.8, fond: 0.8 }, 6);
    expect(f.grumpy).toBeCloseTo(0.4, 2);
    expect(f.fond).toBeGreaterThan(0.75);
    expect(fade({ ...calm, grumpy: 0.8 }, 600).grumpy).toBe(0);
  });

  it("says how he feels", () => {
    expect(say(calm)).toMatch(/good/i);
    expect(say({ ...calm, grumpy: 0.8 })).toMatch(/grumpy/i);
    expect(say({ ...calm, proud: 0.5, grumpy: 0.4 })).toMatch(/proud.*grumpy/i);
  });

  it("tints his color by how he feels, and leaves your square alone with Just him", () => {
    const pair = { you: "#f28c38", comp: "#17a398" };
    expect(feelingTint(pair, calm, "both")).toEqual(pair);
    const grumpy = feelingTint(pair, { ...calm, grumpy: 1 }, "him");
    expect(grumpy.you).toBe(pair.you);
    expect(grumpy.comp).not.toBe(pair.comp);
    expect(feelingTint(pair, { ...calm, grumpy: 1 }, "both").you).not.toBe(pair.you);
  });
});
