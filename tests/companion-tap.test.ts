import { describe, expect, it } from "vitest";
import { TAP_PRESS_S, TAP_S, tapReach, tapSquash, tapVector } from "../src/lib/companion/tap";
import { DIM_PAD, dimPath } from "../src/lib/companion/dim";

describe("his tap when the tour presses something", () => {
  it("winds up, touches the button at the press, then comes back home", () => {
    expect(tapReach(0)).toBe(0);
    expect(tapReach(0.1)).toBeLessThan(0);
    expect(tapReach(TAP_PRESS_S)).toBeCloseTo(1, 5);
    expect(tapReach(TAP_PRESS_S + 0.05)).toBe(1);
    expect(tapReach(TAP_S)).toBe(0);
    expect(tapReach(TAP_S + 1)).toBe(0);
  });

  it("moves smoothly, with no jumps from frame to frame", () => {
    let last = tapReach(0);
    for (let e = 1 / 60; e <= TAP_S + 0.05; e += 1 / 60) {
      const now = tapReach(e);
      expect(Math.abs(now - last)).toBeLessThan(0.2);
      last = now;
    }
  });

  it("squashes only around the press", () => {
    expect(tapSquash(0.05)).toBe(1);
    expect(tapSquash(TAP_PRESS_S + 0.05)).toBeLessThan(1);
    expect(tapSquash(TAP_S)).toBe(1);
  });

  it("reaches until his edge presses into the button, from any side", () => {
    const spot = { left: 100, top: 100, right: 200, bottom: 140 };
    // Right of the button: he moves left until his left edge is past the button's right edge.
    const right = tapVector(240, 120, 22, spot);
    expect(right.dy).toBeCloseTo(0, 5);
    expect(240 + right.dx - 22).toBeLessThan(spot.right);
    // Above it: he moves down.
    const above = tapVector(150, 60, 22, spot);
    expect(above.dx).toBeCloseTo(0, 5);
    expect(60 + above.dy + 22).toBeGreaterThan(spot.top);
  });

  it("never dashes across the screen to a far button", () => {
    const v = tapVector(900, 700, 22, { left: 0, top: 0, right: 40, bottom: 40 });
    expect(Math.hypot(v.dx, v.dy)).toBeLessThanOrEqual(72);
  });
});

describe("the dim around what he highlights", () => {
  it("cuts a rounded hole when there's a spot, and none without", () => {
    const none = dimPath(400, 800, null);
    const hole = dimPath(400, 800, { x: 10, y: 10, w: 100, h: 40 });
    expect(none).toBe('path(evenodd, "M0 0H400V800H0Z")');
    expect(hole.startsWith('path(evenodd, "M0 0H400V800H0Z')).toBe(true);
    expect(hole).toContain("A20.0 20.0");
    expect(DIM_PAD).toBeGreaterThan(7);
  });
});
