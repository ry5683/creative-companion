import { describe, expect, it } from "vitest";
import { TOUR, pathOf, pickShoot, placeGuide, scrollFor } from "../src/lib/companion/tour";

describe("the guided tour's script", () => {
  it("starts with a hello that only talks, and every other stop points at something", () => {
    expect(TOUR[0].spots[0].at).toBeUndefined();
    for (const stop of TOUR.slice(1, -1)) expect(stop.spots.every((spot) => !!spot.at)).toBe(true);
    expect(new Set(TOUR.map((stop) => stop.id)).size).toBe(TOUR.length);
  });

  it("never says a bare \"it\": every line names what it means", () => {
    for (const stop of TOUR) {
      for (const spot of stop.spots) expect(`${spot.title} ${spot.text}`).not.toMatch(/\bit\b/i);
    }
  });

  it("opens the account menu on the last stop, and only there", () => {
    expect(TOUR.at(-1)?.menu).toBe(true);
    expect(TOUR.slice(0, -1).some((stop) => stop.menu)).toBe(false);
  });

  it("skips shoot stops when there's no shoot, and stays put for 'here'", () => {
    expect(pathOf("shoot", null, "/")).toBeNull();
    expect(pathOf("shoot", "abc", "/")).toBe("/projects/abc");
    expect(pathOf("here", null, "/approved")).toBe("/approved");
    expect(pathOf("/settings", null, "/")).toBe("/settings");
  });

  it("shows the latest shoot with drafts to check, else the latest with any drafts", () => {
    const shoot = (id: string, updatedAt: string, stage: string, draftCount: number) => ({ id, updatedAt, stage, draftCount });
    expect(pickShoot([shoot("a", "2026-01-02", "done", 2), shoot("b", "2026-01-01", "drafts", 1)])).toBe("b");
    expect(pickShoot([shoot("a", "2026-01-01", "done", 2), shoot("b", "2026-01-03", "done", 1), shoot("c", "2026-01-04", "start", 0)])).toBe("b");
    expect(pickShoot([shoot("c", "2026-01-04", "start", 0)])).toBeNull();
  });
});

describe("scrolling a stop into view", () => {
  const view = { scrollY: 1000, top: 64, bottom: 800, maxScroll: 5000 };

  it("puts a small spot a little above the middle of the clear part", () => {
    const top = scrollFor({ top: 1500, height: 60 }, view, 200);
    const onScreen = 1500 - (top - 1000);
    expect(onScreen).toBeGreaterThan(64);
    expect(onScreen + 60).toBeLessThan(800 - 200);
  });

  it("puts a tall spot just under the top bar", () => {
    const top = scrollFor({ top: 900, height: 600 }, view, 96);
    expect(900 - (top - 1000)).toBe(64 + 16);
  });

  it("never scrolls past either end of the page", () => {
    expect(scrollFor({ top: -2000, height: 50 }, view, 96)).toBe(0);
    expect(scrollFor({ top: 9000, height: 50 }, view, 96)).toBe(5000);
  });
});

describe("where his small copy and the bubble hover in Calm and Quiet", () => {
  const area = { left: 12, top: 64, right: 1268, bottom: 700 };
  const card = { width: 300, height: 150 };
  const overlaps = (a: { left: number; top: number; right: number; bottom: number }, b: { left: number; top: number; right: number; bottom: number }) =>
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

  it("sits right beside a small spot, never on the spot", () => {
    const spot = { left: 100, top: 300, right: 200, bottom: 340 };
    const place = placeGuide(spot, card, area, 44);
    expect(place.side).toBe("right");
    expect(place.mark.x - spot.right).toBeLessThan(20);
    expect(overlaps(spot, { left: place.card.x, top: place.card.y, right: place.card.x + 300, bottom: place.card.y + 150 })).toBe(false);
  });

  it("goes under a wide spot when the sides have no room", () => {
    const spot = { left: 20, top: 120, right: 1260, bottom: 260 };
    const place = placeGuide(spot, card, area, 44);
    expect(place.side).toBe("below");
    expect(place.mark.y).toBeGreaterThan(spot.bottom);
  });

  it("goes above a spot at the bottom of the screen", () => {
    const spot = { left: 20, top: 600, right: 1260, bottom: 690 };
    expect(placeGuide(spot, card, area, 44).side).toBe("above");
  });

  it("sits in the middle when there's nothing to point at", () => {
    const place = placeGuide(null, card, area, 44);
    expect(place.side).toBe("center");
    expect(place.card.x).toBeCloseTo((12 + 1268) / 2 - 150);
  });
});
