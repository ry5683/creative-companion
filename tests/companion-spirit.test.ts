import { describe, expect, it } from "vitest";
import { blend, nextPick, readable, SPIRIT_PAIRS, spiritVars } from "../src/lib/companion/spirit";
import { contrast, EDITORS } from "../src/lib/look";

const mine = { you: "#f28c38", comp: "#17a398" };

describe("his color whims (Free spirit)", () => {
  it("keeps every pick readable as buttons on every ground", () => {
    const grounds: [string, boolean][] = [
      ["#f4f1ea", false],
      ["#ffffff", false],
      ["#121210", true],
      ...Object.values(EDITORS).flatMap((e): [string, boolean][] => [
        [e.dark[0], true],
        [e.light[0], false],
      ]),
    ];
    for (const [, comp] of SPIRIT_PAIRS) for (const [g, dark] of grounds) expect(readable(comp, g, dark), `${comp} on ${g}`).toBe(true);
  });

  it("puts readable text on your square", () => {
    for (const [you, comp] of SPIRIT_PAIRS) {
      const v = spiritVars(you, comp, "#f4f1ea", false);
      expect(contrast(v["--on-you"], you)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("comes home to your colors every fourth change", () => {
    expect(nextPick({ fs: "both", mine, worn: [], count: 3 })).toBeNull();
    expect(nextPick({ fs: "both", mine, worn: [], count: 0 })).not.toBeNull();
  });

  it("with Just him, leaves your square alone and keeps the two of you apart", () => {
    for (let roll = 0; roll < 1; roll += 0.1) {
      const p = nextPick({ fs: "him", mine, worn: [], count: 0, roll })!;
      expect(p.you).toBe(mine.you);
      expect(p.comp).not.toBe(mine.comp);
    }
  });

  it("doesn't wear the same color twice in a row", () => {
    const worn: string[] = [];
    for (let i = 0; i < 30; i++) {
      const p = nextPick({ fs: "both", mine, worn, count: 0, roll: 0.99 })!;
      expect(p.comp).not.toBe(worn[worn.length - 1]);
      worn.push(p.comp);
    }
  });

  it("may borrow the shoot's color", () => {
    const worn = SPIRIT_PAIRS.map(([, c]) => c);
    expect(nextPick({ fs: "him", mine, worn, count: 0, shoot: "#3366cc", roll: 0 })!.comp).toBe("#3366cc");
  });

  it("fades through the hues, not through gray", () => {
    expect(blend("#ff0000", "#0000ff", 0)).toBe("#ff0000");
    expect(blend("#ff0000", "#0000ff", 1)).toBe("#0000ff");
    const mid = blend("#ff0000", "#0000ff", 0.5);
    expect(mid).toBe("#ff00ff");
  });
});
