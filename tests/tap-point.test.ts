import { describe, expect, it } from "vitest";
import { tapPoint, tapVector } from "../src/lib/companion/tap";

describe("where his tap lands", () => {
  const button = { left: 100, right: 300, top: 400, bottom: 440 };

  it("is the point of the button nearest him, not the button's middle", () => {
    // He hovers above the button's left end: he presses its top edge there.
    expect(tapPoint(120, 300, button)).toEqual({ x: 120, y: 406 });
    // Off to the right: the right end.
    expect(tapPoint(400, 420, button)).toEqual({ x: 294, y: 420 });
  });

  it("is where he moves to: his reach heads straight for that point", () => {
    const v = tapVector(120, 300, 22, button);
    expect(v.dx).toBeCloseTo(0);
    expect(v.dy).toBeGreaterThan(0);
  });
});
