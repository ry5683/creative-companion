import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// These cover posting straight to the platforms, which is switched off by default (lib/social/directPosting.ts).
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_CC_DIRECT_POSTING = "on";
});
import type { Platform } from "@/lib/social/accounts";
import { nextGoodTime } from "@/lib/social/bestTime";
import { mockPosted } from "@/lib/social/providers";
import { calendar, collectResults, connectWithPassword, measuredPosts, readScheduleRequest, runPublishing, schedule } from "@/lib/social/publishServer";
import {
  bestHours,
  bestHoursByPlatform,
  comparedWords,
  findings,
  hourWords,
  interactions,
  readResults,
  resultsPromptSection,
  scores,
  timeFinding,
  timesWords,
  type MeasuredPost,
} from "@/lib/social/results";
import { resultsDue } from "@/lib/social/store";
import { getStorage } from "@/lib/storage";
import { createProject } from "@/lib/store";
import { useTempDataDir } from "./helpers";

let n = 0;
function post(likes: number, features: MeasuredPost["features"] = {}, platform: Platform = "instagram"): MeasuredPost {
  n++;
  return {
    id: `p${n}`,
    platform,
    projectId: "s",
    projectName: "Shoot",
    text: "",
    url: null,
    coverPhotoId: null,
    publishedAt: "2026-11-01T18:00:00Z",
    features: { hour: 12, weekday: 3, chars: 300, hashtags: 2, photos: 3, opening: "statement", ...features },
    results: { likes, comments: 0 },
  };
}

describe("reading results", () => {
  it("keeps only real counts", () => {
    expect(readResults({ likes: 12, comments: "3", saves: -1, reach: Number.NaN, views: null })).toEqual({ likes: 12, comments: 3 });
    expect(readResults({})).toBeNull();
    expect(readResults(null)).toBeNull();
    expect(interactions({ likes: 10, comments: 2, shares: 1, saves: 3, reach: 900 })).toBe(16);
  });

  it("compares each post with the usual post on its own platform", () => {
    const posts = [post(100), post(200), post(300), post(4, {}, "x"), post(8, {}, "x")];
    const s = scores(posts);
    expect(s.get(posts[2].id)).toBe(1.5);
    expect(s.get(posts[4].id)).toBeCloseTo(8 / 6);
  });

  it("reads results a day after posting and once more after a week, then stops", () => {
    const at = Date.parse("2026-12-01T12:00:00Z");
    const base = { status: "published" as const, externalId: "1", publishedAt: "2026-12-01T12:00:00Z", resultsAt: null };
    expect(resultsDue(base, at + 3_600_000)).toBe(false);
    expect(resultsDue(base, at + 25 * 3_600_000)).toBe(true);
    const once = { ...base, resultsAt: "2026-12-02T13:00:00Z" };
    expect(resultsDue(once, at + 3 * 86_400_000)).toBe(false);
    expect(resultsDue(once, at + 7.1 * 86_400_000)).toBe(true);
    expect(resultsDue({ ...base, resultsAt: "2026-12-08T13:00:00Z" }, at + 9 * 86_400_000)).toBe(false);
    expect(resultsDue({ ...base, status: "scheduled" }, at + 2 * 86_400_000)).toBe(false);
    expect(resultsDue(base, at + 40 * 86_400_000)).toBe(false);
  });
});

describe("what works, in plain words", () => {
  it("says nothing until there are enough posts", () => {
    expect(findings([post(10), post(50, { opening: "question" })])).toEqual([]);
    expect(bestHours([post(10)])).toEqual([]);
    expect(resultsPromptSection([])).toBe("");
  });

  it("finds a clear difference and says it like a person would", () => {
    const posts = [
      post(200, { opening: "question" }),
      post(220, { opening: "question" }),
      post(180, { opening: "question" }),
      post(100),
      post(90),
      post(110),
      post(95),
    ];
    const [first] = findings(posts);
    expect(first.measure).toBe("opening");
    expect(first.text).toBe("Posts that open with a question got about twice the likes, comments, shares and saves of your other posts.");
    expect(first.advice).toBe("Open more posts with a question.");
    expect([first.posts, first.others]).toEqual([3, 4]);
    expect(resultsPromptSection(posts)).toContain("Openings with a question do well for this account (3 posts).");
  });

  it("ignores small differences and lucky one-offs", () => {
    const close = [post(110, { opening: "question" }), post(105, { opening: "question" }), post(100, { opening: "question" }), post(100), post(95), post(98)];
    expect(findings(close).find((f) => f.measure === "opening")).toBeUndefined();
    const lucky = [post(900, { opening: "quote" }), post(100), post(100), post(100), post(100), post(100)];
    expect(findings(lucky).find((f) => f.measure === "opening")).toBeUndefined();
  });

  it("says when something does worse, too", () => {
    const posts = [post(40, { hashtags: 12 }), post(50, { hashtags: 9 }), post(45, { hashtags: 15 }), post(100), post(110), post(90)];
    const tags = findings(posts).find((f) => f.measure === "hashtags")!;
    expect(tags.advice).toBe("Use 5 hashtags or fewer.");
    expect(tags.text).toMatch(/^Posts with more than 5 hashtags got about half the likes/);
  });

  it("finds the person's own best hours and uses them for Best time", () => {
    const posts = [
      post(300, { hour: 19 }),
      post(280, { hour: 19 }),
      post(260, { hour: 20 }),
      post(100, { hour: 9 }),
      post(90, { hour: 9 }),
      post(110, { hour: 13 }),
      post(95, { hour: 13 }),
    ];
    expect(bestHours(posts)[0]).toBe(19);
    expect(bestHoursByPlatform(posts)).toMatchObject({ all: [19], instagram: [19] });
    expect(timeFinding(posts)?.advice).toBe('Post around 7 PM. "Best time" when scheduling now picks it for you.');
    const morning = new Date(2026, 11, 7, 9, 0);
    expect(nextGoodTime(["instagram"], morning, bestHours(posts)).getHours()).toBe(19);
  });

  it("words numbers simply", () => {
    expect(timesWords(2)).toBe("about twice");
    expect(timesWords(1.5)).toBe("about 1.5 times");
    expect(timesWords(3.4)).toBe("about 3.5 times");
    expect(timesWords(4.1)).toBe("about 4 times");
    expect(timesWords(0.5)).toBe("about half");
    expect(comparedWords(0.7)).toBe("got about 30% fewer likes, comments, shares and saves than your other posts.");
    expect(hourWords(0)).toBe("12 AM");
    expect(hourWords(12)).toBe("12 PM");
    expect(hourWords(19)).toBe("7 PM");
  });
});

describe("results, end to end (stand-in platform)", () => {
  useTempDataDir();
  beforeEach(() => {
    vi.stubEnv("CC_SOCIAL", "mock");
    mockPosted.length = 0;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("reads how posts did after a day, shows it on the calendar, and never twice in a row", async () => {
    await connectWithPassword("bluesky", "wren.bsky.social", "abcd-efgh-ijkl-mnop");
    const project = await createProject("Fog wedding");
    await schedule(readScheduleRequest({ projectId: project.id, platforms: ["bluesky"], at: "now", texts: { bluesky: "Fog at dawn" } }));
    expect(mockPosted).toHaveLength(1);
    expect((await runPublishing()).sent).toBe(0);
    expect(await collectResults()).toEqual({ read: 0, skipped: 0 });

    // A day later.
    const file = "social/publishing.json";
    const data = (await getStorage().readJson<{ posts: { publishedAt: string }[] }>(file))!;
    data.posts[0].publishedAt = new Date(Date.now() - 26 * 3_600_000).toISOString();
    await getStorage().writeJson(file, data);

    expect(await collectResults()).toEqual({ read: 1, skipped: 0 });
    expect(await collectResults()).toEqual({ read: 0, skipped: 0 });
    const { posts } = await calendar();
    expect(posts[0].results).toMatchObject({ likes: expect.any(Number), comments: expect.any(Number) });
    expect(await measuredPosts()).toHaveLength(1);
  });
});
