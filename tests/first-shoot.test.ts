import { describe, expect, it } from "vitest";
import { FIRST_SHOOT_HINTS } from "../src/lib/companion/firstShoot";
import { NOTE_FOR_TEAM } from "../src/lib/voiceAgent/run";

describe("hints on your first real shoot", () => {
  it("goes in the order of New shoot, waits for photos first, and ends on Write", () => {
    expect(FIRST_SHOOT_HINTS.map((hint) => hint.id)).toEqual(["photos", "name", "make", "note", "write"]);
    expect(FIRST_SHOOT_HINTS[0].waitsForPhotos).toBe(true);
    expect(FIRST_SHOOT_HINTS.slice(1).some((hint) => hint.waitsForPhotos)).toBe(false);
    for (const hint of FIRST_SHOOT_HINTS) expect(`${hint.title} ${hint.text} ${hint.phoneText ?? ""}`).not.toMatch(/\bit\b/i);
  });
});

describe("what he offers to send as feedback", () => {
  it("catches someone lost, stuck or with an idea", () => {
    for (const said of ["this is confusing", "I'm lost on this page", "I can't find my calendar", "the upload is broken", "I wish it did stories", "idea: dark mode for emails"]) {
      expect(NOTE_FOR_TEAM.test(said), said).toBe(true);
    }
  });

  it("leaves plain questions and requests alone", () => {
    for (const said of ["what does approve do", "should I approve this one", "make the first line shorter", "take me to my calendar"]) {
      expect(NOTE_FOR_TEAM.test(said), said).toBe(false);
    }
  });
});
