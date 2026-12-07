import { describe, expect, it } from "vitest";
import { buildPerformanceSummary } from "@/lib/social/performance";
import type { MeasuredPost } from "@/lib/social/results";

const now = Date.parse("2026-12-07T12:00:00Z");

const post = (id: string, daysAgo: number, results: MeasuredPost["results"]): MeasuredPost => ({
  id,
  platform: "instagram",
  projectId: `p-${id}`,
  projectName: `Shoot ${id}`,
  text: "Great light today.",
  url: null,
  coverPhotoId: null,
  publishedAt: new Date(now - daysAgo * 86_400_000).toISOString(),
  features: {},
  results,
});

describe("homepage performance analytics", () => {
  it("totals views, reach, engagements, rate, and ranks top posts", () => {
    const summary = buildPerformanceSummary(
      [
        post("1", 2, { views: 1000, reach: 800, likes: 80, comments: 10, shares: 5, saves: 5 }),
        post("2", 5, { views: 2000, reach: 1500, likes: 200, comments: 20, shares: 10, saves: 20 }),
        post("old", 40, { views: 9999, likes: 999 }),
      ],
      { days: 28, hasAccounts: true, nowMs: now },
    );
    expect(summary.totals.posts).toBe(2);
    expect(summary.totals.views).toBe(3000);
    expect(summary.totals.reach).toBe(2300);
    expect(summary.totals.engagements).toBe(350);
    expect(summary.totals.engagementRate).toBeCloseTo(350 / 3000, 4);
    expect(summary.series).toHaveLength(28);
    expect(summary.topPosts[0].id).toBe("2");
    expect(summary.topPosts[1].id).toBe("1");
  });

  it("handles zero posts cleanly", () => {
    const summary = buildPerformanceSummary([], { days: 7, hasAccounts: false, nowMs: now });
    expect(summary.totals.posts).toBe(0);
    expect(summary.totals.engagementRate).toBeNull();
    expect(summary.series).toHaveLength(7);
    expect(summary.topPosts).toEqual([]);
  });
});
