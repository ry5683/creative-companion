import { describe, expect, it } from "vitest";
import { fillWeek, platformsFor, whyNotFillable } from "@/lib/fillWeek";
import { socialPostOf } from "@/lib/socialPost";
import type { Project } from "@/lib/types";
import { mockPlan } from "@/lib/voiceAgent/agent";
import { cleanPlan } from "@/lib/voiceAgent/plan";

/** A shoot with an approved social post of one photo. */
function shoot(patch: Partial<Project> = {}, carousel: Partial<NonNullable<Project["carousel"]>> = {}): Project {
  return {
    id: "s1",
    name: "Smith wedding",
    updatedAt: "2026-12-01T00:00:00.000Z",
    photos: [{ id: "p1", originalName: "a.jpg" }],
    carousel: { slides: [{ photoId: "p1", caption: "" }], postCaption: "First dance under the lights.", approved: true, ...carousel },
    ...patch,
  } as unknown as Project;
}

/** Midnight on Dec 10, 2026, in this machine's own time zone. */
const DEC_10 = new Date(2026, 11, 10).getTime();
const shoots = [
  { id: "new", name: "New", updatedAt: "2026-12-05" },
  { id: "old", name: "Old", updatedAt: "2026-11-01" },
  { id: "mid", name: "Mid", updatedAt: "2026-11-20" },
];

describe("Fill my week", () => {
  it("puts the longest-waiting post first, one a day, at a good hour", () => {
    const slots = fillWeek({ shoots, calendar: [], startsOn: "2026-12-11", platforms: ["instagram"], now: DEC_10 });
    expect(slots.map((s) => s.shootId)).toEqual(["old", "mid", "new"]);
    expect(slots.map((s) => new Date(s.at).getDate())).toEqual([11, 12, 13]);
    // Instagram's usual best hour.
    expect(slots.every((s) => new Date(s.at).getHours() === 11)).toBe(true);
  });

  it("leaves days that already have a post, and shoots already planned", () => {
    const calendar = [
      { projectId: "x", ref: "social", publishAt: new Date(2026, 11, 11, 9).toISOString(), status: "scheduled" as const },
      { projectId: "old", ref: "social", publishAt: new Date(2026, 11, 20, 9).toISOString(), status: "waiting" as const },
      // A canceled post frees its day and its shoot.
      { projectId: "mid", ref: "social", publishAt: new Date(2026, 11, 12, 9).toISOString(), status: "canceled" as const },
    ];
    const slots = fillWeek({ shoots, calendar, startsOn: "2026-12-11", platforms: ["instagram"], now: DEC_10 });
    expect(slots.map((s) => [s.shootId, new Date(s.at).getDate()])).toEqual([
      ["mid", 12],
      ["new", 13],
    ]);
  });

  it("uses your own best hours, and skips a day whose good hours have passed", () => {
    const now = new Date(2026, 11, 11, 20).getTime();
    const slots = fillWeek({ shoots: shoots.slice(0, 1), calendar: [], startsOn: "2026-12-11", platforms: ["instagram"], ownHours: [18, 9], now });
    expect(new Date(slots[0].at).getDate()).toBe(12);
    expect(new Date(slots[0].at).getHours()).toBe(18);
  });

  it("plans nothing past the week", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ id: `s${i}`, name: `S${i}`, updatedAt: `2026-11-${10 + i}` }));
    expect(fillWeek({ shoots: many, calendar: [], startsOn: "2026-12-11", platforms: ["instagram"], now: DEC_10 })).toHaveLength(7);
  });

  it("takes only approved photo posts from shoots that may be posted", () => {
    const ok = shoot();
    expect(whyNotFillable(ok, socialPostOf(ok))).toBeNull();
    const notApproved = shoot({}, { approved: false });
    expect(whyNotFillable(notApproved, socialPostOf(notApproved))).toMatch(/approved/);
    const dontPost = shoot({ okToPost: "no" });
    expect(whyNotFillable(dontPost, socialPostOf(dontPost))).toMatch(/Don't post/);
    const sample = shoot({ sample: true });
    expect(whyNotFillable(sample, socialPostOf(sample))).toMatch(/sample/);
    const video = shoot({ photos: [{ id: "p1", originalName: "a.mov", mediaKind: "video" }] as Project["photos"] });
    expect(whyNotFillable(video, socialPostOf(video))).toMatch(/video/);
  });

  it("sends a post only where its words and photos fit", () => {
    const long = shoot({}, { postCaption: "word ".repeat(80) });
    // Too long for Bluesky and X, fine for Instagram.
    expect(platformsFor(socialPostOf(long)!, ["instagram", "bluesky", "x"])).toEqual(["instagram"]);
  });

  it("is understood from the bar, and only with a real date", () => {
    const plan = cleanPlan(JSON.parse(mockPlan('TODAY: 2026-12-10\nTHEY SAID: "fill my week"\nPATH: /')), new Set());
    expect(plan.steps).toEqual([{ fillWeek: "2026-12-11" }, { go: "/calendar" }]);
    expect(cleanPlan({ steps: [{ fillWeek: "next week" }] }, new Set()).steps).toEqual([]);
  });
});
