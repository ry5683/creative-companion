import { describe, expect, it } from "vitest";
import { eyeColorFor, faceFrame, openingEyes, type CompanionState } from "../src/lib/companion/face";
import { introFrame, INTRO_SETTLED_AT } from "../src/lib/companion/intro";
import { heldState, nextMode } from "../src/lib/companion/store";
import { IDEA_K, OVERLAP, PAIR_D } from "../src/lib/mark";

const base = { t: 1, e: 0, alive: true, gaze: { x: 0, y: 0 }, eyeColor: "#191816", id: "t" } as const;
const frame = (state: CompanionState, more: Partial<Parameters<typeof faceFrame>[0]> = {}) => faceFrame({ ...base, state, ...more });

describe("the companion's face", () => {
  it("rests with open eyes and an empty overlap", () => {
    const { svg, ended } = frame("rest");
    expect(ended).toBe(false);
    expect(svg.match(/<ellipse/g)).toHaveLength(2);
    expect(svg).not.toContain('fill="var(--ink)"');
  });

  it("has no eyes in Quiet, but the idea still thinks", () => {
    const quiet = frame("think", { alive: false });
    expect(quiet.svg).not.toContain("<ellipse");
    expect(quiet.svg).toContain('fill="var(--ink)"');
    expect(quiet.svg).toContain("stroke-dasharray");
  });

  it("keeps his eyes while they close on the way to Quiet", () => {
    expect(frame("rest", { alive: false, closing: 0.1 }).svg).toContain("<ellipse");
  });

  it("ends one-off reactions and holds listening and thinking", () => {
    for (const [state, end] of [
      ["nod", 0.7],
      ["bounce", 0.5],
      ["sad", 1.9],
      ["joy", 2.2],
      ["happy", 1.9],
      ["confused", 2.2],
      ["curious", 2.2],
      ["angry", 1.6],
      ["barrelroll", 1.3],
      ["flag", 3],
      ["wake", 1.9],
    ] as const) {
      expect(frame(state, { e: 0.05 }).ended).toBe(false);
      expect(frame(state, { e: end }).ended).toBe(true);
    }
    expect(frame("listen", { e: 99 }).ended).toBe(false);
    expect(frame("think", { e: 99 }).ended).toBe(false);
  });

  it("keeps brows for real mood changes only, and shows each mood in his eyes", () => {
    const brows = (svg: string) => (svg.match(/stroke-linecap="round"/g) ?? []).length;
    const rest = frame("rest").svg;
    const happy = frame("rest", { expression: "happy" }).svg;
    const curious = frame("rest", { expression: "curious" }).svg;
    const sad = frame("rest", { expression: "sad" }).svg;
    const angry = frame("rest", { expression: "angry" }).svg;
    const confused = frame("rest", { expression: "confused" }).svg;
    expect(brows(rest)).toBe(0);
    expect(brows(happy)).toBe(0);
    expect(brows(curious)).toBe(0);
    expect(brows(sad)).toBe(2);
    expect(brows(angry)).toBe(2);
    expect(brows(confused)).toBe(2);
    // Different eyes, not just different brows.
    expect(happy).not.toContain("<ellipse");
    expect(sad).not.toContain("<ellipse");
    expect(angry).not.toContain("<ellipse");
    expect(curious).toContain("<circle");
  });

  it("does a 3D Star Fox barrel roll with deflection arcs", () => {
    const mid = frame("barrelroll", { e: 0.4 }).svg;
    expect(mid).toContain("scale(");
    expect(mid).toContain("stroke-dasharray");
  });

  it("smiles and pops the idea with a ring on joy", () => {
    const { svg } = frame("joy", { e: 0.4 });
    expect(svg).toContain('stroke-width="1.6"');
    expect(svg).toContain("<path");
    expect(svg).toContain('fill="var(--ink)"');
  });

  it("raises a red flag when he spots something", () => {
    expect(frame("flag", { e: 1 }).svg).toContain("#d6453d");
  });

  it("never looks down into the cut-out while looking left", () => {
    const left = frame("rest", { gaze: { x: -1, y: 1 } }).svg;
    const ahead = frame("rest", { gaze: { x: -1, y: 0 } }).svg;
    expect(left).toBe(ahead);
  });

  it("opens sleepy eyes with a flutter", () => {
    expect(openingEyes(0)).toBeLessThan(0.1);
    expect(openingEyes(0.9)).toBeLessThan(0.2);
    expect(openingEyes(1.2)).toBe(1);
  });

  it("picks eyes that show on the companion color", () => {
    expect(eyeColorFor("#17a398")).toBe("#191816");
    expect(eyeColorFor(" #101820")).toBe("#f3f0e8");
    expect(eyeColorFor("not a color")).toBe("#191816");
  });
});

describe("the welcome", () => {
  it("starts apart and faint, and ends on the mark's own spacing", () => {
    const start = introFrame(0);
    expect(start.opacity).toBe(0);
    expect(start.hole).toBeNull();
    const end = introFrame(INTRO_SETTLED_AT + 1.5);
    expect(end.size).toBeCloseTo(52);
    expect(end.companion.x + 26 - 50).toBeCloseTo(PAIR_D);
    expect(50 - (end.you.x + 26)).toBeCloseTo(PAIR_D);
    expect(end.idea?.w).toBeCloseTo(OVERLAP.size * IDEA_K);
    expect(end.eyes?.kind).toBe("open");
  });

  it("pops the idea with a ring, then he smiles", () => {
    const pop = introFrame(2.4);
    expect(pop.idea).not.toBeNull();
    expect(pop.ring).not.toBeNull();
    expect(introFrame(3).eyes?.kind).toBe("happy");
  });

  it("shrinks the idea away as it leaves", () => {
    expect(introFrame(4, 0.3).idea).toBeNull();
  });
});

describe("the companion's state", () => {
  it("lets listening win over thinking", () => {
    expect(heldState(new Map())).toBeNull();
    expect(heldState(new Map([["a", "think"]]))).toBe("think");
    expect(heldState(new Map([["a", "think"], ["b", "listen"]]))).toBe("listen");
  });

  it("switches Lively, Calm, Quiet, and around again", () => {
    expect(nextMode("lively")).toBe("calm");
    expect(nextMode("calm")).toBe("quiet");
    expect(nextMode("quiet")).toBe("lively");
  });
});
