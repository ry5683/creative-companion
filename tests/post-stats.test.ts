import { describe, expect, it } from "vitest";
import {
  METRICS,
  POST_METRICS,
  WRITING_METRICS,
  againstWords,
  bars,
  changeOf,
  headline,
  metricPage,
  overview,
  postLines,
  postTraits,
  postVerdict,
  rateWords,
  spans,
  summarize,
  valueOf,
} from "@/lib/postStats";
import type { MeasuredPost } from "@/lib/social/results";

const NOW = Date.parse("2026-12-07T12:00:00.000Z");
const DAY = 86_400_000;
let n = 0;

function post(daysAgo: number, results: MeasuredPost["results"], extra: Partial<MeasuredPost> = {}): MeasuredPost {
  n++;
  return {
    id: `p${n}`,
    platform: "instagram",
    projectId: "s1",
    projectName: "Fog wedding",
    text: `Post ${n}\nmore words`,
    url: null,
    coverPhotoId: null,
    publishedAt: new Date(NOW - daysAgo * DAY).toISOString(),
    features: { hour: 18, weekday: 2, chars: 120, hashtags: 0, photos: 1, opening: "question" },
    results,
    ...extra,
  };
}

const data = (measured: MeasuredPost[], extra: string[] = []) => ({ measured, publishedAts: [...measured.map((p) => p.publishedAt), ...extra] });

describe("measures", () => {
  it("every measure has words for its page", () => {
    for (const id of [...POST_METRICS, ...WRITING_METRICS]) {
      expect(METRICS[id].name).toBeTruthy();
      expect(METRICS[id].means.length).toBeGreaterThan(20);
      expect(METRICS[id].helps.length).toBeGreaterThan(0);
    }
  });

  it("reads each number from a post, and the rate only with reach", () => {
    const r = { likes: 10, comments: 2, shares: 1, saves: 3, reach: 400 };
    expect(valueOf("responses", r)).toBe(16);
    expect(valueOf("response-rate", r)).toBeCloseTo(0.04);
    expect(valueOf("response-rate", { likes: 3 })).toBeUndefined();
    expect(valueOf("views", r)).toBeUndefined();
  });

  it("says rates as people read them", () => {
    expect(rateWords(0.04)).toBe("4 in 100");
    expect(rateWords(0.004)).toBe("0.4 in 100");
  });
});

describe("periods", () => {
  it("compares only when the period before is kept", () => {
    expect(spans(30, NOW).before).not.toBeNull();
    expect(spans(90, NOW).before).toBeNull();
  });

  it("compares per post, so posting more doesn't read as doing better", () => {
    const d = data([post(2, { likes: 10 }), post(3, { likes: 10 }), post(4, { likes: 10 }), post(40, { likes: 10 }), post(41, { likes: 10 })]);
    const s = summarize("responses", d, 30, NOW)!;
    expect(s.value).toBe("30");
    expect(s.change?.direction).toBe("same");
    expect(s.caption).toContain("about 10 a post");
  });

  it("compares platform by platform, so a month of X posts isn't down against Instagram", () => {
    const d = data([post(2, { likes: 5 }, { platform: "x" }), post(3, { likes: 5 }, { platform: "x" }), post(40, { likes: 5 }, { platform: "x" }), post(39, { likes: 5 }, { platform: "x" }), post(41, { likes: 80 }), post(42, { likes: 90 })]);
    expect(summarize("likes", d, 30, NOW)!.change?.direction).toBe("same");
    const none = data([post(2, { likes: 5 }, { platform: "x" }), post(41, { likes: 80 })]);
    expect(summarize("likes", none, 30, NOW)!.change).toBeNull();
    const one = data([post(2, { likes: 5 }), post(3, { likes: 5 }), post(40, { likes: 50 })]);
    expect(summarize("likes", one, 30, NOW)!.change).toBeNull();
  });

  it("says a change in plain words", () => {
    expect(changeOf(12, 10, 30, true, "likes")?.words).toBe("Up 20% a post from the 30 days before.");
    expect(changeOf(5, 10, 30, true, "likes")?.words).toBe("Down 50% a post from the 30 days before.");
    expect(changeOf(30, 10, 30, true, "likes")?.words).toMatch(/^About 3 times as many a post/);
    expect(changeOf(5, 0, 30, true, "likes")).toBeNull();
  });
});

describe("the overview", () => {
  it("shows only the measures there's something for", () => {
    const d = data([post(2, { likes: 10, comments: 1 }), post(5, { likes: 4, comments: 0 })]);
    const ids = overview(d, 30, NOW).map((s) => s.metric);
    expect(ids).toEqual(["responses", "likes", "comments", "posts"]);
  });

  it("tells the period in a sentence, waiting posts too", () => {
    expect(headline(data([]), 30, NOW)).toBe("No posts went out through the app in the last 30 days.");
    const waiting = headline(data([], [new Date(NOW - DAY).toISOString()]), 30, NOW);
    expect(waiting).toContain("Results come in a day after");
    expect(headline(data([post(2, { likes: 9 }), post(3, { likes: 3 })]), 30, NOW)).toContain("12 times, about 6 a post");
  });
});

describe("a measure's page", () => {
  it("cuts a month into weeks, a week into days", () => {
    expect(bars("likes", data([post(1, { likes: 3 })]), 30, NOW)).toHaveLength(5);
    const week = bars("likes", data([post(1, { likes: 3 })]), 7, NOW);
    expect(week).toHaveLength(7);
    expect(week.filter((b) => b.value !== null)).toHaveLength(1);
  });

  it("names platforms that don't share a number", () => {
    const d = data([post(1, { likes: 3, saves: 2 }), post(2, { likes: 3, saves: 1 }), post(3, { likes: 1 }, { platform: "bluesky" })]);
    const page = metricPage("saves", d, 30, NOW);
    expect(page.story.join(" ")).toContain("Only Instagram shares this with apps, so 1 post isn't counted here.");
    expect(page.top[0].value).toBe(2);
  });

  it("compares platforms by their usual post", () => {
    const d = data([post(1, { likes: 40 }), post(2, { likes: 60 }), post(3, { likes: 5 }, { platform: "x" }), post(4, { likes: 7 }, { platform: "x" })]);
    const page = metricPage("likes", d, 30, NOW);
    expect(page.platforms.map((p) => p.platform)).toEqual(["instagram", "x"]);
    expect(page.story.join(" ")).toContain("A usual Instagram post gets 50, against 6 on X.");
  });

  it("best time waits for enough posts", () => {
    const page = metricPage("best-time", data([post(1, { likes: 3 })]), 30, NOW);
    expect(page.story[0]).toContain("Not enough posts yet");
    expect(page.times).toHaveLength(5);
  });
});

describe("one post", () => {
  it("compares each number with the usual post on its platform", () => {
    const others = [post(10, { likes: 10 }), post(11, { likes: 10 }), post(12, { likes: 10 })];
    const star = post(1, { likes: 21 });
    const lines = postLines(star, data([...others, star]));
    expect(lines.map((l) => l.metric)).toEqual(["responses", "likes"]);
    expect(lines[0].against).toBe("about twice your usual Instagram post");
    expect(postVerdict(star, lines)).toMatch(/^This post did well/);
  });

  it("doesn't compare with too few posts", () => {
    const only = post(1, { likes: 4 });
    const lines = postLines(only, data([only]));
    expect(lines[0].against).toBeNull();
    expect(postVerdict(only, lines)).toContain("After a few more Instagram posts");
  });

  it("describes the post plainly", () => {
    expect(postTraits(post(1, { likes: 1 }))).toEqual(["Went out on a Tuesday around 6 PM", "Opened with a question", "A short caption", "One photo", "No hashtags"]);
  });

  it("words comparisons both ways", () => {
    expect(againstWords(1, "x")).toBe("about the same as x");
    expect(againstWords(0.5, "x")).toBe("about half x");
    expect(againstWords(0.3, "x")).toBe("about 70% fewer than x");
  });
});
