/**
 * Where the companion and his speech bubble go when he talks about a spot
 * on the page (a tour stop, or something he noticed).
 *
 * Three promises, in every mode and on every screen size:
 * 1. He hovers right next to the spot (about 12 px away), never on it.
 * 2. The bubble never covers him, and never covers the spot.
 * 3. The bubble is always fully inside the clear part of the screen.
 *
 * Pure math, so it can be tested without a browser. Used by the Lively
 * engine (lively.ts) and by the small copy of him that guides the tour in
 * Calm and Quiet (Walkthrough.tsx).
 */

export type Box = { left: number; top: number; right: number; bottom: number };

/** Where he goes (top-left of his `mark`-sized box) and where the bubble goes (its top-left). */
export type GuidePlace = {
  /** Which side of the spot he's on ("center": no spot, both in the middle). */
  side: "right" | "left" | "below" | "above" | "center";
  mark: { x: number; y: number };
  card: { x: number; y: number };
};

type Size = { width: number; height: number };

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high));

/** How much two boxes overlap, in square px. */
function overlap(a: Box, b: Box): number {
  return Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
}

/** How far a box spills out of the area, in px summed over its four edges. */
function spill(b: Box, area: Box): number {
  return Math.max(0, area.left - b.left) + Math.max(0, b.right - area.right) + Math.max(0, area.top - b.top) + Math.max(0, b.bottom - area.bottom);
}

/** The straight-line gap between two boxes (0 when they touch or overlap). */
function distance(a: Box, b: Box): number {
  return Math.hypot(Math.max(a.left - b.right, 0, b.left - a.right), Math.max(a.top - b.bottom, 0, b.top - a.bottom));
}

const boxOf = (p: { x: number; y: number }, w: number, h: number): Box => ({ left: p.x, top: p.y, right: p.x + w, bottom: p.y + h });

/** Gap between him and the spot. */
const GAP = 12;
/** Gap between him and his bubble (the tail bridges it). */
const JOIN = 10;

/**
 * Him (a `mark`-sized square) right beside the spot, and the bubble right
 * beside him. Every side of the spot is tried, and for each, every side of
 * him for the bubble; the first arrangement that fits the clear `area`
 * without touching the spot wins, in a fixed order of preference (so it
 * doesn't flip around). When nothing fits cleanly, the one that does least
 * harm wins, and then both are pulled fully inside the area, the bubble
 * moved off him if that made them touch. With no spot (a line that only
 * talks), both sit in the middle.
 */
export function placeGuide(spot: Box | null, card: Size, area: Box, mark: number): GuidePlace {
  const { width: w, height: h } = card;
  if (!spot) {
    const total = mark + JOIN + h;
    const top = clamp(area.top + (area.bottom - area.top - total) / 2, area.top, area.bottom - total);
    const x = clamp(area.left + (area.right - area.left - w) / 2, area.left, area.right - w);
    return { side: "center", mark: { x: x + w / 2 - mark / 2, y: top }, card: { x, y: top + mark + JOIN } };
  }
  // Where he sits on each side: level with the spot's middle beside it, or
  // near its start above or below it (a wide spot is pointed at near its left).
  const midY = (spot.top + spot.bottom) / 2;
  const pointX = clamp(spot.left + Math.min((spot.right - spot.left) / 2, 56) - mark / 2, area.left, area.right - mark);
  // Beside a tall spot he can sit level with its middle, its top or its bottom;
  // over or under a wide one, near its start or its end. The middle (or start) is tried first.
  const ys = [midY - mark / 2, spot.top, spot.bottom - mark].map((y) => clamp(y, area.top, area.bottom - mark));
  const xs = [pointX, clamp(spot.right - Math.min((spot.right - spot.left) / 2, 56) - mark / 2, area.left, area.right - mark)];
  const sides: { side: GuidePlace["side"]; m: { x: number; y: number } }[] = [
    ...ys.map((y) => ({ side: "right" as const, m: { x: spot.right + GAP, y } })),
    ...xs.map((x) => ({ side: "below" as const, m: { x, y: spot.bottom + GAP } })),
    ...ys.map((y) => ({ side: "left" as const, m: { x: spot.left - GAP - mark, y } })),
    ...xs.map((x) => ({ side: "above" as const, m: { x, y: spot.top - GAP - mark } })),
  ];
  // The bubble beside him: straight on past him first, then off to either side of him.
  const cardsFor = (side: GuidePlace["side"], m: { x: number; y: number }) => {
    const level = clamp(m.y + mark / 2 - h / 2, area.top, area.bottom - h);
    const under = clamp(m.x - 14, area.left, area.right - w);
    const right = { x: m.x + mark + JOIN, y: level };
    const left = { x: m.x - JOIN - w, y: level };
    const below = { x: under, y: m.y + mark + JOIN };
    const above = { x: under, y: m.y - JOIN - h };
    // Always fully inside the area: one that had to be pushed in may end up on him, which is scored below.
    const inside = (c: { x: number; y: number }) => ({ x: clamp(c.x, area.left, area.right - w), y: clamp(c.y, area.top, area.bottom - h) });
    if (side === "right") return [right, below, above].map(inside);
    if (side === "left") return [left, below, above].map(inside);
    // Under or over the spot, a bubble beside him hangs down (or stands up) from his level, clear of the spot.
    if (side === "below") return [below, { ...right, y: m.y }, { ...left, y: m.y }].map(inside);
    return [above, { ...right, y: m.y + mark - h }, { ...left, y: m.y + mark - h }].map(inside);
  };
  let best: GuidePlace | null = null;
  let least = Infinity;
  let rank = 0;
  const consider = (side: GuidePlace["side"], m: { x: number; y: number }, c: { x: number; y: number }) => {
    const me = boxOf(m, mark, mark);
    const bubble = boxOf(c, w, h);
    // Spilling off screen is worst; covering the spot, or him, or drifting away from the spot comes next.
    const harm =
      (spill(me, area) + spill(bubble, area)) * 1e6 +
      overlap(bubble, spot) * 100 +
      overlap(bubble, me) * 100 +
      overlap(me, spot) * 100 +
      Math.max(0, distance(me, spot) - 2 * GAP) * 1000 +
      rank++;
    if (harm < least) {
      least = harm;
      best = { side, mark: m, card: c };
    }
  };
  for (const { side, m } of sides) {
    for (const c of cardsFor(side, m)) {
      consider(side, m, c);
      if (overlap(boxOf(c, w, h), boxOf(m, mark, mark)) === 0) continue;
      // Pushing the bubble on screen put it on him: he slides along the spot's edge to the bubble's side instead.
      const along =
        side === "below" || side === "above"
          ? [{ x: c.x - JOIN - mark, y: m.y }, { x: c.x + w + JOIN, y: m.y }]
          : [{ x: m.x, y: c.y - JOIN - mark }, { x: m.x, y: c.y + h + JOIN }];
      for (const slid of along) consider(side, slid, c);
    }
  }
  return settle(best!, spot, card, area, mark);
}

/**
 * The last resort: whatever won is pulled fully inside the area (the bubble
 * first, so it can always be read), and if he and the bubble now touch, he
 * steps to whichever side of the bubble has room, nearest the spot.
 */
function settle(place: GuidePlace, spot: Box, card: Size, area: Box, mark: number): GuidePlace {
  const { width: w, height: h } = card;
  const c = { x: clamp(place.card.x, area.left, area.right - w), y: clamp(place.card.y, area.top, area.bottom - h) };
  let m = { x: clamp(place.mark.x, area.left, area.right - mark), y: clamp(place.mark.y, area.top, area.bottom - mark) };
  const bubble = boxOf(c, w, h);
  if (overlap(boxOf(m, mark, mark), bubble) > 0) {
    const sx = (spot.left + spot.right) / 2;
    const sy = (spot.top + spot.bottom) / 2;
    const options = [
      { x: c.x + w + JOIN, y: clamp(m.y, area.top, area.bottom - mark) },
      { x: c.x - JOIN - mark, y: clamp(m.y, area.top, area.bottom - mark) },
      { x: clamp(m.x, area.left, area.right - mark), y: c.y - JOIN - mark },
      { x: clamp(m.x, area.left, area.right - mark), y: c.y + h + JOIN },
    ]
      .filter((o) => spill(boxOf(o, mark, mark), area) === 0)
      .sort((a, b) => overlap(boxOf(a, mark, mark), spot) - overlap(boxOf(b, mark, mark), spot) || Math.hypot(a.x - sx, a.y - sy) - Math.hypot(b.x - sx, b.y - sy));
    if (options[0]) m = options[0];
  }
  return { side: place.side, mark: m, card: c };
}
