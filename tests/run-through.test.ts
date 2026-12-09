import { describe, expect, it } from "vitest";
import { emptyDay, localDay, runThrough, spokenRunThrough } from "@/lib/runThrough";
import type { ProjectSummary } from "@/lib/types";

const shoot = (name: string, extra: Partial<ProjectSummary> = {}): ProjectSummary => ({
  id: name.toLowerCase().replace(/\s+/g, "-"),
  name,
  updatedAt: "",
  photoCount: 3,
  creatorId: "studio",
  stage: "drafts",
  draftCount: 2,
  ...extra,
});

/** Noon on a Monday, local time, so day sums never cross midnight. */
const NOW = new Date(2026, 11, 7, 12).getTime();
const DAY = 24 * 60 * 60 * 1000;
const posted = (daysFromNow: number) => ({ publishAt: new Date(NOW + daysFromNow * DAY).toISOString(), status: "published" as const });

describe("The daily run-through", () => {
  it("says nothing when nothing needs you", () => {
    expect(runThrough({ projects: [shoot("Done", { stage: "done" })], now: NOW })).toEqual([]);
    expect(spokenRunThrough([])).toBe("");
  });

  it("lists what needs you, most pressing first, each with one tap", () => {
    const lines = runThrough({
      projects: [shoot("Smith wedding", { ready: { posts: 2, toConfirm: 0 } }), shoot("Lee engagement"), shoot("Park family", { stage: "start", writing: true })],
      plannedWaiting: { waiting: 1, first: "p1" },
      replies: { waiting: 4, leads: 1 },
      now: NOW,
    });
    expect(lines.map((l) => [l.id, l.text, l.action.href])).toEqual([
      ["leads", "Someone is asking to book or buy.", "/replies"],
      ["ready", "Smith wedding is ready for your yes.", "#ready-title"],
      ["planned", "A planned post is ready to go out.", "/calendar?ready=p1#ready"],
      ["review", "Lee engagement waits for your review.", "/projects/lee-engagement"],
      ["replies", "3 replies are written and waiting.", "/replies"],
      ["writing", "I'm writing Park family's posts now.", "/projects/park-family"],
    ]);
    expect(spokenRunThrough(lines)).toBe(
      "Someone is asking to book or buy. Smith wedding is ready for your yes. A planned post is ready to go out. Lee engagement waits for your review. And a little more below.",
    );
  });

  it("points out an empty day only for someone who keeps a rhythm", () => {
    // Posts on three past days, and tomorrow planned: Wednesday is the first gap.
    const rhythm = [posted(-1), posted(-3), posted(-5), posted(1)];
    expect(emptyDay(rhythm, NOW)).toBe("Wednesday");
    expect(emptyDay([...rhythm, posted(2), posted(3)], NOW)).toBeNull();
    // Only two past days: not a rhythm yet.
    expect(emptyDay([posted(-1), posted(-3)], NOW)).toBeNull();
    // Canceled posts don't fill a day.
    expect(emptyDay([posted(-1), posted(-3), posted(-5), { ...posted(1), status: "canceled" }], NOW)).toBe("Tomorrow");
    expect(runThrough({ projects: [], calendar: rhythm, now: NOW }).map((l) => l.text)).toEqual(["Wednesday has nothing planned."]);
    expect(localDay(NOW)).toBe("2026-12-07");
  });
});
